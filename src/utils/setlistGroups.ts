import {
  generateSetlistItemId,
  getSetlistItemKey,
  isMedleyMember,
  isSongItem,
  type SetlistItem,
  type SetlistMedleyRef,
  type SetlistSongItem,
} from "../services/setlistsService";
import type { Song } from "../services/songsService";
import { insertSongs } from "./setlistInsert";
import type { MoveTarget } from "./setlistMove";

/**
 * Medleys in a setlist (docs/specs/setlist-medleys.md §4): consecutive song
 * items sharing `medley.id` are shown as one entry. The list itself stays
 * flat; these pure helpers group it for rendering and edit it while keeping
 * every medley contiguous. Every function returns new items with positions
 * reindexed, or the same array when nothing changes.
 */

export type Translate = (key: string, options?: Record<string, unknown>) => string;

export type SetlistMedleyGroup = {
  kind: "medley";
  id: string;
  label?: string;
  members: SetlistSongItem[];
  /** Index of the first member in the flat list. */
  firstIndex: number;
};

export type SetlistGroup =
  | { kind: "item"; item: SetlistItem; index: number }
  | SetlistMedleyGroup;

const MEDLEY_PREFIX = "medley:";

function reindex(items: SetlistItem[]): SetlistItem[] {
  return items.map((item, position) => (item.position === position ? item : { ...item, position }));
}

function withoutMedley(item: SetlistSongItem): SetlistSongItem {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { medley, ...rest } = item;
  return rest;
}

function medleyIdAt(items: SetlistItem[], index: number): string | null {
  const item = items[index];
  return item && isMedleyMember(item) ? item.medley.id : null;
}

/** First and last flat index of the run of `medleyId` that contains `index`. */
function runAround(items: SetlistItem[], index: number): { start: number; end: number } | null {
  const id = medleyIdAt(items, index);
  if (id === null) return null;
  let start = index;
  let end = index;
  while (medleyIdAt(items, start - 1) === id) start--;
  while (medleyIdAt(items, end + 1) === id) end++;
  return { start, end };
}

/** Items in order, with consecutive members of one medley folded into one group. */
export function groupSetlistItems(items: SetlistItem[]): SetlistGroup[] {
  const groups: SetlistGroup[] = [];
  items.forEach((item, index) => {
    if (isMedleyMember(item)) {
      const last = groups[groups.length - 1];
      if (last?.kind === "medley" && last.id === item.medley.id && last.firstIndex + last.members.length === index) {
        last.members.push(item);
        return;
      }
      groups.push({ kind: "medley", id: item.medley.id, label: item.medley.label, members: [item], firstIndex: index });
      return;
    }
    groups.push({ kind: "item", item, index });
  });
  return groups;
}

function flatten(groups: SetlistGroup[]): SetlistItem[] {
  return groups.flatMap((group) => (group.kind === "medley" ? group.members : [group.item]));
}

/** "Medley: Beatles", or the member titles joined by " → " (missing songs skipped). */
export function medleyTitle(group: SetlistMedleyGroup, songsById: ReadonlyMap<string, Song>, t: Translate): string {
  if (group.label) return t("setlists.medley.named", { label: group.label });
  return medleyMemberTitles(group, songsById);
}

/** The member titles joined by " → " (missing songs skipped). */
export function medleyMemberTitles(group: SetlistMedleyGroup, songsById: ReadonlyMap<string, Song>): string {
  return group.members
    .map((member) => songsById.get(member.song_id)?.title)
    .filter((title): title is string => Boolean(title))
    .join(" → ");
}

/** Position (1-based) of `index` inside its medley and the medley's size; undefined when not a member. */
export function medleyPosition(
  items: SetlistItem[],
  index: number
): { position: number; size: number; label?: string } | undefined {
  const run = runAround(items, index);
  if (!run) return undefined;
  const item = items[index] as SetlistSongItem;
  return { position: index - run.start + 1, size: run.end - run.start + 1, label: item.medley?.label };
}

/**
 * Whether the row at `index` offers "Join with next song": a song followed by
 * a song, and not a medley member other than the last.
 */
export function canJoinWithNext(items: SetlistItem[], index: number): boolean {
  const item = items[index];
  const next = items[index + 1];
  if (!item || !next || !isSongItem(item) || !isSongItem(next)) return false;
  const id = medleyIdAt(items, index);
  return id === null || medleyIdAt(items, index + 1) !== id;
}

/**
 * Join the song at `index` with the next song: a new medley, the next song
 * added to this medley, this song added to the next one's medley, or two
 * medleys merged (the first one's id and label win).
 */
export function joinWithNext(
  items: SetlistItem[],
  index: number
): { items: SetlistItem[]; medleyId: string; created: boolean } {
  if (!canJoinWithNext(items, index)) {
    return { items, medleyId: medleyIdAt(items, index) ?? "", created: false };
  }
  const item = items[index] as SetlistSongItem;
  const next = items[index + 1] as SetlistSongItem;
  const ref: SetlistMedleyRef = isMedleyMember(item)
    ? item.medley
    : isMedleyMember(next)
      ? next.medley
      : { id: generateSetlistItemId() };
  const created = !isMedleyMember(item) && !isMedleyMember(next);
  const nextRun = runAround(items, index + 1);
  const result = items.map((current, i) => {
    const inTarget = i === index || i === index + 1 || (nextRun !== null && i >= nextRun.start && i <= nextRun.end);
    return inTarget && isSongItem(current) ? { ...current, medley: { ...ref } } : current;
  });
  return { items: reindex(result), medleyId: ref.id, created };
}

/**
 * The member at `index` leaves its medley and goes right after the medley's
 * last member. In a two-song medley both songs simply lose the field, in place
 * (`dissolved`).
 */
export function leaveMedley(items: SetlistItem[], index: number): { items: SetlistItem[]; dissolved: boolean } {
  const run = runAround(items, index);
  if (!run) return { items, dissolved: false };
  if (run.end - run.start + 1 <= 2) {
    const result = items.map((item, i) => (i >= run.start && i <= run.end ? withoutMedley(item as SetlistSongItem) : item));
    return { items: reindex(result), dissolved: true };
  }
  const leaving = withoutMedley(items[index] as SetlistSongItem);
  const rest = items.filter((_, i) => i !== index);
  const insertAt = run.end; // the last member moved up one slot
  return { items: reindex([...rest.slice(0, insertAt), leaving, ...rest.slice(insertAt)]), dissolved: false };
}

/**
 * Append `songIds` (selection order, songs already in the setlist skipped) as
 * one new medley at the end. Fewer than two new songs → plain songs.
 */
export function appendMedley(
  items: SetlistItem[],
  songIds: string[],
  label?: string
): { items: SetlistItem[]; medleyId: string | null } {
  const inserted = insertSongs(items, songIds);
  const added = inserted.slice(items.length);
  if (added.length < 2) return { items: inserted, medleyId: null };
  const ref: SetlistMedleyRef = label?.trim() ? { id: generateSetlistItemId(), label: label.trim() } : { id: generateSetlistItemId() };
  const result = inserted.map((item, i) => (i >= items.length && isSongItem(item) ? { ...item, medley: { ...ref } } : item));
  return { items: result, medleyId: ref.id };
}

/** Every member of the medley loses the field, in place. */
export function ungroupMedley(items: SetlistItem[], medleyId: string): SetlistItem[] {
  if (!items.some((item) => isMedleyMember(item) && item.medley.id === medleyId)) return items;
  return items.map((item) => (isMedleyMember(item) && item.medley.id === medleyId ? withoutMedley(item) : item));
}

/** Set (or, empty, clear) the label on every member. */
export function renameMedley(items: SetlistItem[], medleyId: string, label: string | undefined): SetlistItem[] {
  const clean = label?.trim() ? label.trim() : undefined;
  if (!items.some((item) => isMedleyMember(item) && item.medley.id === medleyId)) return items;
  return items.map((item) =>
    isMedleyMember(item) && item.medley.id === medleyId
      ? { ...item, medley: clean === undefined ? { id: medleyId } : { id: medleyId, label: clean } }
      : item
  );
}

/** Remove every member of the medley. */
export function removeMedley(items: SetlistItem[], medleyId: string): SetlistItem[] {
  const result = items.filter((item) => !(isMedleyMember(item) && item.medley.id === medleyId));
  return result.length === items.length ? items : reindex(result);
}

/** Sortable id of a medley block. Never produced by `getSetlistItemKey` or the picker. */
export function medleySortableId(medleyId: string): string {
  return `${MEDLEY_PREFIX}${medleyId}`;
}

/** The medley id of a sortable id, or null for any other id. */
export function medleyIdFromSortableId(sortableId: string | number): string | null {
  const id = String(sortableId);
  return id.startsWith(MEDLEY_PREFIX) ? id.slice(MEDLEY_PREFIX.length) : null;
}

/** Sortable id of a group: `medley:<id>` for a medley, `getSetlistItemKey` otherwise. */
export function groupSortableId(group: SetlistGroup): string {
  return group.kind === "medley" ? medleySortableId(group.id) : getSetlistItemKey(group.item);
}

/** Flat index for a sortable id (a medley → its first member); -1 when unknown. */
export function indexOfSortableId(items: SetlistItem[], sortableId: string | number): number {
  const medleyId = medleyIdFromSortableId(sortableId);
  if (medleyId !== null) return items.findIndex((item) => isMedleyMember(item) && item.medley.id === medleyId);
  return items.findIndex((item) => getSetlistItemKey(item) === String(sortableId));
}

/** Whether `target` would move the group with `sortableId`. */
export function canMoveGroup(items: SetlistItem[], sortableId: string, target: MoveTarget): boolean {
  const groups = groupSetlistItems(items);
  const index = groups.findIndex((group) => groupSortableId(group) === sortableId);
  if (index === -1) return false;
  return target === "up" || target === "top" ? index > 0 : index < groups.length - 1;
}

/**
 * Move a group (a medley block, or any other item) one step or to an end,
 * among the groups: a plain item never lands inside a medley.
 */
export function moveGroupTo(items: SetlistItem[], sortableId: string, target: MoveTarget): SetlistItem[] {
  const groups = groupSetlistItems(items);
  const from = groups.findIndex((group) => groupSortableId(group) === sortableId);
  if (from === -1 || !canMoveGroup(items, sortableId, target)) return items;
  const to = target === "up" ? from - 1 : target === "down" ? from + 1 : target === "top" ? 0 : groups.length - 1;
  const next = [...groups];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return reindex(flatten(next));
}

/** Move a medley block with the row menu's targets. */
export function moveMedley(items: SetlistItem[], medleyId: string, target: MoveTarget): SetlistItem[] {
  return moveGroupTo(items, medleySortableId(medleyId), target);
}

/** A drag among groups (dnd-kit's arrayMove semantics on the group list). */
export function moveGroup(items: SetlistItem[], activeSortableId: string | number, overSortableId: string | number): SetlistItem[] {
  if (String(activeSortableId) === String(overSortableId)) return items;
  const groups = groupSetlistItems(items);
  const from = groups.findIndex((group) => groupSortableId(group) === String(activeSortableId));
  const to = groups.findIndex((group) => groupSortableId(group) === String(overSortableId));
  if (from === -1 || to === -1) return items;
  const next = [...groups];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return reindex(flatten(next));
}

/** Index of the group that holds flat `index`, and the group count (row menu bounds). */
export function groupIndexOf(items: SetlistItem[], index: number): { groupIndex: number; groupCount: number } {
  const groups = groupSetlistItems(items);
  const groupIndex = groups.findIndex((group) =>
    group.kind === "medley" ? index >= group.firstIndex && index < group.firstIndex + group.members.length : group.index === index
  );
  return { groupIndex, groupCount: groups.length };
}

/** A member one step up or down inside its medley; unchanged at the ends or outside one. */
export function moveWithinMedley(items: SetlistItem[], index: number, direction: "up" | "down"): SetlistItem[] {
  const id = medleyIdAt(items, index);
  const other = direction === "up" ? index - 1 : index + 1;
  if (id === null || medleyIdAt(items, other) !== id) return items;
  const next = [...items];
  [next[index], next[other]] = [next[other], next[index]];
  return reindex(next);
}

/**
 * Pull every medley's members behind its first member, keeping their relative
 * order; everything else keeps its order. Used after Optimize order rebuilt
 * the list.
 */
export function regroupMedleys(items: SetlistItem[]): SetlistItem[] {
  const membersById = new Map<string, SetlistItem[]>();
  for (const item of items) {
    if (!isMedleyMember(item)) continue;
    const list = membersById.get(item.medley.id);
    if (list) list.push(item);
    else membersById.set(item.medley.id, [item]);
  }
  if (membersById.size === 0) return items;
  const emitted = new Set<string>();
  const result: SetlistItem[] = [];
  for (const item of items) {
    if (!isMedleyMember(item)) {
      result.push(item);
      continue;
    }
    if (emitted.has(item.medley.id)) continue;
    emitted.add(item.medley.id);
    result.push(...(membersById.get(item.medley.id) ?? []));
  }
  const unchanged = result.every((item, i) => item === items[i]);
  return unchanged ? items : reindex(result);
}

/** Sum of member durations in seconds (missing → 0). */
export function medleyDuration(members: SetlistSongItem[], songsById: ReadonlyMap<string, Song>): number {
  return members.reduce((total, member) => total + (songsById.get(member.song_id)?.duration || 0), 0);
}

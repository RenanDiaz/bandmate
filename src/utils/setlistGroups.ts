import {
  attachedNoteAnchorIndex,
  generateSetlistItemId,
  getSetlistItemKey,
  isAttachedNote,
  isMedleyMember,
  isNoteItem,
  isSongItem,
  normalizeSetlistStructure,
  removeSongsWithNotes,
  type SetlistItem,
  type SetlistMedleyRef,
  type SetlistNoteItem,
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
 *
 * Attached notes (docs/specs/setlist-attached-notes.md): a song or a medley
 * plus the notes attached before and after it form a **block**. Everything
 * that sorts or moves (sortable ids, the row menu, drags, picker drops, Play
 * next) works on blocks; `groupSetlistItems` stays medley-level for the views
 * that only render.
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

/** An attached note and its flat index. */
export interface IndexedNote {
  item: SetlistNoteItem;
  index: number;
}

/** A group (song, medley or any other item) with the notes attached to it. */
export interface SetlistBlock {
  core: SetlistGroup;
  before: IndexedNote[];
  after: IndexedNote[];
  /** First and last flat index of the block, notes included. */
  start: number;
  end: number;
}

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

function groupBounds(group: SetlistGroup): { start: number; end: number } {
  return group.kind === "medley"
    ? { start: group.firstIndex, end: group.firstIndex + group.members.length - 1 }
    : { start: group.index, end: group.index };
}

/**
 * The groups with their valid attached notes folded in: before-notes open the
 * block of the song (or medley) they precede, after-notes close the block of
 * the one they follow. A note whose attachment is not valid where it sits is
 * a block of its own.
 */
export function groupSetlistBlocks(items: SetlistItem[]): SetlistBlock[] {
  const blocks: SetlistBlock[] = [];
  let pending: IndexedNote[] = [];
  for (const group of groupSetlistItems(items)) {
    if (group.kind === "item" && isAttachedNote(group.item) && attachedNoteAnchorIndex(items, group.index) !== -1) {
      const note = { item: group.item, index: group.index };
      if (group.item.attached.side === "before") {
        pending.push(note);
        continue;
      }
      const last = blocks[blocks.length - 1];
      if (last) {
        last.after.push(note);
        last.end = group.index;
        continue;
      }
    }
    const bounds = groupBounds(group);
    blocks.push({ core: group, before: pending, after: [], start: pending[0]?.index ?? bounds.start, end: bounds.end });
    pending = [];
  }
  // Unreachable with valid attachments (a before-note is always followed by its song).
  for (const note of pending) {
    blocks.push({ core: { kind: "item", item: note.item, index: note.index }, before: [], after: [], start: note.index, end: note.index });
  }
  return blocks;
}

function flattenBlocks(blocks: SetlistBlock[]): SetlistItem[] {
  return blocks.flatMap((block) => [
    ...block.before.map((note) => note.item),
    ...flatten([block.core]),
    ...block.after.map((note) => note.item),
  ]);
}

/** Sortable id of a block: its core's (`song_id`, `medley:<id>` or a special item's id). */
export function blockSortableId(block: SetlistBlock): string {
  return groupSortableId(block.core);
}

/** Flat bounds of the block holding `index` (the item itself when out of range). */
export function blockBounds(items: SetlistItem[], index: number): { start: number; end: number } {
  const block = groupSetlistBlocks(items).find((candidate) => index >= candidate.start && index <= candidate.end);
  return block ? { start: block.start, end: block.end } : { start: index, end: index };
}

function makeNote(label: string, attached?: SetlistNoteItem["attached"]): SetlistNoteItem {
  const note: SetlistNoteItem = { id: generateSetlistItemId(), type: "note", label: label.trim(), position: 0 };
  return attached ? { ...note, attached } : note;
}

/** The core's first and last song of the block holding the song at `index` (a medley's edges). */
function coreEdges(items: SetlistItem[], index: number): { start: number; end: number } {
  return runAround(items, index) ?? { start: index, end: index };
}

/**
 * Insert a note attached on `side` of the song (or medley) at `index`:
 * before-notes go right before the song (after the ones already there),
 * after-notes after the block's last note. Returns the new note's id; the
 * same array (and null) when `index` is not a song or the label is blank.
 */
export function addAttachedNote(
  items: SetlistItem[],
  index: number,
  side: "before" | "after",
  label: string
): { items: SetlistItem[]; noteId: string | null } {
  const item = items[index];
  if (!item || !isSongItem(item) || label.trim() === "") return { items, noteId: null };
  const edges = coreEdges(items, index);
  const anchor = items[side === "before" ? edges.start : edges.end] as SetlistSongItem;
  const note = makeNote(label, { song_id: anchor.song_id, side });
  const at = side === "before" ? edges.start : blockBounds(items, index).end + 1;
  return { items: reindex([...items.slice(0, at), note, ...items.slice(at)]), noteId: note.id ?? null };
}

/**
 * The song a free note at `index` would attach to on `side` ("before": the
 * next song, "after": the previous one), skipping notes already attached to
 * it on that side; -1 when the neighbour is not a song (a break, a section,
 * another free note, the end).
 */
function attachTarget(items: SetlistItem[], index: number, side: "before" | "after"): number {
  const item = items[index];
  if (!item || !isNoteItem(item) || item.attached !== undefined) return -1;
  const step = side === "before" ? 1 : -1;
  let j = index + step;
  while (items[j] && isAttachedNote(items[j]) && (items[j] as SetlistNoteItem).attached?.side === side && attachedNoteAnchorIndex(items, j) !== -1) {
    j += step;
  }
  return items[j] && isSongItem(items[j]) ? j : -1;
}

/** Whether the free note at `index` can attach to the next ("before") or previous ("after") song. */
export function canAttachNote(items: SetlistItem[], index: number, side: "before" | "after"): boolean {
  return attachTarget(items, index, side) !== -1;
}

/** Attach the free note at `index` to the next ("before") or previous ("after") song. */
export function attachNote(items: SetlistItem[], index: number, side: "before" | "after"): SetlistItem[] {
  const target = attachTarget(items, index, side);
  if (target === -1) return items;
  const song = items[target] as SetlistSongItem;
  return items.map((item, i) => (i === index ? { ...(item as SetlistNoteItem), attached: { song_id: song.song_id, side } } : item));
}

/** The note at `index` stays where it is, as a free note. */
export function detachNote(items: SetlistItem[], index: number): SetlistItem[] {
  const item = items[index];
  if (!item || !isAttachedNote(item)) return items;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { attached, ...rest } = item;
  return items.map((current, i) => (i === index ? rest : current));
}

/** How many notes go away with the item at `index` (a plain song's attached notes; 0 for anything else). */
export function attachedNoteCount(items: SetlistItem[], index: number): number {
  const item = items[index];
  if (!item || !isSongItem(item) || isMedleyMember(item)) return 0;
  const block = groupSetlistBlocks(items).find((candidate) => index >= candidate.start && index <= candidate.end);
  return block ? block.before.length + block.after.length : 0;
}

/**
 * Remove the item at `index`. A song takes its attached notes with it (a
 * medley member's stay with the medley); anything else is removed alone.
 */
export function removeItemWithNotes(items: SetlistItem[], index: number): SetlistItem[] {
  const item = items[index];
  if (!item) return items;
  if (isSongItem(item)) return removeSongsWithNotes(items, new Set([item.song_id]));
  return normalizeSetlistStructure(reindex(items.filter((_, i) => i !== index)));
}

/**
 * Point the notes at a medley's edges back at its current first / last
 * member, after an edit changed them (decision 4). `memberIds`: the medley's
 * songs before the edit.
 */
function reanchorEdgeNotes(items: SetlistItem[], medleyId: string, memberIds: ReadonlySet<string>): SetlistItem[] {
  const first = items.findIndex((item) => isMedleyMember(item) && item.medley.id === medleyId);
  const run = first === -1 ? null : runAround(items, first);
  if (!run) return items;
  const firstId = (items[run.start] as SetlistSongItem).song_id;
  const lastId = (items[run.end] as SetlistSongItem).song_id;
  const updates = new Map<number, SetlistItem>();
  const walk = (from: number, step: number, side: "before" | "after", songId: string) => {
    for (let j = from; items[j] && isAttachedNote(items[j]); j += step) {
      const note = items[j] as SetlistNoteItem & { attached: NonNullable<SetlistNoteItem["attached"]> };
      if (note.attached.side !== side || !memberIds.has(note.attached.song_id)) break;
      if (note.attached.song_id !== songId) updates.set(j, { ...note, attached: { song_id: songId, side } });
    }
  };
  walk(run.start - 1, -1, "before", firstId);
  walk(run.end + 1, 1, "after", lastId);
  if (updates.size === 0) return items;
  return items.map((item, i) => updates.get(i) ?? item);
}

function medleyMemberIds(items: SetlistItem[], medleyId: string): Set<string> {
  return new Set(
    items.filter((item): item is SetlistSongItem => isMedleyMember(item) && item.medley.id === medleyId).map((item) => item.song_id)
  );
}

/**
 * Pull every attached note next to its song, on its side, keeping the notes'
 * order; a medley's notes go to its edges (re-anchored). Notes whose song is
 * not in the list stay where they are. Used after Optimize order rebuilt the
 * list (after `regroupMedleys`).
 */
export function regroupAttachedNotes(items: SetlistItem[]): SetlistItem[] {
  const songIds = new Set(items.filter(isSongItem).map((item) => item.song_id));
  const isMovable = (item: SetlistItem): item is SetlistNoteItem & { attached: NonNullable<SetlistNoteItem["attached"]> } =>
    isAttachedNote(item) && songIds.has(item.attached.song_id);
  if (!items.some(isMovable)) return items;
  const notesBySong = new Map<string, { before: SetlistNoteItem[]; after: SetlistNoteItem[] }>();
  for (const item of items) {
    if (!isMovable(item)) continue;
    const entry = notesBySong.get(item.attached.song_id) ?? { before: [], after: [] };
    entry[item.attached.side].push(item);
    notesBySong.set(item.attached.song_id, entry);
  }
  const rest = items.filter((item) => !isMovable(item));
  const result: SetlistItem[] = [];
  const anchored = (notes: SetlistNoteItem[], songId: string, side: "before" | "after") =>
    notes.map((note) => (note.attached?.song_id === songId ? note : { ...note, attached: { song_id: songId, side } }));
  for (const group of groupSetlistItems(rest)) {
    const songs = group.kind === "medley" ? group.members : isSongItem(group.item) ? [group.item] : [];
    if (songs.length === 0) {
      result.push(...flatten([group]));
      continue;
    }
    const before = songs.flatMap((song) => notesBySong.get(song.song_id)?.before ?? []);
    const after = songs.flatMap((song) => notesBySong.get(song.song_id)?.after ?? []);
    result.push(...anchored(before, songs[0].song_id, "before"), ...flatten([group]), ...anchored(after, songs[songs.length - 1].song_id, "after"));
  }
  const unchanged = result.length === items.length && result.every((item, i) => item === items[i]);
  return unchanged ? items : reindex(result);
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
  const medleyId = (items[index] as SetlistSongItem).medley!.id;
  // The medley's edge notes stay with the medley; the song goes after the whole block.
  const rest = reanchorEdgeNotes(
    items.filter((_, i) => i !== index),
    medleyId,
    medleyMemberIds(items, medleyId)
  );
  const insertAt = blockBounds(rest, run.start).end + 1;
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

/** Remove every member of the medley, with the notes attached to it. */
export function removeMedley(items: SetlistItem[], medleyId: string): SetlistItem[] {
  return removeSongsWithNotes(items, medleyMemberIds(items, medleyId));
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

/**
 * Flat index for a sortable id: the start of its block (a medley's or song's
 * before-notes, else its first item), so a picker drop lands before the block,
 * never inside it; -1 when unknown.
 */
export function indexOfSortableId(items: SetlistItem[], sortableId: string | number): number {
  const block = groupSetlistBlocks(items).find((candidate) => blockSortableId(candidate) === String(sortableId));
  if (block) return block.start;
  return items.findIndex((item) => getSetlistItemKey(item) === String(sortableId));
}

/** Whether `target` would move the block with `sortableId`. */
export function canMoveGroup(items: SetlistItem[], sortableId: string, target: MoveTarget): boolean {
  const blocks = groupSetlistBlocks(items);
  const index = blocks.findIndex((block) => blockSortableId(block) === sortableId);
  if (index === -1) return false;
  return target === "up" || target === "top" ? index > 0 : index < blocks.length - 1;
}

/**
 * Move a block (a medley or a song with its attached notes, or any other
 * item) one step or to an end, among the blocks: a plain item never lands
 * inside a medley or between a song and its notes.
 */
export function moveGroupTo(items: SetlistItem[], sortableId: string, target: MoveTarget): SetlistItem[] {
  const blocks = groupSetlistBlocks(items);
  const from = blocks.findIndex((block) => blockSortableId(block) === sortableId);
  if (from === -1 || !canMoveGroup(items, sortableId, target)) return items;
  const to = target === "up" ? from - 1 : target === "down" ? from + 1 : target === "top" ? 0 : blocks.length - 1;
  const next = [...blocks];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return reindex(flattenBlocks(next));
}

/** Move a medley block with the row menu's targets. */
export function moveMedley(items: SetlistItem[], medleyId: string, target: MoveTarget): SetlistItem[] {
  return moveGroupTo(items, medleySortableId(medleyId), target);
}

/** A drag among blocks (dnd-kit's arrayMove semantics on the block list). */
export function moveGroup(items: SetlistItem[], activeSortableId: string | number, overSortableId: string | number): SetlistItem[] {
  if (String(activeSortableId) === String(overSortableId)) return items;
  const blocks = groupSetlistBlocks(items);
  const from = blocks.findIndex((block) => blockSortableId(block) === String(activeSortableId));
  const to = blocks.findIndex((block) => blockSortableId(block) === String(overSortableId));
  if (from === -1 || to === -1) return items;
  const next = [...blocks];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return reindex(flattenBlocks(next));
}

/** Index of the block that holds flat `index`, and the block count (row menu bounds). */
export function groupIndexOf(items: SetlistItem[], index: number): { groupIndex: number; groupCount: number } {
  const blocks = groupSetlistBlocks(items);
  const groupIndex = blocks.findIndex((block) => index >= block.start && index <= block.end);
  return { groupIndex, groupCount: blocks.length };
}

/** A member one step up or down inside its medley; unchanged at the ends or outside one. */
export function moveWithinMedley(items: SetlistItem[], index: number, direction: "up" | "down"): SetlistItem[] {
  const id = medleyIdAt(items, index);
  const other = direction === "up" ? index - 1 : index + 1;
  if (id === null || medleyIdAt(items, other) !== id) return items;
  const memberIds = medleyMemberIds(items, id);
  const next = [...items];
  [next[index], next[other]] = [next[other], next[index]];
  // A swap at an edge changes the member the medley's notes point at.
  return reindex(reanchorEdgeNotes(next, id, memberIds));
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

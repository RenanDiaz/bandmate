import { supabase } from "../lib/supabaseClient";
import { getSessionUser } from "../lib/authSession";
import { canUserEditContent } from "./bandMembersService";
import { PermissionError } from "./permissionError";

// ============================================
// Setlist Item Types
// ============================================

/** Base properties shared by all setlist items */
interface SetlistItemBase {
  position: number;
  /**
   * Stable identity for special items (break/section/note). Songs are
   * identified by `song_id`; special items have no natural key, so one is
   * generated when the setlist is read (see `normalizeSetlistItem`) and
   * persisted with it. Used for React keys and drag-and-drop ids.
   */
  id?: string;
}

/**
 * A song's membership in a medley (docs/specs/setlist-medleys.md §2): consecutive
 * song items sharing an `id` read as one entry. Rendering only: counting,
 * navigation and sync still see each song.
 */
export interface SetlistMedleyRef {
  /** Client-generated, unique within the setlist (`generateSetlistItemId`). */
  id: string;
  /** Optional display name; identical on every member (`normalizeMedleys`). */
  label?: string;
}

/** A song item in the setlist */
/**
 * A song added on stage with Play next (docs/specs/perform-play-next.md §1 #3):
 * `encore` when picked at the end of the setlist (or after an encore), `added`
 * mid-show (a request). Songs that were already in the setlist and only moved
 * carry none.
 */
export interface SetlistLiveMark {
  kind: "encore" | "added";
  /** ISO, client clock; display only. */
  added_at: string;
}

export interface SetlistSongItem extends SetlistItemBase {
  type: "song";
  song_id: string;
  notes?: string;
  /** Present when the song belongs to a medley (two or more consecutive songs). */
  medley?: SetlistMedleyRef;
  /** Present when the song was added during a performance (Play next). */
  live?: SetlistLiveMark;
}

/** A break/pause item (e.g., intermission, 15 min break) */
export interface SetlistBreakItem extends SetlistItemBase {
  type: "break";
  label: string;
  duration?: number; // Duration in minutes
}

/** A section header item (e.g., Set 1, Set 2, Encore) */
export interface SetlistSectionItem extends SetlistItemBase {
  type: "section";
  label: string;
}

/**
 * A note that travels with a song (docs/specs/setlist-attached-notes.md §2):
 * it sits right before or right after that song (or that song's medley), and
 * moves and is removed with it. Valid only where it sits
 * (`normalizeAttachedNotes`).
 */
export interface SetlistNoteAttachment {
  /** The song the note travels with (a song appears once per setlist). */
  song_id: string;
  side: "before" | "after";
}

/** A note/annotation item (e.g., tuning change, instrument swap) */
export interface SetlistNoteItem extends SetlistItemBase {
  type: "note";
  label: string;
  /** Present when the note moves with a song. */
  attached?: SetlistNoteAttachment;
}

/** Union type for all possible setlist items */
export type SetlistItem =
  | SetlistSongItem
  | SetlistBreakItem
  | SetlistSectionItem
  | SetlistNoteItem;

/** Special item types (non-song items) */
export type SetlistSpecialItem =
  | SetlistBreakItem
  | SetlistSectionItem
  | SetlistNoteItem;

export type SetlistItemType = SetlistItem["type"];

// ============================================
// Legacy Support
// ============================================

/** @deprecated Use SetlistSongItem instead. Kept for backward compatibility. */
export interface SetlistSong {
  song_id: string;
  position: number;
  notes?: string;
}

/** Legacy item without type field (for migration) */
interface LegacySetlistSong {
  song_id: string;
  position: number;
  notes?: string;
  type?: undefined;
}

// ============================================
// Type Guards
// ============================================

/** Check if an item is a song */
export function isSongItem(
  item: SetlistItem | LegacySetlistSong
): item is SetlistSongItem {
  return item.type === "song" || (!item.type && "song_id" in item);
}

/** Check if an item is a break */
export function isBreakItem(item: SetlistItem): item is SetlistBreakItem {
  return item.type === "break";
}

/** Check if an item is a section header */
export function isSectionItem(item: SetlistItem): item is SetlistSectionItem {
  return item.type === "section";
}

/** Check if an item is a note */
export function isNoteItem(item: SetlistItem): item is SetlistNoteItem {
  return item.type === "note";
}

/** Check if an item is a song that belongs to a medley */
export function isMedleyMember(
  item: SetlistItem
): item is SetlistSongItem & { medley: SetlistMedleyRef } {
  return item.type === "song" && typeof item.medley?.id === "string" && item.medley.id !== "";
}

/** Check if an item is a note attached to a song (whether or not it is valid where it sits) */
export function isAttachedNote(
  item: SetlistItem
): item is SetlistNoteItem & { attached: SetlistNoteAttachment } {
  return item.type === "note" && item.attached !== undefined;
}

/** Check if an item is any special (non-song) item */
export function isSpecialItem(item: SetlistItem): item is SetlistSpecialItem {
  return item.type === "break" || item.type === "section" || item.type === "note";
}

// ============================================
// Migration & Utility Functions
// ============================================

/**
 * Normalize a setlist item to ensure it has a type field.
 * Legacy items without type are converted to song items.
 */
export function normalizeSetlistItem(
  item: SetlistItem | LegacySetlistSong
): SetlistItem {
  if (item.type) {
    const typed = item as SetlistItem;
    // Special items need a stable id that survives reorders/spreads
    if (!isSongItem(typed) && !typed.id) {
      return { ...typed, id: generateSetlistItemId() };
    }
    // A malformed attachment is dropped: the note stays, as a free note.
    if (typed.type === "note" && typed.attached !== undefined && !isNoteAttachment(typed.attached)) {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { attached, ...rest } = typed;
      return rest;
    }
    // A malformed live mark is dropped rather than shown as a badge.
    if (isSongItem(typed) && typed.live !== undefined && !isLiveMark(typed.live)) {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { live, ...rest } = typed;
      return rest;
    }
    return typed;
  }
  // Legacy song item without type
  return {
    type: "song",
    song_id: (item as LegacySetlistSong).song_id,
    position: item.position,
    notes: (item as LegacySetlistSong).notes,
  };
}

function isNoteAttachment(value: unknown): value is SetlistNoteAttachment {
  if (!value || typeof value !== "object") return false;
  const attachment = value as Partial<SetlistNoteAttachment>;
  return (
    typeof attachment.song_id === "string" &&
    attachment.song_id !== "" &&
    (attachment.side === "before" || attachment.side === "after")
  );
}

function isLiveMark(value: unknown): value is SetlistLiveMark {
  if (!value || typeof value !== "object") return false;
  const mark = value as Partial<SetlistLiveMark>;
  return (mark.kind === "encore" || mark.kind === "added") && typeof mark.added_at === "string";
}

/**
 * Normalize all items in a setlist's items array.
 * Ensures backward compatibility with legacy setlists.
 */
export function normalizeSetlistItems(
  items: (SetlistItem | LegacySetlistSong)[]
): SetlistItem[] {
  return normalizeSetlistStructure(items.map(normalizeSetlistItem));
}

/**
 * The medley rules, then the attached-note rules (an attachment's validity
 * depends on medleys being contiguous). Run on every read and before every
 * write; returns `items` itself when nothing changed.
 */
export function normalizeSetlistStructure(items: SetlistItem[]): SetlistItem[] {
  return normalizeAttachedNotes(normalizeMedleys(items));
}

/**
 * Flat index of the song the attached note at `index` travels with, or -1 when
 * the item is not an attached note or its attachment is not valid where it
 * sits: walking towards its side, only notes attached to the same song on the
 * same side may come before that song. Since a medley is contiguous, the song
 * reached this way is the edge of its medley facing the note.
 */
export function attachedNoteAnchorIndex(items: SetlistItem[], index: number): number {
  const item = items[index];
  if (!item || !isAttachedNote(item)) return -1;
  const { song_id: songId, side } = item.attached;
  const step = side === "before" ? 1 : -1;
  for (let j = index + step; j >= 0 && j < items.length; j += step) {
    const current = items[j];
    if (isAttachedNote(current) && current.attached.song_id === songId && current.attached.side === side) continue;
    return isSongItem(current) && current.song_id === songId ? j : -1;
  }
  return -1;
}

/**
 * Drop `attached` from every note that is not valid where it sits
 * (docs/specs/setlist-attached-notes.md §1 #5). Never moves or deletes an
 * item. Idempotent; returns `items` itself when nothing changed.
 */
export function normalizeAttachedNotes(items: SetlistItem[]): SetlistItem[] {
  if (!items.some(isAttachedNote)) return items;
  let changed = false;
  const next = items.map((item, index) => {
    if (!isAttachedNote(item) || attachedNoteAnchorIndex(items, index) !== -1) return item;
    changed = true;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { attached, ...rest } = item;
    return rest;
  });
  return changed ? next : items;
}

/**
 * Remove the songs in `songIds` with the notes that travel with them
 * (docs/specs/setlist-attached-notes.md §1 #6). A removed medley member's
 * notes belong to the medley: they move to the remaining members' edge
 * instead. Positions are reindexed and the structure normalized; returns
 * `items` itself when none of the songs is there.
 */
export function removeSongsWithNotes(items: SetlistItem[], songIds: ReadonlySet<string>): SetlistItem[] {
  if (!items.some((item) => isSongItem(item) && songIds.has(item.song_id))) return items;
  const anchors = items.map((_, index) => attachedNoteAnchorIndex(items, index));
  const kept: SetlistItem[] = [];
  items.forEach((item, index) => {
    if (isSongItem(item) && songIds.has(item.song_id)) return;
    const anchor = anchors[index];
    if (anchor === -1 || !isAttachedNote(item)) {
      kept.push(item);
      return;
    }
    const anchorItem = items[anchor] as SetlistSongItem;
    if (!songIds.has(anchorItem.song_id)) {
      kept.push(item);
      return;
    }
    // The anchor goes: a medley's notes move to its remaining edge, a plain song's go with it.
    if (!isMedleyMember(anchorItem)) return;
    const medleyId = anchorItem.medley.id;
    let start = anchor;
    let end = anchor;
    while (start > 0 && isMedleyMember(items[start - 1]) && (items[start - 1] as SetlistSongItem).medley?.id === medleyId) start--;
    while (end < items.length - 1 && isMedleyMember(items[end + 1]) && (items[end + 1] as SetlistSongItem).medley?.id === medleyId) end++;
    const survivors = (items.slice(start, end + 1) as SetlistSongItem[]).filter((member) => !songIds.has(member.song_id));
    if (survivors.length === 0) return;
    const edge = item.attached.side === "before" ? survivors[0] : survivors[survivors.length - 1];
    kept.push({ ...item, attached: { song_id: edge.song_id, side: item.attached.side } });
  });
  return normalizeSetlistStructure(kept.map((item, position) => (item.position === position ? item : { ...item, position })));
}

function cleanMedleyLabel(label: unknown): string | undefined {
  return typeof label === "string" && label.trim() !== "" ? label.trim() : undefined;
}

/**
 * Enforce the medley rules (docs/specs/setlist-medleys.md §1 #3–#5): a medley's
 * members are consecutive (its first contiguous run is kept, later members lose
 * the field), it has two or more members (a single one loses the field), and
 * every member carries the first member's label. Never moves an item.
 * Idempotent, and returns `items` itself when nothing changed (it runs on every
 * read, snapshot refreshes on stage included).
 */
export function normalizeMedleys(items: SetlistItem[]): SetlistItem[] {
  if (!items.some((item) => item.type === "song" && item.medley !== undefined)) return items;

  // Pass 1: the first contiguous run of each medley id, and its label.
  const runs = new Map<string, { start: number; end: number; label?: string }>();
  const closed = new Set<string>();
  let openId: string | null = null;
  items.forEach((item, index) => {
    const id = isMedleyMember(item) ? item.medley.id : null;
    if (openId !== null && id !== openId) {
      closed.add(openId);
      openId = null;
    }
    if (id === null || closed.has(id)) return;
    const run = runs.get(id);
    if (run) run.end = index;
    else runs.set(id, { start: index, end: index, label: cleanMedleyLabel((item as SetlistSongItem).medley?.label) });
    openId = id;
  });

  // Pass 2: keep members inside a run of two or more, with the run's label.
  let changed = false;
  const next = items.map((item, index) => {
    if (item.type !== "song" || item.medley === undefined) return item;
    const run = isMedleyMember(item) ? runs.get(item.medley.id) : undefined;
    const keep = run !== undefined && run.end > run.start && index >= run.start && index <= run.end;
    if (!keep) {
      changed = true;
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { medley, ...rest } = item;
      return rest;
    }
    const wanted: SetlistMedleyRef = run.label === undefined ? { id: item.medley.id } : { id: item.medley.id, label: run.label };
    if (item.medley.label === wanted.label && Object.keys(item.medley).length === Object.keys(wanted).length) return item;
    changed = true;
    return { ...item, medley: wanted };
  });
  return changed ? next : items;
}

/** Generate a stable id for a special (non-song) setlist item */
export function generateSetlistItemId(): string {
  return `item-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

/**
 * Stable identity of an item for React keys and drag-and-drop ids.
 * Songs use `song_id` (unique within a setlist); special items use their `id`.
 * The positional fallback only applies to items that never went through
 * `normalizeSetlistItem`, and is deterministic within a render.
 */
export function getSetlistItemKey(item: SetlistItem): string {
  if (isSongItem(item)) return item.song_id;
  return item.id ?? `${item.type}-${item.position}`;
}

/**
 * Drop song items whose song no longer exists (`hasSong` false): a deleted
 * song used to stay in the JSONB `songs` of every setlist that had it, where
 * the editor and detail skipped it but performance mode showed an empty item.
 * The notes attached to a dropped song go with it (a medley member's move to
 * the medley's remaining edge). The rest keeps its order with positions
 * 0…n-1 and the medley and attached-note rules. Returns `items` itself when every song exists, so
 * callers can compare by identity. Only call it with the complete set of the
 * setlist's songs: a failed or partial load would drop real songs.
 */
export function withoutMissingSongs(items: SetlistItem[], hasSong: (songId: string) => boolean): SetlistItem[] {
  if (items.every((item) => !isSongItem(item) || hasSong(item.song_id))) return items;
  const sorted = [...items].sort((a, b) => a.position - b.position);
  const missing = new Set(sorted.filter(isSongItem).map((item) => item.song_id).filter((songId) => !hasSong(songId)));
  return removeSongsWithNotes(sorted, missing);
}

/**
 * Get only the song items from a setlist (filters out special items).
 * Useful when you need to calculate duration, get song count, etc.
 */
export function getSongItems(items: SetlistItem[]): SetlistSongItem[] {
  return items.filter(isSongItem);
}

/**
 * Get the label for a setlist item (for display purposes)
 */
export function getItemLabel(item: SetlistItem): string {
  if (isSongItem(item)) {
    return item.song_id; // Will be resolved to song title by the component
  }
  return item.label;
}

// ============================================
// Setlist Interface
// ============================================

export interface Setlist {
  id: string;
  band_id: number;
  user_id: string;
  name: string;
  description?: string;
  songs: SetlistItem[]; // Now supports all item types
  youtube_playlist_url?: string; // URL of exported YouTube Music playlist
  is_draft?: boolean; // Draft setlists are proposals, not shown in main list
  /** Target length in minutes (songs + breaks); null/absent = no target. */
  target_minutes?: number | null;
  created_at: string;
  updated_at: string;
}

export interface CreateSetlistInput {
  band_id: number;
  name: string;
  description?: string;
  songs?: SetlistItem[];
  is_draft?: boolean;
  target_minutes?: number | null;
}

export interface UpdateSetlistInput {
  name?: string;
  description?: string;
  songs?: SetlistItem[];
  target_minutes?: number | null;
}

/**
 * Normalize a setlist from the database (ensures all items have type field)
 */
function normalizeSetlist(setlist: Setlist): Setlist {
  return {
    ...setlist,
    songs: normalizeSetlistItems(setlist.songs || []),
  };
}

/**
 * Get all setlists for a band (excludes drafts by default)
 */
export async function getBandSetlists(bandId: number, includeDrafts = false): Promise<Setlist[]> {
  let query = supabase
    .from("setlists")
    .select("*")
    .eq("band_id", bandId)
    .order("created_at", { ascending: false });

  if (!includeDrafts) {
    // Exclude drafts - include where is_draft is false OR null (for backwards compatibility)
    query = query.or("is_draft.eq.false,is_draft.is.null");
  }

  const { data, error } = await query;

  if (error) throw error;
  return (data || []).map(normalizeSetlist);
}

/**
 * Get all draft setlists for a band
 */
export async function getDraftSetlists(bandId: number): Promise<Setlist[]> {
  const { data, error } = await supabase
    .from("setlists")
    .select("*")
    .eq("band_id", bandId)
    .eq("is_draft", true)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data || []).map(normalizeSetlist);
}

/**
 * Get a single setlist by ID
 */
export async function getSetlist(setlistId: string): Promise<Setlist> {
  const user = await getSessionUser();
  if (!user) throw new Error("User not authenticated");

  const { data, error } = await supabase
    .from("setlists")
    .select("*")
    .eq("id", setlistId)
    .single();

  if (error) throw error;
  return normalizeSetlist(data);
}

/** The columns the offline update check compares (spec §6.3). */
export interface SetlistFingerprintRow {
  id: string;
  updated_at: string;
  songs: SetlistItem[];
}

/**
 * `id, updated_at, songs` of the given setlists, for the offline update check.
 * Missing or RLS-hidden ids are simply absent (read as deleted). `[]` without
 * a round-trip for no ids.
 */
export async function getSetlistFingerprintRows(ids: string[]): Promise<SetlistFingerprintRow[]> {
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0) return [];

  const { data, error } = await supabase
    .from("setlists")
    .select("id, updated_at, songs")
    .in("id", uniqueIds);

  if (error) throw error;
  return ((data || []) as SetlistFingerprintRow[]).map((row) => ({
    ...row,
    songs: normalizeSetlistItems(row.songs || []),
  }));
}

/**
 * Create a new setlist
 */
export async function createSetlist(setlist: CreateSetlistInput): Promise<Setlist> {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) throw new Error("User not authenticated");

  const { data, error } = await supabase
    .from("setlists")
    .insert([
      {
        ...setlist,
        user_id: user.id,
        songs: normalizeSetlistStructure(setlist.songs || []),
        is_draft: setlist.is_draft || false,
      },
    ])
    .select()
    .single();

  if (error) throw error;
  return normalizeSetlist(data);
}

/**
 * A copy of `sourceId` in the same band (docs/specs/setlist-builder.md §4.3):
 * its items (special-item ids regenerated, notes kept), description and
 * target, as a new non-draft setlist named `name`. The linked show and the
 * YouTube playlist are not copied. `description` overrides the source's.
 */
export async function duplicateSetlist(
  sourceId: string,
  name: string,
  options: { description?: string } = {}
): Promise<Setlist> {
  const source = await getSetlist(sourceId);
  // A copy is a new plan: songs added on stage stay, as planned songs (no live mark).
  const items = source.songs.map((item, position) => {
    if (!isSongItem(item)) return { ...item, id: generateSetlistItemId(), position };
    const planned: SetlistSongItem = { ...item, position };
    delete planned.live;
    return planned;
  });
  return createSetlist({
    band_id: source.band_id,
    name,
    description: options.description ?? source.description,
    songs: items,
    // Only sent when there is one, so a copy never needs the column to exist.
    ...(source.target_minutes ? { target_minutes: source.target_minutes } : {}),
    is_draft: false,
  });
}

/**
 * Create a draft setlist (for proposals)
 */
export async function createDraftSetlist(setlist: Omit<CreateSetlistInput, "is_draft">): Promise<Setlist> {
  return createSetlist({
    ...setlist,
    is_draft: true,
  });
}

/**
 * Convert a draft setlist to a regular setlist
 */
export async function convertDraftToSetlist(setlistId: string): Promise<Setlist> {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) throw new Error("User not authenticated");

  // First get the setlist to verify it's a draft
  const { data: setlist, error: fetchError } = await supabase
    .from("setlists")
    .select("band_id, is_draft")
    .eq("id", setlistId)
    .single();

  if (fetchError) throw fetchError;
  if (!setlist) throw new Error("Setlist not found");
  if (!setlist.is_draft) throw new Error("Setlist is not a draft");

  // Check permission
  const hasPermission = await canUserEditContent(setlist.band_id);
  if (!hasPermission) {
    throw new PermissionError("setlists.update");
  }

  const { data, error } = await supabase
    .from("setlists")
    .update({
      is_draft: false,
      updated_at: new Date().toISOString(),
    })
    .eq("id", setlistId)
    .select()
    .single();

  if (error) throw error;
  return normalizeSetlist(data);
}

/**
 * Update an existing setlist
 */
export async function updateSetlist(setlistId: string, updates: UpdateSetlistInput): Promise<Setlist> {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) throw new Error("User not authenticated");

  // First get the setlist to check band membership
  const { data: setlist, error: fetchError } = await supabase
    .from("setlists")
    .select("band_id")
    .eq("id", setlistId)
    .single();

  if (fetchError) throw fetchError;
  if (!setlist) throw new Error("Setlist not found");

  // Check if user has permission to edit content in this band
  const hasPermission = await canUserEditContent(setlist.band_id);
  if (!hasPermission) {
    throw new PermissionError("setlists.update");
  }

  const { data, error } = await supabase
    .from("setlists")
    .update({
      ...updates,
      ...(updates.songs ? { songs: normalizeSetlistStructure(updates.songs) } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", setlistId)
    .select()
    .single();

  if (error) throw error;
  return normalizeSetlist(data);
}

/** `updateSetlistItemsIfUnchanged` found the setlist changed since it was read. */
export class SetlistConflictError extends Error {
  readonly name = "SetlistConflictError";

  constructor() {
    super("The setlist changed since it was read");
  }
}

/**
 * Save a setlist's items only if nobody changed it since `setlist.updated_at`
 * was read (docs/specs/perform-play-next.md §1 #7): the update is filtered by
 * id **and** `updated_at`, so two devices adding a song on stage can't
 * silently overwrite each other (the JSONB array is written whole). Zero rows
 * → `SetlistConflictError` (re-read and re-apply). Reads the user from the
 * stored session, never the auth server (weak signal on stage), and takes the
 * band from the caller, so it is one round-trip after the role check.
 */
export async function updateSetlistItemsIfUnchanged(
  setlist: Pick<Setlist, "id" | "band_id" | "updated_at">,
  items: SetlistItem[]
): Promise<Setlist> {
  const user = await getSessionUser();
  if (!user) throw new Error("User not authenticated");
  if (!(await canUserEditContent(setlist.band_id))) throw new PermissionError("setlists.update");

  const { data, error } = await supabase
    .from("setlists")
    .update({ songs: normalizeSetlistStructure(items), updated_at: new Date().toISOString() })
    .eq("id", setlist.id)
    .eq("updated_at", setlist.updated_at)
    .select();

  if (error) {
    if ((error as { code?: string }).code === "42501") throw new PermissionError("setlists.update");
    throw error;
  }
  const saved = (data ?? []) as Setlist[];
  if (saved.length === 0) throw new SetlistConflictError();
  return normalizeSetlist(saved[0]);
}

/**
 * Remove a deleted song from every setlist of its band (`withoutMissingSongs`).
 * Called by `deleteSong` after the song row is gone; the caller already checked
 * that the user may edit the band's content. Returns how many setlists changed.
 */
export async function removeSongFromSetlists(bandId: number, songId: string): Promise<number> {
  const { data, error } = await supabase
    .from("setlists")
    .select("id, songs")
    .eq("band_id", bandId)
    .contains("songs", [{ song_id: songId }]);
  if (error) throw error;

  let changed = 0;
  for (const row of (data ?? []) as { id: string; songs: (SetlistItem | LegacySetlistSong)[] | null }[]) {
    const items = normalizeSetlistItems(row.songs || []);
    const kept = withoutMissingSongs(items, (id) => id !== songId);
    if (kept === items) continue;
    const { error: updateError } = await supabase
      .from("setlists")
      .update({ songs: kept, updated_at: new Date().toISOString() })
      .eq("id", row.id);
    if (updateError) throw updateError;
    changed += 1;
  }
  return changed;
}

/**
 * Delete a setlist
 */
export async function deleteSetlist(setlistId: string): Promise<void> {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) throw new Error("User not authenticated");

  // First get the setlist to check band membership
  const { data: setlist, error: fetchError } = await supabase
    .from("setlists")
    .select("band_id")
    .eq("id", setlistId)
    .single();

  if (fetchError) throw fetchError;
  if (!setlist) throw new Error("Setlist not found");

  // Check if user has permission to edit content in this band
  const hasPermission = await canUserEditContent(setlist.band_id);
  if (!hasPermission) {
    throw new PermissionError("setlists.delete");
  }

  // Ask for the deleted id: RLS filters a refused row out and PostgREST still
  // answers 200, so an empty result is the only sign the delete was refused.
  const { data, error } = await supabase
    .from("setlists")
    .delete()
    .eq("id", setlistId)
    .select("id");

  if (error) throw error;
  if (!data || data.length === 0) throw new PermissionError("setlists.delete");
}

/**
 * Update the YouTube playlist URL for a setlist
 */
export async function updateSetlistYouTubePlaylist(
  setlistId: string,
  youtubePlaylistUrl: string | null
): Promise<Setlist> {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) throw new Error("User not authenticated");

  // First get the setlist to check band membership
  const { data: setlist, error: fetchError } = await supabase
    .from("setlists")
    .select("band_id")
    .eq("id", setlistId)
    .single();

  if (fetchError) throw fetchError;
  if (!setlist) throw new Error("Setlist not found");

  // Check if user has permission to edit content in this band
  const hasPermission = await canUserEditContent(setlist.band_id);
  if (!hasPermission) {
    throw new PermissionError("setlists.update");
  }

  const { data, error } = await supabase
    .from("setlists")
    .update({
      youtube_playlist_url: youtubePlaylistUrl,
      updated_at: new Date().toISOString(),
    })
    .eq("id", setlistId)
    .select()
    .single();

  if (error) throw error;
  return normalizeSetlist(data);
}

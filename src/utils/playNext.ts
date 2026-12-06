import { getSetlistItemKey, isMedleyMember, isSongItem, normalizeMedleys } from "../services/setlistsService";
import type { SetlistItem, SetlistLiveMark, SetlistSongItem } from "../services/setlistsService";

/**
 * Play next in performance mode (docs/specs/perform-play-next.md §3.2): put a
 * song right after the current item. Pure.
 *
 * The anchor is the end of the current item's group, so a pick made during a
 * medley lands after the whole medley, never inside it. An operation names
 * its anchor by item keys (not by index) so it can be re-applied to a setlist
 * re-read after a write conflict.
 */

/** A pick that writes the setlist. `afterKeys`: the anchor's key, then the keys before it, nearest first. */
export type PlayNextWriteOp =
  | { type: "move"; songId: string; afterKeys: string[] }
  | { type: "insert"; songId: string; afterKeys: string[]; live: SetlistLiveMark };

/** `jump`: the song was already played; go back to it, nothing written. */
export type PlayNextOp = PlayNextWriteOp | { type: "jump"; index: number };

/** Index of the last item of the group (medley or single item) holding `index`. */
export function groupEnd(items: SetlistItem[], index: number): number {
  const item = items[index];
  if (!item || !isMedleyMember(item)) return index;
  let end = index;
  while (end + 1 < items.length) {
    const next = items[end + 1];
    if (!isMedleyMember(next) || next.medley.id !== item.medley.id) break;
    end += 1;
  }
  return end;
}

/** Index of the first item of the group holding `index`. */
export function groupStart(items: SetlistItem[], index: number): number {
  const item = items[index];
  if (!item || !isMedleyMember(item)) return index;
  let start = index;
  while (start > 0) {
    const previous = items[start - 1];
    if (!isMedleyMember(previous) || previous.medley.id !== item.medley.id) break;
    start -= 1;
  }
  return start;
}

function songIndex(items: SetlistItem[], songId: string): number {
  return items.findIndex((item) => isSongItem(item) && item.song_id === songId);
}

/**
 * What picking `songId` does with the performance at `currentIndex`, or null
 * when nothing changes (the current song, or the song already next).
 * - in the setlist before the current group → jump back to it;
 * - in the setlist after it → move its group right after the current group;
 * - not in the setlist → insert, marked `encore` when nothing follows the
 *   current group (or the current song is itself an encore), else `added`.
 */
export function playNextOp(items: SetlistItem[], currentIndex: number, songId: string, now: Date = new Date()): PlayNextOp | null {
  if (items.length === 0) return null;
  const current = Math.min(Math.max(currentIndex, 0), items.length - 1);
  const anchor = groupEnd(items, current);
  const afterKeys = items
    .slice(0, anchor + 1)
    .reverse()
    .map(getSetlistItemKey);
  const found = songIndex(items, songId);

  if (found >= 0) {
    if (found === current) return null;
    if (found < groupStart(items, current)) return { type: "jump", index: found };
    // Inside the current medley but not the current song: it plays anyway.
    if (found <= anchor) return null;
    if (groupStart(items, found) === anchor + 1) return null;
    return { type: "move", songId, afterKeys };
  }

  const currentItem = items[current];
  const currentIsEncore = isSongItem(currentItem) && currentItem.live?.kind === "encore";
  const kind = anchor === items.length - 1 || currentIsEncore ? "encore" : "added";
  return { type: "insert", songId, afterKeys, live: { kind, added_at: now.toISOString() } };
}

function reindex(items: SetlistItem[]): SetlistItem[] {
  return normalizeMedleys(items.map((item, position) => (item.position === position ? item : { ...item, position })));
}

/**
 * `items` with `op` applied. Idempotent: applying an op whose effect is
 * already there returns `items` itself. A missing anchor falls back to the
 * nearest earlier key that still exists, else the start. A `move` whose song
 * is gone becomes an unmarked insert; an `insert` whose song is already there
 * (another device added it) becomes a move and keeps that item.
 */
export function applyPlayNextOp(items: SetlistItem[], op: PlayNextWriteOp): SetlistItem[] {
  const anchorKey = op.afterKeys.find((key) => items.some((item) => getSetlistItemKey(item) === key));
  const existing = songIndex(items, op.songId);

  let moving: SetlistItem[];
  let rest: SetlistItem[];
  if (existing >= 0) {
    const start = groupStart(items, existing);
    const end = groupEnd(items, existing);
    moving = items.slice(start, end + 1);
    rest = [...items.slice(0, start), ...items.slice(end + 1)];
  } else {
    const added: SetlistSongItem =
      op.type === "insert"
        ? { type: "song", song_id: op.songId, position: 0, notes: "", live: op.live }
        : { type: "song", song_id: op.songId, position: 0, notes: "" };
    moving = [added];
    rest = items;
  }

  // The anchor itself can't be moved after itself (a song picked as its own next).
  if (anchorKey !== undefined && moving.some((item) => getSetlistItemKey(item) === anchorKey)) return items;

  const anchorIndex = anchorKey === undefined ? -1 : rest.findIndex((item) => getSetlistItemKey(item) === anchorKey);
  const at = anchorIndex < 0 ? 0 : groupEnd(rest, anchorIndex) + 1;

  const next = [...rest.slice(0, at), ...moving, ...rest.slice(at)];
  // Already right after the anchor's group: same order, same array.
  if (existing >= 0 && next.every((item, index) => item === items[index])) return items;
  return reindex(next);
}

/** Lowercase, no accents, trimmed: the sheet's search is accent-insensitive. */
export function foldSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

export interface PlayNextSong {
  id: string;
  title: string;
  artist?: string;
  key?: string;
  tempo?: number;
}

export interface PlayNextCandidate<S extends PlayNextSong = PlayNextSong> {
  /** The song picked; for a medley, its first member (picking it moves or jumps to the whole medley). */
  song: S;
  /** Index in the performance's items (a medley's first item); undefined for a library song. */
  index?: number;
  /** Set when the row is a whole medley: one row, never one per member. */
  medley?: PlayNextMedley<S>;
}

export interface PlayNextMedley<S extends PlayNextSong = PlayNextSong> {
  id: string;
  label?: string;
  /** The members in setlist order (songs that failed to load are skipped). */
  songs: S[];
}

export interface PlayNextGroups<S extends PlayNextSong = PlayNextSong> {
  /** Songs after the current group, in setlist order. */
  remaining: PlayNextCandidate<S>[];
  /** Songs before the current one (jump back), in setlist order. */
  played: PlayNextCandidate<S>[];
  /** Band songs not in the setlist, by title. */
  library: PlayNextCandidate<S>[];
}

function matches(song: PlayNextSong, query: string): boolean {
  if (!query) return true;
  return foldSearch(song.title).includes(query) || foldSearch(song.artist ?? "").includes(query);
}

/**
 * The sheet's groups (spec AC2): the setlist's songs split around the current
 * group (the current song and the rest of its medley are in neither), and the
 * library minus the setlist. A medley is one candidate (`medley` set), like
 * the setlist detail shows it. Filtered by `query` on title or artist (a
 * medley also by its label or any member).
 */
export function playNextGroups<S extends PlayNextSong>(
  items: SetlistItem[],
  currentIndex: number,
  songsById: Record<string, S>,
  library: readonly S[],
  query: string
): PlayNextGroups<S> {
  const folded = foldSearch(query);
  const remaining: PlayNextCandidate<S>[] = [];
  const played: PlayNextCandidate<S>[] = [];
  const inSetlist = new Set<string>();
  const start = items.length === 0 ? 0 : groupStart(items, currentIndex);
  const end = items.length === 0 ? -1 : groupEnd(items, currentIndex);

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (!isSongItem(item)) continue;
    const target = index > end ? remaining : played;
    if (isMedleyMember(item)) {
      // One row per medley: a member picked moves (or jumps to) the whole block anyway.
      const first = index;
      const last = groupEnd(items, index);
      const members = items.slice(index, last + 1).filter(isSongItem);
      members.forEach((member) => inSetlist.add(member.song_id));
      const songs = members.map((member) => songsById[member.song_id]).filter((song): song is S => Boolean(song));
      const isCurrent = index >= start && index <= end;
      index = last;
      if (isCurrent || songs.length === 0) continue;
      const label = item.medley.label?.trim() || undefined;
      const labelMatches = !!folded && !!label && foldSearch(label).includes(folded);
      if (!labelMatches && !songs.some((song) => matches(song, folded))) continue;
      target.push({ song: songs[0], index: first, medley: { id: item.medley.id, label, songs } });
      continue;
    }
    inSetlist.add(item.song_id);
    if (index >= start && index <= end) continue;
    const song = songsById[item.song_id];
    if (!song || !matches(song, folded)) continue;
    target.push({ song, index });
  }

  const libraryCandidates = library
    .filter((song) => !inSetlist.has(song.id) && matches(song, folded))
    .sort((a, b) => a.title.localeCompare(b.title))
    .map((song) => ({ song }));

  return { remaining, played, library: libraryCandidates };
}

/** A band shown in Play next's "Other bands" group (AC11). */
export interface PlayNextBand {
  id: number;
  name: string;
  /** CSS background of the band's dot (`bandColorMap`). */
  color: string;
}

export interface PlayNextOtherBandGroup<S extends PlayNextSong = PlayNextSong> {
  band: PlayNextBand;
  songs: PlayNextCandidate<S>[];
}

/**
 * The other bands' songs grouped by band, in `bands` order, each by title,
 * filtered by `query` like the other groups; bands with no song left are
 * dropped. The songs a caller passes are already the ones this band lacks.
 */
export function otherBandGroups<S extends PlayNextSong & { band_id: number }>(
  songs: readonly S[],
  bands: readonly PlayNextBand[],
  query: string
): PlayNextOtherBandGroup<S>[] {
  const folded = foldSearch(query);
  const byBand = new Map<number, S[]>();
  for (const song of songs) {
    if (!matches(song, folded)) continue;
    const list = byBand.get(song.band_id);
    if (list) list.push(song);
    else byBand.set(song.band_id, [song]);
  }
  return bands
    .filter((band) => byBand.has(band.id))
    .map((band) => ({
      band,
      songs: byBand
        .get(band.id)!
        .sort((a, b) => a.title.localeCompare(b.title))
        .map((song) => ({ song })),
    }));
}

/** The song items Play next added on stage (Phase 3, AC15). */
export function liveAdditions(items: readonly SetlistItem[]): SetlistSongItem[] {
  return items.filter((item): item is SetlistSongItem => isSongItem(item) && item.live !== undefined);
}

/**
 * `items` without the songs added on stage, renumbered, medleys normalized
 * (AC15). Moves made in free order are not undone: the planned order is not
 * kept anywhere. Same array when nothing was added.
 */
export function withoutLiveAdditions(items: SetlistItem[]): SetlistItem[] {
  if (liveAdditions(items).length === 0) return items;
  const kept = items
    .filter((item) => !(isSongItem(item) && item.live))
    .map((item, position) => (item.position === position ? item : { ...item, position }));
  return normalizeMedleys(kept);
}

/** `items` with one song's live mark cleared ("Keep as planned", AC15). Same array when it has none. */
export function keepAsPlanned(items: SetlistItem[], songId: string): SetlistItem[] {
  const index = items.findIndex((item) => isSongItem(item) && item.song_id === songId && item.live);
  if (index === -1) return items;
  const planned: SetlistSongItem = { ...(items[index] as SetlistSongItem) };
  delete planned.live;
  return items.map((item, i) => (i === index ? planned : item));
}

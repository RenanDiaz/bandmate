import { createSongs, getSongsByIds, type Song } from "../services/songsService";
import { songCopyInput } from "../utils/songCopy";
import { findDuplicateSong } from "../utils/songMatch";

export interface PlayNextCopyResult {
  /** The song of this band to play: the new copy, or the one it already had. */
  song: Song;
  /** The source song's id when a copy was made (its sheet music follows), else null. */
  copiedFrom: string | null;
}

export interface PlayNextCopyDeps {
  getSongsByIds: typeof getSongsByIds;
  createSongs: typeof createSongs;
}

const defaultDeps: PlayNextCopyDeps = { getSongsByIds, createSongs };

/**
 * Brings another band's song into this band for Play next
 * (docs/specs/perform-play-next.md §1 #5, AC12): its full row, then the
 * duplicate check against this band's songs (title ≥ 0.85, `findDuplicateSong`:
 * the band's own song is used and nothing is copied), else one insert with
 * `songCopyInput` (lyrics, chords, key, tempo…; never timings, sheet music or
 * the backing-track flag). Rejects on any failure, before the setlist is
 * touched (AC13). The sheet music copy is the caller's, in the background.
 */
export async function copySongForPlayNext(
  sourceSongId: string,
  bandId: number,
  bandSongs: readonly Song[],
  deps: PlayNextCopyDeps = defaultDeps
): Promise<PlayNextCopyResult> {
  const [source] = await deps.getSongsByIds([sourceSongId]);
  if (!source) throw new Error("Source song not found");
  if (source.band_id === bandId) return { song: source, copiedFrom: null };
  const existing = findDuplicateSong(source.title, source.artist, bandSongs);
  if (existing) return { song: existing, copiedFrom: null };
  const [created] = await deps.createSongs([songCopyInput(source, bandId)]);
  if (!created) throw new Error("Song copy not created");
  return { song: created, copiedFrom: source.id };
}

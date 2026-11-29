import { diceSimilarity } from "./sheetMusicMatch";
import { normalizeForMatch } from "./sheetMusicNames";

/**
 * Matches a typed song title against a list of songs
 * (docs/specs/copy-songs-between-bands.md §2.7). Pure and in memory: it runs
 * on every keystroke of the new-song form.
 */

/** Lowest title similarity that counts as the same song. Strict on purpose. */
export const SONG_MATCH_THRESHOLD = 0.85;
/** Fewer typed characters (spaces and punctuation ignored) match nothing. */
export const SONG_MATCH_MIN_CHARS = 3;
/** Artist similarity from which two artists count as the same one. */
const ARTIST_AGREE_THRESHOLD = 0.8;

export interface MatchableSong {
  id: string;
  title: string;
  artist?: string | null;
}

export interface SongMatch<T extends MatchableSong> {
  song: T;
  /** 0–1, 1 = same title once normalized. */
  titleScore: number;
  /** null when the typed artist or the song's artist is empty. */
  artistAgrees: boolean | null;
}

/** Title similarity, 0–1, ignoring accents, case and punctuation. */
export function titleSimilarity(a: string, b: string): number {
  const x = normalizeForMatch(a);
  const y = normalizeForMatch(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  return diceSimilarity(x, y);
}

function artistAgreement(typed: string | null | undefined, other: string | null | undefined): boolean | null {
  const x = normalizeForMatch(typed ?? "");
  const y = normalizeForMatch(other ?? "");
  if (!x || !y) return null;
  return x === y || diceSimilarity(x, y) >= ARTIST_AGREE_THRESHOLD;
}

const artistRank = (agrees: boolean | null) => (agrees === true ? 2 : agrees === null ? 1 : 0);

/**
 * Songs whose title matches `title`, best first: by title score, then by
 * artist (same artist, then unknown, then a different one). A different
 * artist never hides a song (covers share titles), it only ranks it lower.
 */
export function findSongMatches<T extends MatchableSong>(
  title: string,
  artist: string | null | undefined,
  songs: readonly T[],
  { limit = 3 }: { limit?: number } = {}
): SongMatch<T>[] {
  if (normalizeForMatch(title).replace(/ /g, "").length < SONG_MATCH_MIN_CHARS) return [];
  return songs
    .map((song) => ({
      song,
      titleScore: titleSimilarity(title, song.title),
      artistAgrees: artistAgreement(artist, song.artist),
    }))
    .filter((match) => match.titleScore >= SONG_MATCH_THRESHOLD)
    .sort((a, b) => b.titleScore - a.titleScore || artistRank(b.artistAgrees) - artistRank(a.artistAgrees))
    .slice(0, limit);
}

/**
 * The song of this band the typed title (and artist, when both have one)
 * duplicates, or null (§2.8). A warning only: saving stays allowed.
 */
export function findDuplicateSong<T extends MatchableSong>(
  title: string,
  artist: string | null | undefined,
  songs: readonly T[]
): T | null {
  return findSongMatches(title, artist, songs, { limit: songs.length }).find((m) => m.artistAgrees !== false)?.song ?? null;
}

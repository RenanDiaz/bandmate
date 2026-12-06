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

interface PreparedSong<T> {
  song: T;
  /** Normalized title without spaces (what `diceSimilarity` compares). */
  compact: string;
  bigrams: Map<string, number>;
  artist: string | null | undefined;
}

function bigramsOf(compact: string): Map<string, number> {
  const bigrams = new Map<string, number>();
  for (let i = 0; i < compact.length - 1; i += 1) {
    const pair = compact.slice(i, i + 2);
    bigrams.set(pair, (bigrams.get(pair) ?? 0) + 1);
  }
  return bigrams;
}

/** `diceSimilarity` on prepared titles: the multiset overlap of their bigrams. */
function preparedSimilarity(a: { compact: string; bigrams: Map<string, number> }, b: PreparedSong<unknown>): number {
  if (a.compact === b.compact) return a.compact.length > 0 ? 1 : 0;
  if (a.compact.length < 2 || b.compact.length < 2) return 0;
  const [small, large] = a.bigrams.size <= b.bigrams.size ? [a.bigrams, b.bigrams] : [b.bigrams, a.bigrams];
  let overlap = 0;
  for (const [pair, count] of small) overlap += Math.min(count, large.get(pair) ?? 0);
  return (2 * overlap) / (a.compact.length - 1 + (b.compact.length - 1));
}

/**
 * `findDuplicateSong` against a fixed list, prepared once: the same answer,
 * fast enough to check every song of several bands against a band's library
 * (Play next's "Other bands", docs/specs/perform-play-next.md AC11). Titles
 * whose lengths alone rule out the threshold are skipped.
 */
export function createDuplicateFinder<T extends MatchableSong>(
  songs: readonly T[]
): (title: string, artist: string | null | undefined) => T | null {
  const prepared: PreparedSong<T>[] = songs.map((song) => {
    const compact = normalizeForMatch(song.title).replace(/ /g, "");
    return { song, compact, bigrams: bigramsOf(compact), artist: song.artist };
  });
  // Dice ≤ 2·min/(a+b) over bigram counts: below this length ratio it can't reach the threshold.
  const minRatio = SONG_MATCH_THRESHOLD / (2 - SONG_MATCH_THRESHOLD);

  return (title, artist) => {
    const compact = normalizeForMatch(title).replace(/ /g, "");
    if (compact.length < SONG_MATCH_MIN_CHARS) return null;
    const query = { compact, bigrams: bigramsOf(compact) };
    const pairs = compact.length - 1;
    let best: SongMatch<T> | null = null;
    for (const candidate of prepared) {
      const otherPairs = candidate.compact.length - 1;
      if (candidate.compact !== compact && Math.min(pairs, otherPairs) < minRatio * Math.max(pairs, otherPairs)) continue;
      const titleScore = preparedSimilarity(query, candidate);
      if (titleScore < SONG_MATCH_THRESHOLD) continue;
      const artistAgrees = artistAgreement(artist, candidate.artist);
      if (artistAgrees === false) continue;
      if (
        !best ||
        titleScore > best.titleScore ||
        (titleScore === best.titleScore && artistRank(artistAgrees) > artistRank(best.artistAgrees))
      ) {
        best = { song: candidate.song, titleScore, artistAgrees };
      }
    }
    return best?.song ?? null;
  };
}

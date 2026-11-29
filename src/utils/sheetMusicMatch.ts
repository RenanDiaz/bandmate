import { isInstrumentWord, normalizeForMatch } from "./sheetMusicNames";

/**
 * Matches PDF file names to the band's songs by title
 * (docs/specs/sheet-music-management.md §2.9). Pure: nothing is uploaded until
 * the user confirms the review table.
 */

export interface MatchSong {
  id: string;
  title: string;
  artist?: string | null;
}

export type MatchStatus = "matched" | "ambiguous" | "unmatched";

export interface FileMatch {
  /** Best song (preselected for `ambiguous`); null when unmatched. */
  songId: string | null;
  status: MatchStatus;
  /** Songs over the threshold, best first (at most 3). */
  candidates: string[];
}

/** Lowest score that counts as a match. */
export const MATCH_THRESHOLD = 0.6;
/** Two candidates closer than this are ambiguous. */
export const AMBIGUOUS_MARGIN = 0.08;

const words = (text: string) => normalizeForMatch(text).split(" ").filter(Boolean);

/** Dice coefficient on character bigrams, spaces ignored. */
export function diceSimilarity(a: string, b: string): number {
  const x = a.replace(/ /g, "");
  const y = b.replace(/ /g, "");
  if (x === y) return x.length > 0 ? 1 : 0;
  if (x.length < 2 || y.length < 2) return 0;
  const bigrams = new Map<string, number>();
  for (let i = 0; i < x.length - 1; i += 1) {
    const pair = x.slice(i, i + 2);
    bigrams.set(pair, (bigrams.get(pair) ?? 0) + 1);
  }
  let overlap = 0;
  for (let i = 0; i < y.length - 1; i += 1) {
    const pair = y.slice(i, i + 2);
    const count = bigrams.get(pair) ?? 0;
    if (count > 0) {
      bigrams.set(pair, count - 1);
      overlap += 1;
    }
  }
  return (2 * overlap) / (x.length - 1 + (y.length - 1));
}

/**
 * How well a file name fits a song, 0–1: the file's words without the
 * extension, instrument words and the song's artist (unless the title uses
 * them) are compared with the title. Exact = 1; the title as whole words
 * inside the name = 0.8–0.95 (more of the name covered scores higher);
 * otherwise character similarity, capped at 0.8.
 */
export function scoreFileForSong(fileName: string, song: MatchSong): number {
  const titleWords = words(song.title);
  if (titleWords.length === 0) return 0;
  const artistWords = new Set(words(song.artist ?? ""));
  const fileWords = words(fileName.replace(/\.pdf$/i, "")).filter(
    (word) => !isInstrumentWord(word) && (!artistWords.has(word) || titleWords.includes(word))
  );
  if (fileWords.length === 0) return 0;

  const file = fileWords.join(" ");
  const title = titleWords.join(" ");
  if (file === title) return 1;
  if (` ${file} `.includes(` ${title} `)) return 0.8 + 0.15 * (title.length / file.length);
  return diceSimilarity(file, title) * 0.8;
}

/** The best song for one file name. */
export function matchSheetMusicFile(fileName: string, songs: MatchSong[]): FileMatch {
  const scored = songs
    .map((song) => ({ id: song.id, score: scoreFileForSong(fileName, song) }))
    .filter((entry) => entry.score >= MATCH_THRESHOLD)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) return { songId: null, status: "unmatched", candidates: [] };
  const [best, second] = scored;
  const ambiguous = second !== undefined && best.score - second.score < AMBIGUOUS_MARGIN;
  return {
    songId: best.id,
    status: ambiguous ? "ambiguous" : "matched",
    candidates: scored.slice(0, 3).map((entry) => entry.id),
  };
}

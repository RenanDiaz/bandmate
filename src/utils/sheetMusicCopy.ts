import { normalizeForMatch } from "./sheetMusicNames";

/**
 * Which sheet music PDFs of a song in another band to copy into this band's
 * song (docs/specs/copy-songs-between-bands.md §2.14). Pure.
 */

export interface SheetMusicIdentity {
  id: string;
  name: string;
  instrument?: string | null;
  position?: number | null;
}

const identity = (row: SheetMusicIdentity) =>
  `${normalizeForMatch(row.name)}|${(row.instrument ?? "").trim().toLowerCase()}`;

/**
 * The source's PDFs, in their order, minus the ones the target already has
 * with the same name (accents, case and punctuation ignored) and instrument,
 * and minus repeats within the source itself.
 */
export function sheetMusicToCopy<T extends SheetMusicIdentity>(
  source: readonly T[],
  target: readonly SheetMusicIdentity[]
): T[] {
  const taken = new Set(target.map(identity));
  const result: T[] = [];
  for (const row of [...source].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))) {
    const key = identity(row);
    if (taken.has(key)) continue;
    taken.add(key);
    result.push(row);
  }
  return result;
}

import type { PageTiming } from "../services/songsService";

export interface TrimmedPageTimings {
  timings: PageTiming[];
  /** Page numbers whose timings were dropped, ascending. */
  droppedPages: number[];
}

/**
 * The page timings a replaced PDF keeps: every entry up to its last page
 * (docs/specs/sheet-music-management.md §2.2). `pageCount` null (the new PDF's
 * page count couldn't be read) keeps them all.
 */
export function trimPageTimings(timings: PageTiming[], pageCount: number | null): TrimmedPageTimings {
  if (pageCount === null || !Number.isFinite(pageCount) || pageCount < 1) {
    return { timings, droppedPages: [] };
  }
  const kept = timings.filter((timing) => timing.page <= pageCount);
  if (kept.length === timings.length) return { timings, droppedPages: [] };
  const droppedPages = [...new Set(timings.filter((timing) => timing.page > pageCount).map((t) => t.page))].sort(
    (a, b) => a - b
  );
  return { timings: kept, droppedPages };
}

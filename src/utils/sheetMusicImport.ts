import { guessInstrument, normalizeForMatch, suggestSheetMusicName } from "./sheetMusicNames";
import { matchSheetMusicFile, type MatchSong, type MatchStatus } from "./sheetMusicMatch";

/**
 * Rows of the band-wide sheet music import (docs/specs/sheet-music-management.md,
 * PR 2.2). Pure: the modal keeps the rows in state and uploads the included ones.
 */

/** At most this many files per import. */
export const MAX_IMPORT_FILES = 200;
const MAX_FILE_SIZE = 50 * 1024 * 1024;

export type ImportUploadStatus = "idle" | "uploading" | "done" | "failed";

export interface ImportRow {
  key: string;
  file: File;
  songId: string | null;
  match: MatchStatus;
  /** The song already has a PDF with this name (accents and case ignored). */
  duplicate: boolean;
  name: string;
  /** The user typed the name: changing the song no longer rewrites it. */
  nameEdited: boolean;
  instrument: string;
  include: boolean;
  status: ImportUploadStatus;
}

/** Names of each song's existing PDFs, by song id. */
export type ExistingSheetMusicNames = Map<string, readonly string[]>;

export function isDuplicateName(
  name: string,
  songId: string | null,
  existing: ExistingSheetMusicNames | null
): boolean {
  if (!songId || !existing) return false;
  const wanted = normalizeForMatch(name);
  if (!wanted) return false;
  return (existing.get(songId) ?? []).some((other) => normalizeForMatch(other) === wanted);
}

export interface BuiltImportRows {
  rows: ImportRow[];
  /** Files that aren't PDFs or are over 50 MB. */
  rejected: string[];
  /** Files left out past `MAX_IMPORT_FILES`. */
  truncated: number;
}

/**
 * One row per PDF, matched to a song. Matched and ambiguous rows start
 * included, unmatched and duplicate rows skipped. Hidden files (".DS_Store")
 * are ignored without a word; other non-PDFs are reported in `rejected`.
 */
export function buildImportRows(
  files: File[],
  songs: MatchSong[],
  existing: ExistingSheetMusicNames | null,
  options: { firstKey?: number; alreadyQueued?: number } = {}
): BuiltImportRows {
  const rejected: string[] = [];
  const pdfs: File[] = [];
  for (const file of files) {
    if (file.name.startsWith(".")) continue;
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    if (!isPdf || file.size > MAX_FILE_SIZE) rejected.push(file.name);
    else pdfs.push(file);
  }

  const room = Math.max(0, MAX_IMPORT_FILES - (options.alreadyQueued ?? 0));
  const kept = pdfs.slice(0, room);
  const songsById = new Map(songs.map((song) => [song.id, song]));
  let key = options.firstKey ?? 0;

  const rows = kept.map((file): ImportRow => {
    const match = matchSheetMusicFile(file.name, songs);
    const song = match.songId ? songsById.get(match.songId) : undefined;
    const name = suggestSheetMusicName(file.name, song?.title, song?.artist);
    const duplicate = isDuplicateName(name, match.songId, existing);
    key += 1;
    return {
      key: `i${key}`,
      file,
      songId: match.songId,
      match: match.status,
      duplicate,
      name,
      nameEdited: false,
      instrument: guessInstrument(file.name),
      include: match.songId !== null && !duplicate,
      status: "idle",
    };
  });

  return { rows, rejected, truncated: pdfs.length - kept.length };
}

/**
 * The row after the user picks a song: the name follows the new title unless
 * the user typed it, a picked song counts as matched, and the row is included
 * unless the song already has a PDF with that name.
 */
export function withSong(
  row: ImportRow,
  songId: string | null,
  songs: MatchSong[],
  existing: ExistingSheetMusicNames | null
): ImportRow {
  const song = songId ? songs.find((candidate) => candidate.id === songId) : undefined;
  const name = row.nameEdited ? row.name : suggestSheetMusicName(row.file.name, song?.title, song?.artist);
  const duplicate = isDuplicateName(name, songId, existing);
  return {
    ...row,
    songId: song ? song.id : null,
    match: song ? "matched" : "unmatched",
    name,
    duplicate,
    include: song !== undefined && !duplicate,
  };
}

/** The row after the user edits its name. */
export function withName(row: ImportRow, name: string, existing: ExistingSheetMusicNames | null): ImportRow {
  return { ...row, name, nameEdited: true, duplicate: isDuplicateName(name, row.songId, existing) };
}

export type ImportRowChip = MatchStatus | "duplicate" | "uploading" | "done" | "failed";

/** The one chip a row shows: upload state first, then duplicate, then the match. */
export function importRowChip(row: ImportRow): ImportRowChip {
  if (row.status === "uploading" || row.status === "done" || row.status === "failed") return row.status;
  if (row.duplicate) return "duplicate";
  return row.match;
}

/** Rows the user should look at before uploading. */
export function needsAttention(row: ImportRow): boolean {
  if (row.status === "done") return false;
  return row.match !== "matched" || row.duplicate || row.status === "failed" || (row.include && !row.name.trim());
}

/** Rows the next upload sends. */
export function rowsToUpload(rows: ImportRow[]): ImportRow[] {
  return rows.filter((row) => row.include && row.songId !== null && row.status !== "done");
}

/** Every row that would be uploaded has a song and a name. */
export function canUpload(rows: ImportRow[]): boolean {
  const pending = rowsToUpload(rows);
  return pending.length > 0 && pending.every((row) => !!row.name.trim());
}

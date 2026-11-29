import { supabase } from "../lib/supabaseClient";
import type { PageTiming } from "./songsService";
import { PermissionError, isRowFilteredError } from "./permissionError";
import { canUserEditContent } from "./bandMembersService";
import {
  copySheetMusicFile,
  newFileVersion,
  removeSheetMusicFileQuietly,
  sheetMusicPath,
  uploadSheetMusicFile,
  validateSheetMusicFile,
} from "./sheetMusicStorageService";
import { trimPageTimings } from "../utils/pageTimings";
import { sheetMusicToCopy } from "../utils/sheetMusicCopy";

export interface SheetMusic {
  id: string;
  song_id: string;
  name: string;
  instrument?: string;
  file_url: string;
  page_timings: PageTiming[];
  position: number;
  created_at: string;
  updated_at: string;
}

export interface UpdateSheetMusicInput {
  name?: string;
  instrument?: string;
  file_url?: string;
  page_timings?: PageTiming[];
  position?: number;
}

// Common instrument options for UI
export const INSTRUMENT_OPTIONS = [
  { value: "guitar", label: "Guitar", icon: "bi-music-note" },
  { value: "bass", label: "Bass", icon: "bi-music-note" },
  { value: "drums", label: "Drums", icon: "bi-music-note-beamed" },
  { value: "piano", label: "Piano/Keys", icon: "bi-music-note-list" },
  { value: "vocals", label: "Vocals", icon: "bi-mic" },
  { value: "brass", label: "Brass", icon: "bi-music-note" },
  { value: "strings", label: "Strings", icon: "bi-music-note" },
  { value: "full", label: "Full Score", icon: "bi-file-earmark-music" },
  { value: "other", label: "Other", icon: "bi-file-earmark" },
] as const;

/**
 * Get all sheet music for a song
 */
export async function getSheetMusicForSong(songId: string): Promise<SheetMusic[]> {
  const { data, error } = await supabase
    .from("song_sheet_music")
    .select("*")
    .eq("song_id", songId)
    .order("position", { ascending: true });

  if (error) {
    console.error("Error fetching sheet music:", error);
    throw error;
  }

  return data || [];
}

/** The columns the offline update check compares (spec §6.3). */
export interface SheetMusicFingerprintRow {
  id: string;
  song_id: string;
  updated_at: string;
  file_url: string;
}

/**
 * `id, song_id, updated_at, file_url` of every sheet music row of the given
 * songs, for the offline update check. `[]` without a round-trip for no ids.
 */
export async function getSheetMusicFingerprintRows(songIds: string[]): Promise<SheetMusicFingerprintRow[]> {
  const uniqueIds = [...new Set(songIds)];
  if (uniqueIds.length === 0) return [];

  const { data, error } = await supabase
    .from("song_sheet_music")
    .select("id, song_id, updated_at, file_url")
    .in("song_id", uniqueIds);

  if (error) throw error;
  return data || [];
}

/**
 * Get all sheet music for several songs in one query, grouped by song_id and
 * sorted by position. Every requested id is present (an empty array when the
 * song has no PDFs).
 */
export async function getSheetMusicForSongs(
  songIds: string[]
): Promise<Record<string, SheetMusic[]>> {
  const uniqueIds = [...new Set(songIds)];
  const grouped: Record<string, SheetMusic[]> = {};
  for (const id of uniqueIds) grouped[id] = [];
  if (uniqueIds.length === 0) return grouped;

  const { data, error } = await supabase
    .from("song_sheet_music")
    .select("*")
    .in("song_id", uniqueIds)
    .order("position", { ascending: true });

  if (error) {
    console.error("Error fetching sheet music:", error);
    throw error;
  }

  for (const row of (data || []) as SheetMusic[]) {
    (grouped[row.song_id] ??= []).push(row);
  }
  // The query is already ordered; sort again so the contract doesn't depend on it.
  for (const list of Object.values(grouped)) {
    list.sort((a, b) => a.position - b.position);
  }
  return grouped;
}

/**
 * Get a single sheet music entry by ID
 */
export async function getSheetMusicById(id: string): Promise<SheetMusic | null> {
  const { data, error } = await supabase
    .from("song_sheet_music")
    .select("*")
    .eq("id", id)
    .single();

  if (error) {
    if (error.code === "PGRST116") return null; // Not found
    console.error("Error fetching sheet music:", error);
    throw error;
  }

  return data;
}

export interface AddSheetMusicInput {
  bandId: number;
  songId: string;
  name: string;
  instrument?: string;
}

/**
 * Uploads a PDF and creates its row, in that order: the id is generated here,
 * the file goes to `{bandId}/{songId}/{id}.pdf`, then the row is inserted with
 * that id and path. A failed insert removes the uploaded file, so no row ever
 * has an empty `file_url` (docs/specs/sheet-music-management.md §2.3).
 */
export async function addSheetMusic(file: File, input: AddSheetMusicInput): Promise<SheetMusic> {
  validateSheetMusicFile(file);
  const id = crypto.randomUUID();
  const path = sheetMusicPath(input.bandId, input.songId, id);

  await uploadSheetMusicFile(file, input.bandId, path);

  try {
    const existing = await getSheetMusicForSong(input.songId);
    const { data, error } = await supabase
      .from("song_sheet_music")
      .insert({
        id,
        song_id: input.songId,
        name: input.name,
        instrument: input.instrument || null,
        file_url: path,
        position: existing.length,
        page_timings: [],
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  } catch (err) {
    console.error("Error creating sheet music:", err);
    await removeSheetMusicFileQuietly(path);
    throw err;
  }
}

export interface CopySheetMusicResult {
  copied: number;
  /** Source PDFs the target already had (same name and instrument). */
  skipped: number;
  failed: number;
}

/**
 * Copies the sheet music of a song in another band into this band's song, as
 * this band's own files (docs/specs/copy-songs-between-bands.md §2.14): for
 * each PDF the target lacks, a Storage copy to `{bandId}/{songId}/{newId}.pdf`,
 * then its row (name, instrument, after the target's own; no page timings).
 * A failed insert removes the copied object. One PDF at a time; a failure is
 * counted and the rest go on. Throws `PermissionError` when the user can't
 * edit the target band.
 */
export async function copySheetMusicToSong(
  sourceSongId: string,
  target: { songId: string; bandId: number }
): Promise<CopySheetMusicResult> {
  const hasPermission = await canUserEditContent(target.bandId);
  if (!hasPermission) throw new PermissionError("song_sheet_music.copy");

  const source = await getSheetMusicForSong(sourceSongId);
  const existing = await getSheetMusicForSong(target.songId);
  const toCopy = sheetMusicToCopy(source, existing);
  let position = existing.reduce((max, row) => Math.max(max, row.position ?? 0), -1) + 1;
  let copied = 0;
  let failed = 0;

  for (const row of toCopy) {
    const id = crypto.randomUUID();
    const path = sheetMusicPath(target.bandId, target.songId, id);
    try {
      await copySheetMusicFile(row.file_url, path);
    } catch (err) {
      console.error("Could not copy sheet music file:", row.file_url, err);
      failed += 1;
      continue;
    }
    const { error } = await supabase.from("song_sheet_music").insert({
      id,
      song_id: target.songId,
      name: row.name,
      instrument: row.instrument || null,
      file_url: path,
      position,
      page_timings: [],
    });
    if (error) {
      console.error("Could not save copied sheet music:", error);
      await removeSheetMusicFileQuietly(path);
      failed += 1;
      continue;
    }
    copied += 1;
    position += 1;
  }

  return { copied, skipped: source.length - toCopy.length, failed };
}

/**
 * Renames a PDF and/or changes its instrument (empty clears it). A write RLS
 * filtered out throws `PermissionError`.
 */
export async function updateSheetMusicDetails(
  id: string,
  details: { name: string; instrument?: string | null }
): Promise<SheetMusic> {
  const { data, error } = await supabase
    .from("song_sheet_music")
    .update({ name: details.name, instrument: details.instrument || null })
    .eq("id", id)
    .select()
    .single();

  if (error) {
    if (isRowFilteredError(error)) throw new PermissionError("song_sheet_music.update");
    console.error("Error updating sheet music:", error);
    throw error;
  }
  return data;
}

export interface ReplaceSheetMusicResult {
  sheetMusic: SheetMusic;
  /** Pages whose timings were dropped because the new PDF is shorter. */
  droppedTimingPages: number[];
}

/**
 * Replaces a PDF's file and keeps its row: id, position, members'
 * preferences and the page timings that still fit (`pageCount` null keeps
 * them all). The new file gets a new path; the old one is removed once the
 * row points at the new one (docs/specs/sheet-music-management.md §2.1–2.2).
 */
export async function replaceSheetMusicFile(
  current: SheetMusic,
  file: File,
  bandId: number,
  pageCount: number | null
): Promise<ReplaceSheetMusicResult> {
  validateSheetMusicFile(file);
  const path = sheetMusicPath(bandId, current.song_id, current.id, newFileVersion());
  const { timings, droppedPages } = trimPageTimings(current.page_timings ?? [], pageCount);

  await uploadSheetMusicFile(file, bandId, path);

  const updates: UpdateSheetMusicInput = { file_url: path };
  if (droppedPages.length > 0) updates.page_timings = timings;

  const { data, error } = await supabase
    .from("song_sheet_music")
    .update(updates)
    .eq("id", current.id)
    .select()
    .single();

  if (error) {
    await removeSheetMusicFileQuietly(path);
    if (isRowFilteredError(error)) throw new PermissionError("song_sheet_music.update");
    console.error("Error replacing sheet music:", error);
    throw error;
  }

  if (current.file_url && current.file_url !== path) {
    await removeSheetMusicFileQuietly(current.file_url);
  }

  return { sheetMusic: data, droppedTimingPages: droppedPages };
}

/** What the song library shows about one song's sheet music. */
export interface SongSheetMusicSummary {
  count: number;
  /** Instrument values of its PDFs (untagged PDFs add nothing). */
  instruments: Set<string>;
  /** Names of its PDFs (the import's duplicate check). */
  names: string[];
}

export type SheetMusicSummary = Map<string, SongSheetMusicSummary>;

/** Groups `song_id, instrument` rows by song. Pure; songs without PDFs have no entry. */
export function summarizeSheetMusic(
  rows: Array<{ song_id: string; instrument?: string | null; name?: string | null }>
): SheetMusicSummary {
  const summary: SheetMusicSummary = new Map();
  for (const row of rows) {
    let entry = summary.get(row.song_id);
    if (!entry) {
      entry = { count: 0, instruments: new Set(), names: [] };
      summary.set(row.song_id, entry);
    }
    entry.count += 1;
    if (row.instrument) entry.instruments.add(row.instrument);
    if (row.name) entry.names.push(row.name);
  }
  return summary;
}

/**
 * Sheet music count and instruments of every song of a band, in one query
 * (docs/specs/sheet-music-management.md §2.6). Rejects on any error: the
 * library then renders without badges or sheet-music filters.
 */
export async function getSheetMusicSummary(bandId: number): Promise<SheetMusicSummary> {
  const { data, error } = await supabase
    .from("song_sheet_music")
    .select("song_id, instrument, name, songs!inner(band_id)")
    .eq("songs.band_id", bandId);

  if (error) throw error;
  return summarizeSheetMusic((data ?? []) as Array<{ song_id: string; instrument?: string | null; name?: string | null }>);
}

/**
 * Update a sheet music entry
 */
export async function updateSheetMusic(
  id: string,
  updates: UpdateSheetMusicInput
): Promise<SheetMusic> {
  const { data, error } = await supabase
    .from("song_sheet_music")
    .update(updates)
    .eq("id", id)
    .select()
    .single();

  if (error) {
    console.error("Error updating sheet music:", error);
    throw error;
  }

  return data;
}

/**
 * Update page timings for a sheet music entry
 */
export async function updateSheetMusicPageTimings(
  id: string,
  pageTimings: PageTiming[]
): Promise<SheetMusic> {
  return updateSheetMusic(id, { page_timings: pageTimings });
}

/**
 * Delete a sheet music entry
 */
export async function deleteSheetMusic(id: string): Promise<void> {
  const { error } = await supabase
    .from("song_sheet_music")
    .delete()
    .eq("id", id);

  if (error) {
    console.error("Error deleting sheet music:", error);
    throw error;
  }
}

/**
 * Reorder sheet music entries for a song (band-wide default order).
 * `orderedIds` is the full list of the song's sheet music ids in the new order.
 */
export async function reorderSheetMusic(
  songId: string,
  orderedIds: string[]
): Promise<void> {
  const results = await Promise.all(
    orderedIds.map((id, position) =>
      supabase
        .from("song_sheet_music")
        .update({ position })
        .eq("id", id)
        .eq("song_id", songId)
    )
  );

  const failed = results.find((r) => r.error);
  if (failed?.error) {
    console.error("Error reordering sheet music:", failed.error);
    throw failed.error;
  }
}

/**
 * Get the icon class for an instrument
 */
export function getInstrumentIcon(instrument?: string): string {
  const option = INSTRUMENT_OPTIONS.find((o) => o.value === instrument);
  return option?.icon || "bi-file-earmark-music";
}

/**
 * Get the label for an instrument
 */
export function getInstrumentLabel(instrument?: string): string {
  const option = INSTRUMENT_OPTIONS.find((o) => o.value === instrument);
  return option?.label || instrument || "Sheet Music";
}

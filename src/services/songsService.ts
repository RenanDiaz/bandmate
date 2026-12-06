import { supabase } from "../lib/supabaseClient";
import { getSessionUser } from "../lib/authSession";
import { canUserEditContent } from "./bandMembersService";
import { PermissionError } from "./permissionError";
import { removeSongFromSetlists } from "./setlistsService";
import {
  transposeChordSheet,
  transposeKey,
  usesFlats,
  getSemitonesBetweenKeys,
} from "../lib/transposition";

// Timing data interfaces for syncing lyrics/chords with audio
export interface SectionTiming {
  name: string; // e.g., "Verse 1", "Chorus", "Bridge"
  lineStart: number; // First line index of the section
  lineEnd: number; // Last line index of the section
  startTime: number; // Start time in seconds
}

export interface LineTiming {
  lineIndex: number; // Line index in lyrics/chords text
  startTime: number; // Start time in seconds
}

export interface TimingData {
  sectionTimings?: SectionTiming[]; // Legacy: used when only one content type exists
  chordSectionTimings?: SectionTiming[]; // Sections for chords
  lyricsSectionTimings?: SectionTiming[]; // Sections for lyrics
  lineTimings?: LineTiming[];
}

// Page timing for syncing PDF sheet music with audio
export interface PageTiming {
  page: number; // 1-indexed page number
  startTime: number; // Start time in seconds
}

export interface Song {
  id: string;
  user_id: string;
  band_id: number;
  title: string;
  artist?: string;
  album?: string;
  album_art?: string;
  release_date?: string;
  spotify_url?: string;
  lyrics?: string;
  chords?: string;
  key?: string;
  original_key?: string;
  tempo?: number;
  duration?: number;
  time_signature?: number;
  popularity?: number;
  energy?: number;
  danceability?: number;
  tags?: string[];
  language?: string;
  country?: string;
  created_at: string;
  /**
   * Set by the database on every update (trigger). Optional in the type only
   * because offline snapshots saved before the column existed lack it.
   */
  updated_at?: string;
  has_backing_tracks?: boolean;
  timing_data?: TimingData;
  sheet_music_url?: string;
  sheet_music_page_timings?: PageTiming[];
}

export async function getMySongs(): Promise<Song[]> {
  const { data, error } = await supabase
    .from("songs")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data;
}

export async function getBandSongs(bandId: number): Promise<Song[]> {
  const { data, error } = await supabase
    .from("songs")
    .select("*")
    .eq("band_id", bandId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return data;
}

/**
 * Get only the given songs (e.g. the ones a setlist references), in no
 * particular order. Missing or RLS-hidden ids are simply absent.
 */
export async function getSongsByIds(ids: string[]): Promise<Song[]> {
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0) return [];

  const { data, error } = await supabase
    .from("songs")
    .select("*")
    .in("id", uniqueIds);

  if (error) throw error;
  return data;
}

/** The columns `getSongsForBands` reads: enough to match a title and show it. */
export type SongMatchRow = Pick<Song, "id" | "band_id" | "title" | "artist" | "key" | "tempo">;

/**
 * Light rows of every song of the given bands, in one query (copy from your
 * other bands, docs/specs/copy-songs-between-bands.md §2.7). RLS returns only
 * bands the user is in. `[]` without a round-trip for no ids.
 */
export async function getSongsForBands(bandIds: number[]): Promise<SongMatchRow[]> {
  const uniqueIds = [...new Set(bandIds)];
  if (uniqueIds.length === 0) return [];

  const { data, error } = await supabase
    .from("songs")
    .select("id, band_id, title, artist, key, tempo")
    .in("band_id", uniqueIds);

  if (error) throw error;
  return data || [];
}

/**
 * `id, updated_at` of the given songs, for the offline update check (spec
 * §6.3). Missing or RLS-hidden ids are simply absent.
 */
export async function getSongTimestamps(ids: string[]): Promise<Array<{ id: string; updated_at: string }>> {
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0) return [];

  const { data, error } = await supabase
    .from("songs")
    .select("id, updated_at")
    .in("id", uniqueIds);

  if (error) throw error;
  return data || [];
}

export interface CreateSongInput {
  title: string;
  band_id: number;
  artist?: string;
  album?: string;
  album_art?: string;
  release_date?: string;
  spotify_url?: string;
  lyrics?: string;
  chords?: string;
  key?: string;
  /** The key before a transposition; set when copying a transposed song. */
  original_key?: string;
  tempo?: number;
  duration?: number;
  time_signature?: number;
  popularity?: number;
  energy?: number;
  danceability?: number;
  tags?: string[];
  language?: string;
  country?: string;
  has_backing_tracks?: boolean;
}

/**
 * `undefined` leaves a column untouched (it is dropped from the UPDATE body);
 * `null` clears it. The edit form sends `null` for an emptied field.
 */
export interface UpdateSongInput {
  title?: string;
  artist?: string | null;
  album?: string | null;
  album_art?: string | null;
  release_date?: string | null;
  spotify_url?: string | null;
  lyrics?: string | null;
  chords?: string | null;
  key?: string | null;
  /** The key before a transposition; null clears it (a copy from an untransposed song). */
  original_key?: string | null;
  tempo?: number | null;
  duration?: number | null;
  time_signature?: number | null;
  popularity?: number | null;
  energy?: number | null;
  danceability?: number | null;
  tags?: string[] | null;
  language?: string | null;
  country?: string | null;
  has_backing_tracks?: boolean;
  timing_data?: TimingData | null;
  sheet_music_url?: string | null;
  sheet_music_page_timings?: PageTiming[] | null;
}

export async function createSong(song: CreateSongInput) {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;

  if (!user) throw new Error("User not authenticated");

  const { data, error } = await supabase
    .from("songs")
    .insert([{ ...song, user_id: user.id }])
    .select()
    .single();

  if (error) throw error;
  return data;
}

/**
 * Several songs in one insert, all or nothing (copy songs from another band,
 * docs/specs/copy-songs-between-bands.md §2.10). An RLS refusal (42501) is a
 * `PermissionError`.
 */
export async function createSongs(songs: CreateSongInput[]): Promise<Song[]> {
  if (songs.length === 0) return [];
  // The stored session, not getUser(): Play next copies a song on stage, where
  // a round-trip to the auth server can take seconds (RLS still checks the JWT).
  const user = await getSessionUser();

  if (!user) throw new Error("User not authenticated");

  const { data, error } = await supabase
    .from("songs")
    .insert(songs.map((song) => ({ ...song, user_id: user.id })))
    .select();

  if (error) {
    if (error.code === "42501") throw new PermissionError("songs.insert");
    throw error;
  }
  return data || [];
}

export async function updateSong(songId: string, updates: UpdateSongInput) {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;

  if (!user) throw new Error("User not authenticated");

  // First get the song to check band membership
  const { data: song, error: fetchError } = await supabase
    .from("songs")
    .select("band_id")
    .eq("id", songId)
    .single();

  if (fetchError) throw fetchError;
  if (!song) throw new Error("Song not found");

  // Check if user has permission to edit content in this band
  const hasPermission = await canUserEditContent(song.band_id);
  if (!hasPermission) {
    throw new PermissionError("songs.update");
  }

  const { data, error } = await supabase
    .from("songs")
    .update(updates)
    .eq("id", songId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function deleteSong(songId: string) {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;

  if (!user) throw new Error("User not authenticated");

  // First get the song to check band membership
  const { data: song, error: fetchError } = await supabase
    .from("songs")
    .select("band_id")
    .eq("id", songId)
    .single();

  if (fetchError) throw fetchError;
  if (!song) throw new Error("Song not found");

  // Check if user has permission to edit content in this band
  const hasPermission = await canUserEditContent(song.band_id);
  if (!hasPermission) {
    throw new PermissionError("songs.delete");
  }

  // Ask for the deleted id: RLS filters a refused row out and PostgREST still
  // answers 200, so an empty result is the only sign the delete was refused.
  const { data, error } = await supabase
    .from("songs")
    .delete()
    .eq("id", songId)
    .select("id");

  if (error) throw error;
  if (!data || data.length === 0) throw new PermissionError("songs.delete");

  // The setlists keep their songs in a JSONB column, with no foreign key: take
  // the song out of them too. The song is already gone, so a failure here only
  // logs; the views skip a missing song anyway (`withoutMissingSongs`).
  try {
    await removeSongFromSetlists(song.band_id, songId);
  } catch (cleanupError) {
    console.warn("Song deleted, but removing it from setlists failed:", cleanupError);
  }
}

// Timing data functions for syncing lyrics/chords with audio

export async function getSongTimingData(songId: string): Promise<TimingData | null> {
  const { data, error } = await supabase
    .from("songs")
    .select("timing_data")
    .eq("id", songId)
    .single();

  if (error) throw error;
  return data?.timing_data ?? null;
}

export async function updateSongTimingData(
  songId: string,
  timingData: TimingData | null
): Promise<Song> {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;

  if (!user) throw new Error("User not authenticated");

  // First get the song to check band membership
  const { data: song, error: fetchError } = await supabase
    .from("songs")
    .select("band_id")
    .eq("id", songId)
    .single();

  if (fetchError) throw fetchError;
  if (!song) throw new Error("Song not found");

  // Check if user has permission to edit content in this band
  const hasPermission = await canUserEditContent(song.band_id);
  if (!hasPermission) {
    throw new PermissionError("songs.update");
  }

  const { data, error } = await supabase
    .from("songs")
    .update({ timing_data: timingData })
    .eq("id", songId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

/**
 * Transposes a song by the given number of semitones
 *
 * @param songId - The ID of the song to transpose
 * @param semitones - Number of semitones to transpose (positive = up, negative = down)
 * @returns The updated song with transposed chords and key
 */
export async function transposeSong(
  songId: string,
  semitones: number
): Promise<Song> {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;

  if (!user) throw new Error("User not authenticated");

  // Get the full song data
  const { data: song, error: fetchError } = await supabase
    .from("songs")
    .select("*")
    .eq("id", songId)
    .single();

  if (fetchError) throw fetchError;
  if (!song) throw new Error("Song not found");

  // Check if user has permission to edit content in this band
  const hasPermission = await canUserEditContent(song.band_id);
  if (!hasPermission) {
    throw new PermissionError("songs.update");
  }

  // If this is the first transposition, save the original key
  const originalKey = song.original_key || song.key;

  // Transpose the key first to know the target key
  const transposedKey = song.key
    ? transposeKey(song.key, semitones)
    : song.key;

  // Determine if we should use flats based on the TARGET key (not current)
  const preferFlats = usesFlats(transposedKey);

  // Transpose chords using the correct flat/sharp preference for the target key
  const transposedChords = song.chords
    ? transposeChordSheet(song.chords, semitones, preferFlats)
    : song.chords;

  // Update the song
  const { data, error } = await supabase
    .from("songs")
    .update({
      chords: transposedChords,
      key: transposedKey,
      original_key: originalKey,
    })
    .eq("id", songId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

/**
 * Resets a song's transposition back to its original key
 *
 * @param songId - The ID of the song to reset
 * @returns The updated song with original chords and key
 */
export async function resetSongTransposition(songId: string): Promise<Song> {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;

  if (!user) throw new Error("User not authenticated");

  // Get the full song data
  const { data: song, error: fetchError } = await supabase
    .from("songs")
    .select("*")
    .eq("id", songId)
    .single();

  if (fetchError) throw fetchError;
  if (!song) throw new Error("Song not found");

  // If there's no original key, nothing to reset
  if (!song.original_key || song.original_key === song.key) {
    return song;
  }

  // Check if user has permission to edit content in this band
  const hasPermission = await canUserEditContent(song.band_id);
  if (!hasPermission) {
    throw new PermissionError("songs.update");
  }

  // Calculate semitones to get back to original
  const semitones = getSemitonesBetweenKeys(song.key, song.original_key);
  const preferFlats = usesFlats(song.original_key);

  // Transpose chords back to original
  const originalChords = song.chords
    ? transposeChordSheet(song.chords, semitones, preferFlats)
    : song.chords;

  // Update the song back to original key
  const { data, error } = await supabase
    .from("songs")
    .update({
      chords: originalChords,
      key: song.original_key,
    })
    .eq("id", songId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

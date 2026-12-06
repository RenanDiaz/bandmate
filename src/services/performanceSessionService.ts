import type { RealtimeChannel } from "@supabase/supabase-js";
import { getBandMemberNames } from "./bandMembersService";
import { supabase } from "../lib/supabaseClient";

export interface PerformanceSession {
  id: string;
  setlist_id: string;
  band_id: number;
  host_user_id: string;
  current_song_index: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  // Audio sync fields
  current_time_ms: number;
  is_playing: boolean;
  playback_updated_at: string | null;
  /**
   * Play next (docs/specs/perform-play-next.md §1 #9): the key of the item the
   * host is on, and the setlist's updated_at as the host has it. Absent on
   * rows written by older clients or before the migration.
   */
  current_item_key?: string | null;
  items_updated_at?: string | null;
  // Populated via join or separate query
  host_display_name?: string;
}

export interface CreateSessionInput {
  setlist_id: string;
  band_id: number;
}

/**
 * Create a new performance session (caller becomes host)
 * Only one active session per band is allowed
 */
export async function createSession(
  input: CreateSessionInput
): Promise<PerformanceSession> {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) throw new Error("User not authenticated");

  // First, deactivate any existing sessions for this band
  await supabase
    .from("performance_sessions")
    .update({ is_active: false })
    .eq("band_id", input.band_id)
    .eq("is_active", true);

  // Create new session for the band
  const { data, error } = await supabase
    .from("performance_sessions")
    .insert([
      {
        setlist_id: input.setlist_id,
        band_id: input.band_id,
        host_user_id: user.id,
        current_song_index: 0,
        is_active: true,
      },
    ])
    .select()
    .single();

  if (error) throw error;

  return data;
}

/**
 * Get an active session for a band
 */
export async function getActiveSessionForBand(
  bandId: number
): Promise<PerformanceSession | null> {
  const { data, error } = await supabase
    .from("performance_sessions")
    .select("*")
    .eq("band_id", bandId)
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(1)
    .single();

  if (error) {
    if (error.code === "PGRST116") return null; // Not found
    throw error;
  }

  return data;
}

/** Where the host is, by item (Play next): sent next to the index. */
export interface SyncItemPosition {
  itemKey: string | null;
  itemsUpdatedAt: string | null;
}

/**
 * PostgREST's "column not found" (PGRST204): the Play next migration is not
 * applied yet. Sync then keeps writing the index alone for this page's life.
 */
let itemColumnsMissing = false;

/**
 * Update the current song index (host only), with the item position when
 * given. If the database lacks the item columns, retries with the index alone.
 */
export async function updateSongIndex(
  sessionId: string,
  songIndex: number,
  position?: SyncItemPosition
): Promise<void> {
  const base = { current_song_index: songIndex, updated_at: new Date().toISOString() };
  if (position && !itemColumnsMissing) {
    const { error } = await supabase
      .from("performance_sessions")
      .update({ ...base, current_item_key: position.itemKey, items_updated_at: position.itemsUpdatedAt })
      .eq("id", sessionId);
    if (!error) return;
    if ((error as { code?: string }).code !== "PGRST204") throw error;
    itemColumnsMissing = true;
    console.warn("performance_sessions has no item columns yet; syncing the index only.");
  }
  const { error } = await supabase.from("performance_sessions").update(base).eq("id", sessionId);
  if (error) throw error;
}

/** Tests only: forget a missing-column fallback. */
export function __resetSyncColumnsForTests(): void {
  itemColumnsMissing = false;
}

/**
 * Update audio playback state (host only)
 * Used to sync audio position and play/pause state to viewers
 */
export async function updatePlaybackState(
  sessionId: string,
  currentTimeMs: number,
  isPlaying: boolean
): Promise<void> {
  const { error } = await supabase
    .from("performance_sessions")
    .update({
      current_time_ms: currentTimeMs,
      is_playing: isPlaying,
      playback_updated_at: new Date().toISOString(),
    })
    .eq("id", sessionId);

  if (error) throw error;
}

/**
 * End a session (host only)
 */
export async function endSession(sessionId: string): Promise<void> {
  const { error } = await supabase
    .from("performance_sessions")
    .update({
      is_active: false,
      updated_at: new Date().toISOString(),
    })
    .eq("id", sessionId);

  if (error) throw error;
}

/**
 * Subscribe to session changes via Supabase Realtime
 * Returns channel for cleanup
 */
export function subscribeToSession(
  sessionId: string,
  onUpdate: (session: PerformanceSession) => void
): RealtimeChannel {
  const channel = supabase
    .channel(`performance_session:${sessionId}`)
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "performance_sessions",
        filter: `id=eq.${sessionId}`,
      },
      (payload) => {
        onUpdate(payload.new as PerformanceSession);
      }
    )
    .subscribe();

  return channel;
}

/**
 * Unsubscribe from session changes
 */
export async function unsubscribeFromSession(
  channel: RealtimeChannel
): Promise<void> {
  await supabase.removeChannel(channel);
}

/**
 * Check if current user is the host of a session
 */
export async function isSessionHost(sessionId: string): Promise<boolean> {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return false;

  const { data } = await supabase
    .from("performance_sessions")
    .select("host_user_id")
    .eq("id", sessionId)
    .single();

  return data?.host_user_id === user.id;
}

/**
 * The session host's name as the band calls them (nickname → name → email).
 */
export async function getHostDisplayName(
  bandId: number,
  hostUserId: string
): Promise<string | null> {
  try {
    const names = await getBandMemberNames(bandId, [hostUserId]);
    return names[hostUserId] ?? null;
  } catch {
    return null;
  }
}

/**
 * Get active session for a band with host display name
 */
export async function getActiveSessionWithHost(
  bandId: number
): Promise<PerformanceSession | null> {
  const session = await getActiveSessionForBand(bandId);
  if (!session) return null;

  const hostName = await getHostDisplayName(bandId, session.host_user_id);
  return {
    ...session,
    host_display_name: hostName || undefined,
  };
}

/**
 * Force end a session (for band owners to close orphaned sessions)
 */
export async function forceEndSession(sessionId: string): Promise<void> {
  const { error } = await supabase
    .from("performance_sessions")
    .update({
      is_active: false,
      updated_at: new Date().toISOString(),
    })
    .eq("id", sessionId);

  if (error) throw error;
}

/**
 * Take over an existing session (become the new host)
 */
export async function takeOverSession(
  sessionId: string
): Promise<PerformanceSession> {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) throw new Error("User not authenticated");

  const { data, error } = await supabase
    .from("performance_sessions")
    .update({
      host_user_id: user.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", sessionId)
    .select()
    .single();

  if (error) throw error;
  return data;
}

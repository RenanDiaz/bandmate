import { supabase } from "../lib/supabaseClient";
import { PermissionError } from "./permissionError";

/**
 * `cancel_past_event` RPC (event-completion spec §4): cancels a show or a
 * rehearsal dated today (UTC) or earlier without a push notification and
 * returns the updated row. RLS decides who may (the RPC runs as the caller);
 * a refusal or an invisible row is 42501, thrown here as a PermissionError.
 * Callers go through `markShowCancelled` / `markRehearsalCancelled`, which
 * pick this path only for dates before the local today.
 */
export async function cancelPastEvent(kind: "show" | "rehearsal", id: string): Promise<unknown> {
  const { data, error } = await supabase.rpc("cancel_past_event", { p_kind: kind, p_id: id });
  if (error) {
    if (error.code === "42501") throw new PermissionError(`${kind}s.cancel`);
    throw error;
  }
  return data;
}

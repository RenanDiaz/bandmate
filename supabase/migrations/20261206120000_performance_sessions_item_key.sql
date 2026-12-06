-- Play next (docs/specs/perform-play-next.md §1 #9, §3.6).
--
-- Sync used to carry only `current_song_index`; viewers index into their own
-- copy of the setlist's items. When the host picks a song on stage (Play
-- next) the host's items change and the viewers' don't, so the index points
-- at another song. The host now also sends the current item's key (song id,
-- or a special item's id) and the setlist's `updated_at` after the change: a
-- viewer whose copy is older re-reads the setlist, then follows the key.
--
-- `items_updated_at` is text on purpose: it carries the setlist's
-- `updated_at` exactly as PostgREST returned it to the host, so viewers
-- compare it as a string with their own copy (a timestamptz would come back
-- through Realtime in another format and never compare equal).
--
-- Both nullable: older clients don't send them and keep following the index.
-- No RLS change: the existing row policies on performance_sessions ("Host
-- can update performance session", "Band members can view performance
-- sessions") cover every column. The table is already in the
-- supabase_realtime publication, so UPDATE payloads carry the new columns.

ALTER TABLE public.performance_sessions
  ADD COLUMN IF NOT EXISTS current_item_key text,
  ADD COLUMN IF NOT EXISTS items_updated_at text;

COMMENT ON COLUMN public.performance_sessions.current_item_key IS
  'Key of the item the host is on (song_id, or a special item''s id); Play next';
COMMENT ON COLUMN public.performance_sessions.items_updated_at IS
  'setlists.updated_at as the host has it (PostgREST text); a different value makes viewers re-read the setlist';

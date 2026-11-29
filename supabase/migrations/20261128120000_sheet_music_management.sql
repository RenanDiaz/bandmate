-- Sheet music management, PR 1.1 (docs/specs/sheet-music-management.md §2).
--
-- 1. The sheet-music bucket's INSERT policy accepted any member of the band,
--    guests included, while its UPDATE/DELETE policies and every policy on
--    song_sheet_music already required an editing role. Align INSERT with
--    them: owner, admin or member.
-- 2. The old upload flow inserted the row with file_url = '' before uploading
--    the file; a failed upload left a row nobody can open. The app now uploads
--    first; delete the broken rows that are left (their preferences go with
--    them through ON DELETE CASCADE).

DROP POLICY IF EXISTS "Users can upload sheet music for their bands" ON "storage"."objects";
DROP POLICY IF EXISTS "Users can upload sheet music for editable bands" ON "storage"."objects";

CREATE POLICY "Users can upload sheet music for editable bands" ON "storage"."objects"
  FOR INSERT TO "authenticated"
  WITH CHECK (
    "bucket_id" = 'sheet-music'
    AND ("storage"."foldername"("name"))[1] IN (
      SELECT "band_members"."band_id"::text
      FROM "public"."band_members"
      WHERE "band_members"."user_id" = "auth"."uid"()
        AND "band_members"."role" = ANY (ARRAY['owner'::text, 'admin'::text, 'member'::text])
    )
  );

DELETE FROM "public"."song_sheet_music" WHERE "file_url" = '';

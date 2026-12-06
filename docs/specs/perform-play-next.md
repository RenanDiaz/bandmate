# Spec: Play next — encores and free order in performance mode

> **Status:** Phases 1–3 implemented (PRs 1.1, 1.2, 2.1, 3.1) and validated in production (the migration is applied); Phase 4 not started · **Created:** 2026-12-06 · **Owner:** Renán Díaz
> **Origin:** two situations on stage, in performance mode:
> 1. "Llegamos al final y piden otra, y vamos a tocar otra canción que no está
>    en el setlist, pero sí en songs (o quizás en el songbook de otra de mis
>    bandas). Necesito una manera fácil y rápida de agregarla y que se
>    registre como adicional o encore."
> 2. "La persona con la que estoy tocando va midiendo el público, no tiene un
>    orden definido, y a medida que va tocando va decidiendo qué canción
>    sigue. Necesito poder elegir la canción que sigue al terminar, ya sea del
>    propio setlist, o agregarla del songbook de la banda o de otra de mis
>    bandas por si surge una complacencia."
>
> **Scope:** one action in performance mode, **Play next**, that puts a song
> right after the current one: a song of this setlist (moved), of the band's
> library (inserted) or of another of the user's bands (copied into this band,
> then inserted). A **free order** switch makes performance mode ask for the
> next song at the end of each one. Songs added on stage are saved in the
> setlist, marked as encore or added live. One small migration (sync).
> Four phases, five PRs (Phase 4 can be postponed).

## 1. Decisions

1. **One primitive for both situations: "Play next".** Situation 1 is Play
   next on the last item (an encore). Situation 2 is Play next on every song,
   with performance mode asking for it (free order, decision 4). One sheet,
   one write path, one sync rule. Building an "encore" button and a separate
   "free order" mode would duplicate the picker, the copy from other bands
   and the sync handling.

2. **The setlist is the record of what was played.** A pick is written into
   the setlist's `songs` JSONB:
   - a song already in the setlist and not played yet is **moved** right
     after the current item (one group move, `moveGroupTo`, so a medley moves
     as one block and a song never lands inside one);
   - a song of the band not in the setlist is **inserted** right after the
     current item (`insertSongs` at `currentIndex + 1`);
   - a song of another band is **copied** into this band first (decision 5),
     then inserted.

   So, in free order, the setlist converges on the order actually played:
   everything before the current item was played, everything after it is
   still the pool. The "played" signals (`computeSongSignals`: a completed
   show linked to a setlist containing the song) pick up encores and requests
   with no change, and reports, print and text export see plain songs.

   **Trade-off, accepted (§5 Q1):** a setlist reused for another show
   comes back with last night's order and extras. Phase 3 gives a cleanup
   ("Remove songs added live"), but the moves of free order are not undone:
   the planned order is not kept. The owner's band has one setlist per show,
   so this model fits; bands that reuse a setlist are the reason for Phase 3's
   cleanup, and a per-show performance log (§6) stays the follow-up if that
   turns out to be common.

3. **Added songs carry a marker; moved ones don't.** An inserted item gets
   `live: { kind: "encore" | "added", added_at }` (ISO timestamp) on its
   `SetlistSongItem`. `kind` is derived, never asked on stage: `encore` when
   the current item was the setlist's last item at the time of the pick (or
   itself an encore), `added` otherwise (a request mid-show). The detail,
   print and text export show it as a badge ("Encore", "Added live"). A song
   that was already in the setlist and only moved gets no marker: it was
   planned. No auto-inserted "Encore" section item (label matching across
   languages and templates that already have one is fragile; the badge says
   it).

4. **Free order is a device switch, not a setlist field.** The person who
   decides the next song is on one device (the leader, or the sync host).
   Stored with the saved position (`writePerformPosition`, per user and
   setlist, 12 h expiry, cleared by `wipeAll()`), so it survives a reload
   during the show and needs no migration. With it on:
   - **Next at the end of a song** (last PDF page in sheet view) opens the
     Play next sheet instead of advancing, with "Next in setlist" focused:
     Next / Enter / a page-turn pedal (arrow keys) again confirms it, so a
     pedal user is never stuck behind a dialog.
   - The "Up next" bar reads "You pick the next song" and opens the sheet.
   - The counter shows played / total (`5 / 14`) as today.

   §5 Q2 asks whether it should be a setlist property instead.

5. **Another band's song is copied, never referenced.** Songs are band
   scoped (`songs.band_id`, RLS) and setlist items reference this band's
   songs. The pick reuses what *Copy songs between bands* built: `findDuplicateSong`
   (`songMatch.ts`, title ≥ 0.85) first — if this band already has it, that
   song is used and nothing is copied —, else `songCopyInput` + `createSongs`
   (lyrics, chords, key, tempo; never timings or the backing-track flag).
   Sheet music is copied **in the background** after the insert
   (`copySheetMusicToSong`, server-side `storage.copy`), then the session
   re-reads the song's sheet music; the song is playable with lyrics and
   chords before its PDFs arrive. Only bands the user belongs to
   (`getSongsForBands` over `useBandContext().bands`).

6. **The pick shows at once; the write follows.** On stage the next song
   starts now, not after a 4 s (or, on an expired token, 25 s) round-trip.
   The view applies the pick to its local items immediately and the session
   persists it in the background. This is an explicit exception to the
   session rule "writes emit only after the server write succeeded" (today
   only the PDF preference is optimistic). On failure the pick **stays on
   this device** for the session and a quiet inline notice in the top bar
   offers Retry ("Not saved — Retry"); no toast over the lyrics.

7. **Writes are conditional, so two devices can't silently clobber each
   other.** `updateSetlist` writes the whole JSONB array (last write wins).
   Two members performing the same setlist without sync, both adding a
   request, would lose one. The new service call writes only if
   `updated_at` is still the one the device read (`.eq("updated_at", …)`;
   zero rows = conflict). On conflict it re-reads the setlist, re-applies the
   **operation** (move song X after item Y / insert song X after item Y, not
   the array) and retries once; a second conflict is a failed write
   (decision 6). It reads the user with `getSessionUser()`, not
   `supabase.auth.getUser()` (weak signal on stage, see "Offline-safe auth").

8. **Who can pick:** whoever can reorder in performance mode today
   (`capabilities.canReorder`: not a guest, online) and is not a sync viewer.
   Viewers follow the host (decision 9). The song target
   (`/songs/:id/perform`) has no setlist: no Play next there.

9. **Sync follows items, not only an index.** Today the host sends
   `current_song_index` and viewers index into *their* items. After a pick
   the host's items change and the viewers' don't, so the index points at the
   wrong song. Migration: `performance_sessions` gets `current_item_key text`
   and `items_updated_at text` (nullable; text so the viewer compares it
   with its row's `updated_at` exactly as PostgREST serialised it — Realtime
   formats `timestamptz` differently). After a pick is saved the
   host syncs index + key + the setlist's new `updated_at`. A viewer whose
   rows are older re-reads the setlist rows (new session method,
   `refreshSetlist()`), then positions by key (`indexAfterItemsChange`-style
   lookup), falling back to the index. Older clients ignore the new columns
   and keep following the index (a pick then shows the wrong song on an old
   viewer until it reloads: acceptable, the PWA update prompt covers it).

10. **No repeats in v1.** A setlist holds one item per song (`insertSongs`
    skips duplicates; item keys are `song_id`). Picking a song already played
    ("otra vez la de antes") **jumps back to it**: nothing is written, the
    record doesn't show the repeat. §5 Q3.

## 2. Acceptance criteria

**Phase 1 — Play next from this band**

- **AC1.** In performance mode of a setlist, a member (not a guest, online,
  not a sync viewer) sees a **Play next** button in the top bar and can open
  it with `N`. It opens a sheet over the current song; the song, the backing
  track and the show clock keep going.
- **AC2.** The sheet lists, under one search field (title or artist,
  accent-insensitive): **This setlist** (items after the current one, in
  order; already played ones collapsed under "Already played") and **Band
  library** (the band's songs not in the setlist). Each row shows title,
  artist, key, tempo and a PDF badge. A medley is **one row** (its name over
  the member titles, or the titles over "Medley · N songs", the members' PDFs
  summed), never one per member: picking it moves or jumps to the whole
  medley. Touch targets ≥ 44 px; works on a phone
  and an iPad in both orientations.
- **AC3.** Picking a setlist song moves it right after the current item
  (a medley moves as one block). Picking a library song inserts it right
  after the current item with `live.kind = "added"`. "Up next" shows it at
  once; Next goes to it.
- **AC4.** On the last item, **Next** (disabled today) and the "End of
  setlist" bar become **Encore**: they open the sheet. A song picked from
  there, or after an encore, is inserted with `live.kind = "encore"`.
- **AC5.** The pick is saved to the setlist without blocking: reloading the
  page (same device or another) shows the new order and songs. If the save
  fails, the pick stays for the session and the top bar shows "Not saved —
  Retry"; Retry saves it.
- **AC6.** Two devices adding a song to the same setlist at about the same
  time both end up in the saved setlist (conditional write + re-apply).
- **AC7.** Picking a song already played jumps to it; nothing is saved.
- **AC8.** Free order (switch in the setlist panel): Next at the end of a song
  opens the sheet with "Next in setlist" focused; Next or Enter again
  confirms it. The switch survives a reload (12 h) and is per setlist.
- **AC9.** With sync, the host's pick reaches the viewers: they show the same
  next song and follow the host onto it (old clients excepted, decision 9).
- **AC10.** Guests, offline devices and sync viewers see no Play next button,
  no Encore on Next, and no free order switch.

**Phase 2 — From my other bands**

- **AC11.** With two or more bands, the sheet has a third group, **Other
  bands**, grouped by band (name + colour, `bandColorMap`). A song this band
  already has (title match) is not listed there: it appears under Band
  library instead.
- **AC12.** Picking one copies it into this band (lyrics, chords, key, tempo)
  and inserts it like AC3 / AC4. Lyrics and chords show at once; its sheet
  music appears when the background copy finishes, without leaving the song.
- **AC13.** A failed copy leaves the setlist untouched and says so inline in
  the sheet, with Retry; a failed sheet music copy only logs (the song stays).

**Phase 3 — After the show**

- **AC14.** The setlist detail, offline detail, print and text export show
  the "Encore" / "Added live" badge on marked songs.
- **AC15.** The setlist detail offers **Remove songs added live** (editors,
  with `ConfirmModal`) when the setlist has marked songs; it removes them and
  only them. The editor can also clear one song's marker (⋮ → "Keep as
  planned").

**Phase 4 — Offline (postponable)**

- **AC16.** Offline (snapshot source), Play next works with **This setlist**
  only: the move is local, survives a reload (saved with the position) and is
  not written. Library and other bands show "Needs a connection".
- **AC17.** When the connection returns during the show, nothing is written
  automatically; the top bar offers "Save the new order" (decision 6's Retry).

## 3. Design

### 3.1 Data

`SetlistSongItem` gains an optional field; no column changes on `setlists`:

```ts
export interface SetlistLiveMark {
  kind: "encore" | "added";
  added_at: string; // ISO, client clock; display only
}
export interface SetlistSongItem extends SetlistItemBase {
  // …
  live?: SetlistLiveMark;
}
```

`normalizeSetlistItem` keeps `live` only when well formed (unknown `kind` →
dropped). Medley rules are untouched: a marked song can join a medley in the
editor like any other.

Migration `<timestamp>_performance_sessions_item_key.sql`:

```sql
ALTER TABLE public.performance_sessions
  ADD COLUMN IF NOT EXISTS current_item_key text,
  ADD COLUMN IF NOT EXISTS items_updated_at text;
```

No RLS change: the existing row policies on `performance_sessions` (baseline)
cover the new columns. A client before the migration gets `PGRST204` for the
unknown columns; `updateSongIndex` then writes the index alone for the rest of
the page's life, so shipping the client first breaks nothing. The table is already in the
`supabase_realtime` publication.

### 3.2 Pure helpers (`src/utils/playNext.ts`)

- `playNextOp(items, currentIndex, pick)` → `PlayNextOp`:
  `{ type: "move", songId, afterKeys } | { type: "insert", songId, afterKeys, live } | { type: "jump", index }`
  (null: nothing to do — the song is current, already next, or in the
  current medley). Decides move vs insert vs jump and the `live.kind`
  (decision 3). `afterKeys` are the keys of the current group and the items
  before it, nearest first, so the op can be re-applied to a re-read setlist.
- `applyPlayNextOp(items, op)` → items, idempotent (same array when the op
  is already applied). Anchors after the first of `afterKeys` that still
  exists; a move of a song deleted meanwhile becomes an unmarked insert, an
  insert of a song already in the setlist becomes a move.
- `playNextGroups(items, currentIndex, songsById, library, query)` → the
  sheet's groups (`remaining`, `played`, `library`), filtered by
  `foldSearch` (case and accents) and de-duplicated (AC2). A medley is one
  candidate at its first item (`medley: { id, label, songs }`, `song` = the
  first member that loaded); it matches by its label or any member.
- `otherBandGroups(songs, bands, query)` → the other bands' songs by band,
  same filter (Phase 2, AC11).

All unit-tested (medleys, last item, already played, item removed meanwhile).

### 3.3 Service

`setlistsService.updateSetlistItemsIfUnchanged(setlist, items)` (`setlist` = `id`, `band_id`, `updated_at`):
same permission check as `updateSetlist` but with `getSessionUser()`, the
update filtered by `id` **and** `updated_at`, returns the saved row or throws
`SetlistConflictError` on zero rows (after confirming the row still exists;
gone → `PGRST116` as today). 42501 → `PermissionError`.

### 3.4 Performance data layer

`PerformanceSession` gains:

As built (PR 1.1), the queue lives outside the sessions, in
`PlayNextController` (`src/hooks/playNextController.ts`, plain TS, one per
target, created by `useSetlistPerformanceData`):

- `pick(op, song?)` queues the op and bumps a version: `overlay(rows)`
  applies every pending op on top of the session's rows **at once**
  (decision 6), adding a library song (passed by the sheet, which already
  has it) to `songsById` and loading its sheet music in the background.
- The queue writes one op at a time with `updateSetlistItemsIfUnchanged`;
  an op already applied to the base setlist is skipped; on
  `SetlistConflictError` it re-reads (`getSetlist`), re-applies, retries
  once. A saved row goes to the session's `commitSetlist(saved)`.
- A failed write leaves the op (and the ones after it) pending: the
  overlay still shows them, `getStatus()` is `failed`, `retry()` writes
  them again.

`PerformanceSession` gains:

- `commitSetlist(saved)` — emits the saved setlist row. Snapshot source:
  then `patchSnapshotSetlist` and a background row refresh.
- `refreshSetlist(): Promise<void>` — re-reads the setlist row (and any new
  song with its sheet music) and emits if `updated_at` changed (sync
  viewers, decision 9). No-ops on the song target.

`useSetlistPerformanceData` exposes `playNext(op, song?)`, `playNextStatus`
(`idle | saving | failed`), `retryPlayNext()` and `refreshSetlist()`.

`usePerformItems` already keeps the current item by identity on replacement;
the view keeps `isReorderMode` false while the sheet is open, so the
replacement is taken.

The copy from another band (Phase 2) runs before the pick, as built in
PR 2.1: `useSetlistPerformanceData().copyFromOtherBand(sourceId, bandSongs)`
→ `copySongForPlayNext` (`src/hooks/playNextCopy.ts`): the source's full row
(`getSongsByIds`), `findDuplicateSong` against this band's songs (found →
that song, nothing copied), else `createSongs([songCopyInput(source,
bandId)])`. The view then picks the resulting song like a library song (a
song the band already had and that is in the setlist is moved, or jumped
to). Fire and forget: `copySheetMusicToSong(source, { songId, bandId })`,
then `PlayNextController.reloadSheetMusic(songId)`, which shows the PDFs
even if the session's rows already hold an (empty) list for the song, until
an upload replaces that list. `createSongs` reads the user with
`getSessionUser()` since PR 2.1 (weak signal on stage).

**Exception to decision 6, accepted:** the copy itself is awaited — the
setlist must reference this band's song id. The sheet stays open with
"Copying…" on the row (one or two round-trips); a failure stays on the row
with Retry and nothing is written (AC13). Closing the sheet meanwhile leaves
the setlist alone; a copy that finishes anyway stays in the band's library.

### 3.5 UI

`PlayNextSheet` (`src/components/performance/`): a full-screen layer on a
phone, a right-side panel ≥ 768 px; fixed, z-index like `PickerSheet` (1045),
safe-area insets, dark. Search field at the top (autofocus only with a
pointer: on a tablet the keyboard would cover the list), then the groups.
"Next in setlist" pinned first when opened from free order. Keyboard (window, capture phase,
so performance mode's shortcuts never see these keys): `↑`/`↓` move,
`Enter`, `→` or Page Down pick the highlighted row, `Escape`, `←` or Page Up
close; `←`/`→` stay in the search field while it has text. A page turner in
arrow or page mode therefore confirms "Next in setlist" with a second press.
The pinned song is not listed again under "This setlist" (nor the medley
it starts). Presentational body
(`PlayNextSheetBody`) separate for `renderToStaticMarkup` tests.

Performance view changes: Play next button (top bar, `bi-plus-circle`),
`N` shortcut, Next on the last item → Encore, "Up next" in free order,
free order switch in the setlist panel header, "Not saved — Retry" in the
top bar.

Badges (Phase 3, as built): `LiveMarkBadge` (`src/components/setlist/`,
"Encore" purple / "Added live" cyan pill, hint on hover) in the setlist
detail (both modes), the offline detail and the editor's song rows. The
printable setlist and `setlistText` (every layout, medley member titles
included) print a suffix instead: `(encore)` / `(added live)`. The
printable medley line keeps plain member titles.

Cleanup (Phase 3): **Remove songs added live (n)** in the detail's ⋯ menu
(editors, only when there are marked songs) → `ConfirmModal` listing them
→ `updateSetlist` with `withoutLiveAdditions(items)` (drops the marked
songs, renumbers, `normalizeMedleys`; the moves of free order stay).
The editor's row ⋮ has **Keep as planned** on a marked song
(`keepAsPlanned`, saved with the editor's Save). **Copy of…**
(`duplicateSetlist`) drops the marks: a copy is a new plan, and last
night's encores become planned songs in it.

### 3.6 Sync

`syncSongIndex(index)` → `syncPosition({ index, itemKey, itemsUpdatedAt })`
in `usePerformanceSync`; `updateSongIndex` writes the two new columns. The
viewer's `onSongIndexChange` receives the whole payload; the view calls
`perf.refreshSetlist()` when `itemsUpdatedAt` is newer than its rows, then
positions by `itemKey`.

## 4. Phases and PRs

### Phase 1 — Play next from this band

**Goal:** both situations work with the band's own songs: encores at the end,
free order during the show, saved in the setlist, followed by sync viewers.
**Closes:** AC1–AC10.
**Validate (manual):** on an iPad (installed app) and a phone: play to the
end, Encore, pick a library song, check it in the setlist detail; free order
on, pick three songs out of order with a pedal / arrow keys only; host on the
iPad and viewer on the phone, pick a song and see the viewer follow; two
devices without sync add a song each within seconds, reload, both are there;
airplane mode just before a pick, see "Not saved — Retry", reconnect, Retry.

- **PR 1.1 — Data and write path.** `live` on `SetlistSongItem` +
  normalization, `playNext.ts`, `updateSetlistItemsIfUnchanged`,
  `PlayNextController`, `commitSetlist` / `refreshSetlist` on the network
  and snapshot sessions,
  the hook API. Tests: helpers, conflict + re-apply, optimistic emit then
  saved emit, failed write keeps rows. No UI.
- **PR 1.2 — Sheet, Encore, free order, sync.** `PlayNextSheet`, view
  changes, the migration and the sync payload. Tests: body render tests, DOM
  test of pick → "Up next", capability gating (guest, offline, viewer).

### Phase 2 — From my other bands

**Goal:** a request the band never played but another of the user's bands
did can be picked on stage.
**Closes:** AC11–AC13.
**Validate (manual):** user in two bands; on stage in band A pick a song of
band B with PDFs: lyrics at once, PDFs a few seconds later; pick a song band
A already has under another spelling: no copy; the copied song is in A's
library afterwards.

- **PR 2.1 — Other bands group and copy on pick.** `usePlayNextOtherBands`
  (one `getSongsForBands` read of the other bands, leaves out what this band
  has with `createDuplicateFinder` — `findDuplicateSong` prepared once, same
  answers, ≈15× faster for a few hundred songs per side — and lists nothing
  until the band's library has loaded), `otherBandGroups` (by band, name +
  `bandColorMap` dot), `copySongForPlayNext`, `copyFromOtherBand` on the
  hook, `PlayNextController.reloadSheetMusic`, the sheet's group (collapsed
  behind "From my other bands (n)" until something is searched: a request
  is searched for, and hundreds of rows would bury the setlist) and the
  row's Copying / failed + Retry states. Known limit: a sync viewer that
  re-reads the setlist before the PDFs are copied sees them only after its
  next re-read or a reload.

### Phase 3 — After the show

**Goal:** what was added on stage is visible afterwards and easy to undo
before the setlist is reused.
**Closes:** AC14–AC15.
**Validate (manual):** after Phase 1's run, the detail, print and the three
text export layouts show the badges; Remove songs added live leaves the
planned songs.

- **PR 3.1 — Badges and cleanup.** `LiveMarkBadge`, the text export and
  print suffix, `liveAdditions` / `withoutLiveAdditions` / `keepAsPlanned`
  (`playNext.ts`), the detail's menu item + confirmation, the editor's
  Keep as planned, marks dropped by `duplicateSetlist`. No migration.

### Phase 4 — Offline (postponable)

**Goal:** free order from the setlist itself keeps working with no signal.
**Closes:** AC16–AC17.
**Validate (manual):** offline copy, airplane mode, free order with setlist
songs, reload mid-show, reconnect and save.

- **PR 4.1 — Local picks on the snapshot source.** The local order is stored
  with the saved position (`writePerformPosition` gains `localOrder?: string[]`
  of item keys, applied only when the snapshot's items still contain them).

## 5. Open questions

1. **Are setlists reused across shows?** *Answered (2026-12-06): the
   owner's band has one setlist per show; other bands may reuse one.* Shipped
   as specified; Phase 3's cleanup covers the reusing bands. Original
   question: if yes, decision 2 rewrites the
   plan every night; Phase 3's cleanup only removes additions. Alternatives:
   (a) duplicate the setlist automatically the first time Play next writes
   in a session whose setlist is linked to a past or other show; (b) a
   per-show performance log (§6). Recommendation: ship as specified if each
   show has its own setlist (what `NewSetlistForm`'s "Copy of…" encourages);
   otherwise do (b) before this spec.
2. **Free order per device or per setlist?** Per device is enough when one
   person leads. If the band wants "this setlist is always free order"
   (a pool for a bar residency), add `setlists.free_order boolean` later; it
   would only change the default of the switch.
3. **Repeats.** Should a repeated song be recorded (second item for the same
   song)? It needs item keys that are not `song_id`, which touches the
   editor, reorder, sync, saved position and offline files. Not worth it for
   v1 unless repeats are common.
4. **Encore detection.** "Encore" = picked from the last item or after an
   encore. If the band plays a planned Encore section and then another
   request, that request is `encore` — correct? Alternative: let the sheet
   show a tiny "Mark as encore" toggle, defaulted by the rule.

## 6. Not in scope (possible follow-ups)

- **Performance log per show** (`show_performances`: show, song, order,
  played_at): the true record of a night, independent of the setlist. Would
  make "played" signals exact and allow repeats. Bigger: table, RLS, a screen.
- Suggestions in the sheet ("not played in 6 months", same key / tempo as
  the current song) — the picker's signals exist (`songSignals.ts`).
- Creating a brand-new song from the sheet (title only) when it is in no
  band's library.
- Play next from the library view's single-song performance.

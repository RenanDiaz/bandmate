# Spec: Sheet music management

> **Status:** implemented (Phases 1–2, PRs 1.1–2.2), manual validation pending · **Created:** 2026-11-28 · **Owner:** Renán Díaz
> **Origin:** "Me gustaría poder gestionar más fácilmente los PDFs de las
> canciones … para las canciones de una banda".
> **Scope:** see which songs have sheet music (and which lack your
> instrument) from the library, edit and replace a PDF without losing its
> page timings or members' preferences, upload several PDFs at once, and
> import a whole folder of PDFs matched to the band's songs by title.
> Two phases, four PRs.

## 1. Where it stands today

- Sheet music is managed only inside `EditSongModal` → `SheetMusicUpload`,
  one song and one file at a time (PDF, ≤ 50 MB, optional instrument,
  drag to reorder, page timings, delete).
- A PDF can't be renamed, re-tagged with another instrument or replaced.
  Fixing a wrong file means delete + upload, which loses its `position`,
  `page_timings` and every member's `user_sheet_music_preferences` row
  (`ON DELETE CASCADE`).
- `/songs` shows nothing about sheet music: no count, no filter.
- **Upload order bug:** `handleUpload` inserts the row with
  `file_url: ""`, uploads, then updates the path. A failed upload leaves a
  row that can never open (and that offline downloads and perform mode
  then trip over).
- **Storage policy gap:** the `sheet-music` bucket's INSERT policy ("Users
  can upload sheet music for their bands") accepts any member, guests
  included; the table policies and the bucket's UPDATE/DELETE policies
  already require owner/admin/member.
- Files live at `{bandId}/{songId}/{sheetMusicId}.pdf`, uploaded with
  `upsert: true`. The offline store keys files by storage path
  (`file:{storagePath}`) and the update check compares `file_url` and
  `updated_at`, so **overwriting the same path would leave every offline
  copy with the old PDF and no "outdated" signal**.

## 2. Decisions

1. **Replace keeps the row, changes the path.** Replacing a PDF uploads
   the new file to a new path, `{bandId}/{songId}/{sheetMusicId}-{suffix}.pdf`
   (`suffix` = 8 random hex characters), updates `file_url` on the same row
   and then deletes the old object (best effort: a failure is logged, never
   shown; the orphan costs storage only). The row id stays, so `position`,
   `page_timings` and preferences survive. The new `file_url` makes the
   offline update check mark copies **outdated** ("Update offline copy",
   PR 3.2) and GC releases the old file. Never overwrite a path in place.
2. **Page timings on replace.** Timings are kept. If the new PDF has fewer
   pages than the highest timed page, entries past its last page are
   dropped and the modal says so inline ("Timings for pages 5–6 were
   removed: the new PDF has 4 pages"). The page count comes from pdf.js
   (`getDocument` on the picked `File`, the bundled worker); if it can't be
   read, timings are kept untouched.
3. **Upload file first, then the row.** Every upload (single, multiple,
   import) generates the id on the client (`crypto.randomUUID()`), uploads
   to `{bandId}/{songId}/{id}.pdf`, then inserts the row with that `id` and
   `file_url`. A failed insert deletes the uploaded object. No row ever has
   an empty `file_url`. One service function, `addSheetMusic(file, {
   bandId, songId, name, instrument })`, does it for every caller.
4. **Rows with `file_url = ''` are deleted** by the Phase 1 migration (they
   can't be opened by anyone). Count them in production before pushing and
   write the number in the PR.
5. **Storage INSERT requires an editing role.** The migration recreates the
   bucket's INSERT policy with `role IN ('owner','admin','member')`, like
   its UPDATE/DELETE siblings. Guests never see any action in this spec
   (the views already gate on `canEditContent`).
6. **Library summary in one query.** `getSheetMusicSummary(bandId)` reads
   `song_id, instrument` of every sheet music row of the band (`songs!inner
   (band_id)` filter, RLS unchanged) and returns `Map<songId, { count,
   instruments: Set<string> }>`. `SongsView` loads it next to the songs; if
   it fails the library renders without badges or the sheet-music filters,
   with no toast (like the picker's `signals: null`).
7. **"My instrument" is the device-local preferred instrument**
   (`getPreferredInstrument(bandId)`, already used by performance mode).
   Without one, the "Missing my instrument" filter isn't offered; the
   filter panel says how to set it ("Pick a PDF in performance mode to set
   your instrument") instead of adding a new setting.
8. **Instrument guessing is a suggestion.** `guessInstrument(fileName)`
   (`src/utils/sheetMusicNames.ts`, pure) maps words in English and Spanish
   to `INSTRUMENT_OPTIONS` values (e.g. guitar/guitarra/gtr → `guitar`,
   bass/bajo → `bass`, drums/batería/bateria/drum → `drums`,
   piano/keys/teclado/teclados → `piano`, vocals/voz/vocal/lead sheet →
   `vocals`, brass/metales/trumpet/trompeta/sax → `brass`,
   strings/cuerdas/violin → `strings`, score/full/partitura general →
   `full`); no match → empty. The user always sees and can change it before
   saving.
9. **Import matches by title, the user confirms.** `matchSheetMusicFiles
   (fileNames, songs)` (`src/utils/sheetMusicMatch.ts`, pure) normalizes
   both sides (NFD without accents, lower case, punctuation and `_ - .` to
   spaces, instrument words and the song's artist removed from the file
   name) and returns per file `matched` (one song clearly best), `ambiguous`
   (two candidates within a small margin; the best is preselected but
   flagged) or `unmatched`. Exact title > title contained in the name >
   token similarity (Dice on word bigrams) over a threshold. Nothing is
   uploaded until the user confirms the review table.
10. **Uploads run one at a time** (import and multi-select), each with its
    own status, so a weak connection fails one file, not the batch. Failed
    files stay listed with Retry. Already uploaded files are never rolled
    back.

## 3. Acceptance criteria

### Phase 1

- **AC1** In `/songs`, a song with sheet music shows a PDF badge with the
  count; one without shows nothing.
- **AC2** The filter panel has a "Sheet music" field (any / has / none)
  that combines with the existing filters, search and sort.
- **AC3** With a preferred instrument on this device, "Missing my
  instrument" lists the songs with no PDF tagged with it (songs with no PDF
  at all included). Without one, the option explains how to set it.
- **AC4** If the summary fails to load, the library still renders, without
  badges or sheet-music filters, and no toast.
- **AC5** In the song's sheet music list, an editor can rename a PDF and
  change its instrument; the change shows in performance mode.
- **AC6** An editor can replace a PDF's file. Its position, timings (except
  pages past the new end, with the inline notice) and every member's
  preference for it are kept.
- **AC7** After a replace, a device with an offline copy of a setlist that
  contains the song shows it as outdated after the next update check, and
  "Update offline copy" downloads only the new PDF.
- **AC8** A failed upload leaves no row and no object behind.
- **AC9** A guest can't upload to the `sheet-music` bucket (checked with the
  anon key and a guest's JWT).
- **AC10** All new strings in `en.json` and `es.json`.

### Phase 2

- **AC11** In the song's sheet music section an editor can pick or drop
  several PDFs at once; each gets a name from its file name and a guessed
  instrument, both editable, before "Upload N".
- **AC12** `/songs` has "Import sheet music" (editors, online): picking or
  dropping many PDFs (or a folder where the browser supports it) opens a
  review table with file → song, instrument and name per row, matched /
  ambiguous / unmatched marked, and each row skippable.
- **AC13** Unmatched rows are skipped unless the user picks a song; a file
  whose song already has a PDF with the same name (accents and case
  ignored) is marked "Already uploaded" and skipped by default. Sizes aren't
  compared: `song_sheet_music` stores none, and listing every song's
  storage folder would cost one request per song.
- **AC14** Confirming uploads the rows one at a time with progress; failures
  are listed with Retry, successes stay; the library badges update at the
  end.
- **AC15** Closing or reloading the tab during an import asks first
  (`beforeunload`), and the modal can't be dismissed while uploading
  (static backdrop, no Escape). The app uses `BrowserRouter`, not a data
  router, so in-app navigation can't be blocked with `useBlocker`; the
  modal's backdrop covers the header while it is open.
- **AC16** All new strings in `en.json` and `es.json`.

## 4. Design

### Phase 1

- **Migration** `supabase/migrations/<ts>_sheet_music_management.sql`:
  recreate the `sheet-music` INSERT policy with the editing roles (drop +
  create, idempotent); delete `song_sheet_music` rows with `file_url = ''`.
- **Services:**
  - `sheetMusicStorageService`: `uploadSheetMusicFile(file, bandId, path)`
    (no upsert; replaces `uploadSheetMusic`), `sheetMusicPath(bandId,
    songId, id, version?)`, `newFileVersion()`,
    `removeSheetMusicFileQuietly(path)`.
  - `songSheetMusicService`: `addSheetMusic(file, …)` (decision 3, used by
    the single upload too; replaces `createSheetMusic`),
    `updateSheetMusicDetails(id, { name, instrument })`,
    `replaceSheetMusicFile(row, file, bandId, pageCount)` (decisions 1 and
    2; returns `{ sheetMusic, droppedTimingPages }`), and in PR 1.2
    `getSheetMusicSummary(bandId)`. Refused writes throw `PermissionError`
    (a filtered row, PGRST116, counts as refused). `trimPageTimings` is in
    `src/utils/pageTimings.ts`, `countPdfPages` in `src/lib/pdfPageCount.ts`.
- **Utils:** `songFilters.ts` gets a separate `SheetMusicFilter` (`{
  sheetMusic: FilterState, missingInstrument }`, so the existing
  `FilterOptions` stays as it is) and `filterBySheetMusic(songs, filter, {
  summary, instrument })`, which `processSongs` takes as an optional last
  argument: nothing is filtered without a summary, `missingInstrument` is
  ignored without an instrument. `summarizeSheetMusic(rows)` groups the
  summary rows. Pure, unit-tested.
- **UI:**
  - `SongList` row: PDF badge (`bi-file-earmark-music` + count), hidden
    when 0 or no summary.
  - `SongSearchFilter`: the new field and, below it, "Missing my
    instrument (Bass)" or the hint.
  - `SheetMusicUpload` row: an Edit (pencil) button next to Sync timings
    opens the existing upload modal in edit mode: name, instrument and
    "Replace file (optional)". Picking a file reads its page count and says
    before saving what is kept, or which pages' timings will be removed;
    after saving, a line under the list repeats what was removed.
  - `SongsView` reloads the summary when `EditSongModal` reports a change
    (`onUpdate`).

### Phase 2

- **Multi-select in the song:** the add modal accepts `multiple` and
  several dropped files; one row per file (`UploadQueueRows`,
  `src/components/sheet-music/`: name, instrument, status, remove). The
  single-file flow is the one-row case. Suggestions come from
  `src/utils/sheetMusicNames.ts`: `guessInstrument(fileName)` and
  `suggestSheetMusicName(fileName, songTitle)` (drops the song's title and
  the separator after it, so "De_musica_ligera - bajo.pdf" → "Bajo"). Rows
  upload one at a time with `addSheetMusic`; the button reads "Upload N
  PDFs", then "Retry N" for the failed ones, and the modal closes when
  every row is saved. Non-PDF and > 50 MB files are skipped with a line
  naming them. The modal can't be closed mid-upload.
- **Import:** `ImportSheetMusicModal` (`src/components/sheet-music/`), from
  a button next to "Import songs" in `/songs`. Steps: pick (input
  `multiple`, drop zone, folder input with `webkitdirectory` when
  supported; non-PDF and > 50 MB files are listed as rejected, hidden
  files like `.DS_Store` ignored) → review rows (song select over the
  band's songs, sorted by title, with the browser's type-ahead; name;
  instrument; include checkbox; status chip; "Show only the N to check") →
  progress → summary (uploaded / failed / skipped, "Retry the N failed").
  Up to 200 files per import. Matching is `src/utils/sheetMusicMatch.ts`,
  the rows `src/utils/sheetMusicImport.ts` (`buildImportRows`, `withSong`,
  `withName`, `needsAttention`, `rowsToUpload`), both pure. Suggested
  names also skip the song's artist before the title
  (`suggestSheetMusicName(file, title, artist)`). The duplicate check uses
  the PDF names `getSheetMusicSummary` now returns. The presentational
  parts (`ImportSheetMusicBodies`) stay portal- and service-free for
  static render tests.
- **Leave guard:** see AC15.

## 5. Phases and PRs

### Phase 1 — See and fix what the band has

**Goal:** from the library you see which songs lack sheet music (or your
instrument), and a wrong PDF is fixed in place.
**Closes:** AC1–AC10.
**Validate (manual):** AC1–AC3 in `/songs` with a band that has songs with
and without PDFs, after setting a preferred instrument in performance mode;
AC5–AC6 renaming and replacing a PDF that has timings and a preference from
a second account; AC7 with an offline copy on the iPad; AC9 with a guest
account after `supabase db push --remote`.

- **PR 1.1 — Data and editing:** migration, upload-order fix
  (`addSheetMusic`), rename, replace (new path, timings, old object
  deleted), the ⋮ menu and modals, tests (services with a mocked
  `supabase`, the timings trimming, the path rule).
- **PR 1.2 — Library:** `getSheetMusicSummary`, badge, filters, the
  instrument hint, `songFilters` tests.

### Phase 2 — Upload many at once

**Goal:** loading a band's sheet music is one action, not one per file.
**Closes:** AC11–AC16.
**Validate (manual):** drop 5 PDFs on one song with mixed instrument names;
import a folder of 20+ PDFs named like real files ("De musica ligera -
bajo.pdf", "SODA_Persiana_Americana_GTR.pdf"), fix one ambiguous row, skip
one unmatched, kill the connection mid-import and Retry.

- **PR 2.1 — Several files in a song:** multi-select / multi-drop,
  `guessInstrument` + file-name cleanup, tests.
- **PR 2.2 — Band import:** `matchSheetMusicFiles`, `ImportSheetMusicModal`,
  duplicate detection, leave guard, tests (matcher table-driven with
  Spanish titles and accents, render tests of the review table).

## 6. Not in scope

- A band-wide "Sheet music" matrix (songs × instruments) and per-show "3
  songs have no bass part" notices: a possible Phase 3 once Phases 1–2 are
  in use.
- Storage usage per band and cleanup of orphaned objects.
- Downloading a setlist's PDFs as a ZIP for a guest musician.
- Splitting one PDF (a scanned songbook) into several songs.
- The sheet-music filter in the setlist editor's picker (`PickerFilters`).
- Custom instruments beyond `INSTRUMENT_OPTIONS`.

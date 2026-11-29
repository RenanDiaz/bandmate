# Spec: Copy songs between your bands

> **Status:** Phases 1–2 implemented (PRs 1.1, 2.1), Phase 3 implemented (PRs 3.1, 3.2), Phase 4 implemented (PRs 4.1, 4.2); manual validation pending · **Created:** 2026-11-29 · **Owner:** Renán Díaz
> **Origin:** "¿tiene sentido agregar la propia base de datos como un source
> de metadata para las canciones?" Answer: only within the bands the user
> belongs to (see §2.1).
> **Scope:** while adding a song, offer the same song from another of the
> user's bands and fill the form from it (lyrics, chords, key, tempo…);
> warn when the song already exists in this band; copy many songs from
> another band at once from the library; fill a song the band already has
> (in setlists, with sheet music) from another band without replacing it;
> copy its sheet music PDFs too. No migration, no Edge Function. Four
> phases, six PRs.

## 1. Where it stands today

- `NewSongForm` (in `/songs`, shown when `canEdit`) fills its fields from
  outside sources only: **Fetch metadata** → `metadataService`
  (Spotify via `spotify-metadata`, MusicBrainz/AcousticBrainz, Lyrics.ovh).
  None of them give chords, and lyrics often miss.
- Musicians who play in several bands retype or copy-paste the same song's
  lyrics, chords, key and tempo into each band by hand.
- Nothing warns when a song with the same title already exists in the band;
  duplicates are found later in the library.
- RLS already lets a user read every song of every band they are in
  (`Band members can view band songs`, any role, guest included; the legacy
  `Users can view their band songs` adds the bands they own).
  `BandContext.bands` lists those bands.

## 2. Decisions

1. **Only the user's own bands are a source.** Never songs of bands the
   user isn't in. Lyrics and chords a band transcribed are its work, key,
   tempo and duration describe *its* version (key is often transposed for
   its singer: `original_key`), and sharing user-entered lyrics across
   tenants would make Bandmate a lyrics database. Within the user's bands
   RLS already allows the read, so there is no `SECURITY DEFINER` function
   and no new policy.
2. **Any role in the source band, edit rights in the target.** A guest can
   already read a band's songs and copy them by hand, so a guest of band A
   who is a member of band B may copy A's songs into B. The target needs
   `canEditContent` (the form and the Phase 2 action are only shown then,
   and the `songs` INSERT policy re-checks it).
3. **A copy, not a link.** The new row has no reference to the one it came
   from and never follows its changes: each band rehearses its own
   version. No migration.
4. **What is copied.** title, artist, album, album_art, release_date,
   spotify_url, lyrics, chords, key, original_key, tempo, duration,
   time_signature, popularity, energy, danceability, tags, language,
   country.
   **Not copied:** `timing_data` (line timings are tied to the source
   band's recording and backing track), sheet music PDFs and their
   preferences (Storage paths are per band: a follow-up, §6),
   `has_backing_tracks` (the flag describes the source band's setup; local
   backing tracks are mapped per song id on each device anyway), setlist
   notes, created_at / user_id (the copier becomes the author).
5. **Copying `original_key`.** When the source was transposed
   (`original_key` set and different from `key`), the copy keeps both, so
   **Reset transposition** in the target goes back to the same original
   key. `CreateSongInput` gains `original_key`; the form does not show it
   and drops it if the user changes the key field by hand after the copy
   (the chords no longer match a transposition the copy didn't make).
6. **Fill, then the user saves.** "Use" in the form fills the fields; the
   user can edit them and nothing is created until **Add song**. Values
   from the source replace the form's, except fields the source leaves
   empty (same rule as Fetch metadata, the other way round). The copy can
   be followed by Fetch metadata to complete what the source lacks.
7. **Matching by title, strict, in memory.** One read of the other bands'
   songs (light columns) when the form opens; matching runs on each
   keystroke without the network. A candidate needs a title similarity of
   at least `SONG_MATCH_THRESHOLD` (0.85) on `normalizeForMatch` (accents,
   case, punctuation ignored) and at least 3 typed characters; ranked by
   title score, then by artist agreement when both have one; at most 3
   shown. A different artist doesn't hide a candidate (covers are common)
   but ranks it lower and shows its artist. The same function, run against
   the current band's songs, gives the duplicate warning (§2.8).
8. **Duplicate warning, never a block.** If the typed title (and artist,
   when typed) matches a song already in this band, the form shows
   "Already in this band: *Title* — *Artist*". Saving is still allowed
   (two versions of a song are legitimate).
9. **Failures are quiet.** If the other bands' songs can't be read, the
   suggestions don't appear (no toast), like the library's sheet-music
   summary. The form works as today. Users with one band never trigger the
   read.
10. **Phase 2 copies in one insert.** The bulk copy inserts every selected
    song in one `insert([...])` (one round-trip, all or nothing). A song
    already in the target (same matcher) is shown as "Already here",
    unchecked by default, and can still be checked.
11. **Phase 3 fills the song you already have, in place.** Origin: a song
    already in band B (in a setlist, with sheet music) lacks the chords
    band A has; deleting it and copying A's loses its setlist entries,
    sheet music, line timings and members' preferences. So the edit modal
    (`EditSongModal`, from the library, the setlist detail and the setlist
    editor) shows the same "In your other bands" panel, matched on the
    song's title and artist when it opens, with no button to press. It is
    not merged into **Fetch metadata**: that button overwrites fields with
    Spotify / MusicBrainz answers, and with up to three band versions the
    user has to pick one. Two actions per suggestion:
    - **Fill empty fields** copies only what the song lacks (§2.4 fields,
      a field counts as empty when blank); nothing it has changes.
    - **Replace all** copies every §2.4 field the source has, like the
      new-song form (§2.6).
    Nothing is saved until **Save**; **Cancel** drops it. The row stays the
    same song: id, setlist entries, sheet music, `timing_data`,
    `has_backing_tracks` and preferences are untouched. Album, album art,
    Spotify URL and time signature, which the modal doesn't show, are
    carried and saved with the rest.
12. **Phase 3 `original_key`.** When a copy changes the key field, saving
    with that key writes the source's `original_key` if it was transposed,
    or clears it otherwise, so **Reset transposition** follows the copied
    chords. If the key is changed by hand afterwards, or the copy didn't
    touch the key, `original_key` is left as it was.
13. **A suggestion says what it brings, or isn't shown** (PR 3.2, both
    forms). Origin: "First Date" was in two bands with only its title and
    artist; the panel offered it and Fill empty fields did nothing, with no
    reason given. Each suggestion now lists what copying it would **add**
    (fields the form has blank) and **change** (fields with a different
    value), most useful first (lyrics, chords, key, tempo, duration…), four
    names at most plus a count; title and artist don't count (the match is
    on them). A suggestion with nothing to add or change, or whose full row
    hasn't loaded, isn't shown; with none left the panel isn't either. In
    the edit modal Fill empty fields is disabled when nothing would be
    added. The new-song form keeps the suggestion it just used (Copied).
14. **Phase 4 copies the sheet music too, as copies.** Each PDF lives in its
    band's folder (`{bandId}/{songId}/{id}.pdf`) and the bucket's policies
    let only that band's members read it, so band B can't point at A's
    file (B's members outside A couldn't open it, and A deleting or
    replacing it would break B). A copy is made **in Storage**
    (`storage.copy`, server-side: nothing goes through the device), which
    needs SELECT on the source object (any member of A) and INSERT on the
    destination (an editing role in B): the existing policies, no
    migration. Per PDF: copy the object to `{B}/{targetSongId}/{newId}.pdf`,
    then insert its `song_sheet_music` row (name, instrument, position
    after the target's own); a failed insert removes the copied object,
    and PDFs are copied one at a time. A source PDF whose name (accents,
    case, punctuation ignored) and instrument match one the target song
    already has is skipped. **Not copied:** `page_timings` (page turns
    follow the source band's backing track, like line timings) and members'
    preferred PDF. Each copy takes its own Storage space; that is what lets
    each band delete or replace its PDFs alone. An offline copy of a B
    setlist with that song goes outdated and offers the new PDFs, as after
    an upload.
15. **Phase 4 in the edit modal (PR 4.1).** A suggestion also says how many
    PDFs it would bring ("Adds 2 PDFs", counting skipped duplicates out)
    and has **Copy sheet music (2)**. Unlike the fields, PDFs are written
    at once, like an upload in that modal (not on Save), so it asks first
    (`ConfirmModal`). The modal's sheet music list reloads after it, and
    the result is toasted: copied, skipped as duplicates, failed. A
    suggestion that brings only PDFs is shown.
16. **Phase 4 in the add forms (PR 4.2).** **Use** in the new-song form and
    the bulk copy dialog get "Also copy its sheet music (N PDFs)", run
    after the song is created. The option is **on by default** (it is what
    a copy is for) and shows only when there are PDFs: in the form after
    **Use** (the suggestion already says "Adds …, N PDFs"; the hint then
    stops saying sheet music isn't copied), in the dialog's footer with
    the selected songs' total (each row shows its count, from one
    `getSheetMusicSummary` read of the source band; a failed read only
    hides the option). The song is created first and stays whatever
    happens to its PDFs: a failure is a warning that says how many weren't
    copied and to finish from Edit Song (PR 4.1). The dialog copies one
    song's PDFs at a time ("Copying sheet music 2/5…") and toasts once
    ("3 songs copied with 5 PDFs"). Each new song is paired with its source
    by insert order, checked against the title (`pairCopies`).

## 3. Acceptance criteria

### Phase 1

- **AC1** In a band with edit rights, typing a title in **Add new song**
  that matches a song of another of my bands shows, under the title, up to
  3 suggestions: band name, title, artist, key, BPM and what it carries
  (lyrics, chords).
- **AC2** Tapping **Use** fills the form with the fields in §2.4; empty
  source fields keep what I typed. Nothing is saved until **Add song**.
- **AC3** The saved song has the copied lyrics, chords, key and tempo; if
  the source was transposed, **Reset transposition** in the new band goes
  back to the source's original key.
- **AC4** The copy has no backing-track flag, no line timings and no sheet
  music, and editing either song afterwards doesn't change the other.
- **AC5** A title that matches a song already in this band shows "Already
  in this band"; I can still save.
- **AC6** With only one band, or when the read fails, the form behaves as
  today (no suggestions, no toast, no console error beyond the failed
  request).
- **AC7** As a guest in band A and a member of band B, A's songs appear as
  suggestions in B. Songs of a band I'm not in never appear.

### Phase 2

- **AC8** In `/songs`, with edit rights and at least one other band, the
  library's actions include **Copy songs from another band**.
- **AC9** The dialog lets me pick one of my other bands, search its songs
  and check several; songs already in this band are marked "Already here"
  and start unchecked.
- **AC10** **Copy N songs** adds them to this band with the fields in
  §2.4, closes the dialog, refreshes the library and toasts "N songs
  copied". A failure toasts an error and copies nothing.
- **AC11** Guests of the current band don't see the action.

### Phase 3

- **AC12** Opening **Edit song** on a song that exists in another of my
  bands shows "In your other bands" with that song (band, key, BPM, lyrics,
  chords), from the library, the setlist detail and the setlist editor.
- **AC13** **Fill empty fields** fills only the fields the song lacks;
  every field it had keeps its value.
- **AC14** **Replace all** fills every field the source has.
- **AC15** After **Save**, the song keeps its place in its setlists, its
  sheet music, line timings and backing-track flag; **Cancel** changes
  nothing.
- **AC16** Replacing the key and chords from a transposed source and
  saving: **Reset transposition** goes back to the source's original key.
- **AC17** A version of the song in another band that has nothing the form
  lacks or differs from (only title and artist) isn't suggested; every
  suggestion shown says what it adds and what it changes.

### Phase 4

- **AC18** In Edit song, a suggestion whose song has PDFs this song lacks
  says "Adds N PDFs" and offers **Copy sheet music (N)**, which asks
  first.
- **AC19** Confirming copies them: they appear in the modal's sheet music
  list with their names and instruments, after the song's own, open in
  performance mode for B's members (including one not in A), and the
  toast says how many were copied.
- **AC20** A PDF with the same name and instrument as one the song already
  has is not copied again; after a copy the suggestion no longer offers
  the PDFs it copied.
- **AC21** Deleting or replacing a copied PDF in B leaves A's untouched,
  and the other way round.
- **AC22** The copies have no page timings; B's setlist saved offline shows
  "Update offline copy" with the new PDFs.
- **AC23** (PR 4.2) **Use** in the new-song form and the bulk copy dialog
  can copy the PDFs too, after creating the song.

## 4. Design

### Phase 1

| Piece | Where |
|-------|-------|
| Read of the other bands' songs, light columns (`id, band_id, title, artist, key, tempo`) | `getSongsForBands(bandIds)` in `songsService.ts` (one `.in("band_id")`, `[]` without a round-trip for no ids) → `src/services/__tests__/songsForBands.test.ts` |
| Full rows of the shown candidates (to show lyrics / chords and to copy) | existing `getSongsByIds(ids)`, called when the candidate set changes |
| Matcher (pure) | `src/utils/songMatch.ts`: `findSongMatches(title, artist, songs, { limit })`, `findDuplicateSong`, `SONG_MATCH_THRESHOLD`, reusing `normalizeForMatch` and `diceSimilarity` → `src/utils/__tests__/songMatch.test.ts` |
| Fields to copy (pure) | `fillFormFromSong(form, song)`, `copiedKeyOf`, `originalKeyToSave` in `src/utils/songCopy.ts` (§2.4–§2.6) → `src/utils/__tests__/songCopy.test.ts` |
| `original_key` on create | `CreateSongInput.original_key` in `songsService.ts` |
| Suggestions + duplicate warning (presentational) | `src/components/songs/SongCopySuggestions.tsx` → static render test |
| Wiring | `NewSongForm.tsx` (loads on expand when `bands.length > 1`; receives the current band's songs from `SongsView` for the duplicate check, no second read) → `src/components/__tests__/NewSongFormCopy.test.tsx` |
| Texts | `songs.copy.*` in `en.json` / `es.json` |

### Phase 2

| Piece | Where |
|-------|-------|
| Bulk insert | `createSongs(inputs)` in `songsService.ts` (one insert; an RLS refusal, 42501, → `PermissionError`) → `src/services/__tests__/songsForBands.test.ts` |
| Insert of one copy (pure) | `songCopyInput(song, bandId)` in `src/utils/songCopy.ts` (same fields as the form copy) → `songCopy.test.ts` |
| Dialog | `src/components/songs/CopySongsFromBandModal.tsx`: band select (other bands from `BandContext.bands`, by name), light rows via `getSongsForBands`, search on title + artist (`normalizeForMatch`), sorted by normalized title, checkboxes + Select all (skips songs already here), "Already here" from `findDuplicateSong`; full rows via `getSongsByIds` only on Copy |
| Entry point | `SongsView.tsx`, next to **Import sheet music** |
| Tests | `src/components/songs/__tests__/CopySongsFromBandModal.test.tsx` (jsdom, services mocked) |

### Phase 3

| Piece | Where |
|-------|-------|
| Fill / replace (pure) | `fillFormFromSong(form, song, { onlyEmpty })` in `src/utils/songCopy.ts` (one field table for both forms; language and country through `toSelectValue`) → `songCopy.test.ts` |
| `original_key` on edit (pure) | `editedKeyOf(song)` / `originalKeyOnEdit(copied, formKey)` in `songCopy.ts`: the key pair a copy brought (`null` original = clear), and what to save (`undefined` leaves it) |
| Panel actions | `SongCopySuggestions` gets `mode: "add" \| "edit"`: Use in the new-song form, **Fill empty fields** + **Replace all** in the edit modal; no duplicate warning in `edit` |
| Reads + wiring | `useOtherBandsSongMatches` (`src/hooks/`, the new-song form's reads moved into it): other bands' light rows once per opening (`getSongsForBands`), matches on the title and artist, full rows via `getSongsByIds`. `EditSongModal.tsx` carries album, album art, Spotify URL and time signature; `UpdateSongInput.original_key` (`string \| null`) |
| Tests | `src/components/__tests__/EditSongModalCopy.test.tsx` (jsdom, services mocked) |
| What a copy brings (PR 3.2, pure) | `copyGain(form, song)` in `songCopy.ts` → `{ adds, changes }` (form field names, title/artist excluded); the hook puts it on each suggestion (`gain`, null until loaded) and `SongCopySuggestions` hides the empty ones and lists the fields (`songs.copy.fields.*`) |

### Phase 4

| Piece | Where |
|-------|-------|
| Which PDFs to copy (pure) | `sheetMusicToCopy(source, target)` in `src/utils/sheetMusicCopy.ts`: the source rows minus name + instrument duplicates → `sheetMusicCopy.test.ts` |
| Storage copy | `copySheetMusicFile(from, to)` in `sheetMusicStorageService.ts` (`storage.copy`) |
| Copy service | `copySheetMusicToSong(sourceSongId, target: { songId, bandId })` in `songSheetMusicService.ts`: role check on B, then per PDF copy → insert (position after the target's), insert failure removes the object; returns `{ copied, skipped, failed }` → service test |
| Counts in the panel (PR 4.1) | `useOtherBandsSongMatches({ …, sheetMusicFor })`: the matches' and the target song's PDFs in one `getSheetMusicForSongs` read; `pdfs` on each suggestion; `SongCopySuggestions` edit mode: "Adds N PDFs" + **Copy sheet music (N)** |
| Wiring (PR 4.1) | `EditSongModal.tsx`: `ConfirmModal`, the service, toast, remount `SheetMusicUpload` and reload the counts |
| Add forms (PR 4.2) | `useOtherBandsSongMatches({ countSheetMusic })` counts the matches' PDFs for a song not created yet; `SongCopySuggestions` add mode: `sheetMusicOption` checkbox after Use; `NewSongForm` calls `copySheetMusicToSong` after `createSong`. `CopySongsFromBandModal`: `getSheetMusicSummary(source)` for the counts, footer checkbox, `pairCopies(sources, created)` (`songCopy.ts`, → `songCopy.test.ts`) then one `copySheetMusicToSong` per song with PDFs → `NewSongFormCopy.test.tsx`, `CopySongsFromBandModal.test.tsx` |

## 5. Phases and PRs

### Phase 1 — Suggest while adding

**Goal:** adding a song you already have in another band takes one tap
instead of retyping it, and the form warns about duplicates.
**Closes:** AC1–AC7.
**Validate (manual):** with an account in two bands (one of them as
guest), add in band B a song that exists in A (with transposed chords) →
AC1–AC4; type a title already in B → AC5; with a one-band account and with
the request blocked in DevTools → AC6; AC7 with the guest band as source.

- **PR 1.1** — everything in §4 Phase 1, with unit tests for the matcher
  and the field selection.

### Phase 2 — Copy many at once

**Goal:** a new band (or a side project) starts with the repertoire of
another band in one step.
**Closes:** AC8–AC11.
**Validate (manual):** from B, copy 5 songs from A, two of which already
exist in B → AC8–AC10; as guest of B → AC11.

- **PR 2.1** — everything in §4 Phase 2.

### Phase 3 — Fill a song you already have

**Goal:** a song the band already has (in setlists, with sheet music) takes
lyrics, chords, key or tempo from another band without being deleted and
copied again.
**Closes:** AC12–AC17.
**Validate (manual):** in band B, open Edit song on a song that A has with
chords and B lacks them → AC12; Fill empty fields, check that B's own
values stayed, Save → AC13, AC15 (still in its setlist, PDFs and timings
intact); on another song Replace all from a transposed source, Save, Reset
transposition → AC14, AC16; open, fill, Cancel → AC15.

- **PR 3.1** — everything in §4 Phase 3 but `copyGain`.
- **PR 3.2** — §2.13: what each suggestion adds or changes, and no
  suggestion that brings nothing (AC17). Validate: Edit song on "First
  Date" (only title and artist in your other bands) shows no panel.

### Phase 4 — Copy the sheet music too

**Goal:** a song taken from another band (filled in place or added) comes
with its PDFs, as B's own copies.
**Closes:** AC18–AC23.
**Validate (manual):** in B, Edit song on a song A has with PDFs →
AC18; Copy sheet music, check the list and open a PDF in performance mode
as a B member who isn't in A → AC19; open the modal again → AC20; delete
the copy in B, A still has it → AC21; with that setlist saved offline in B
→ AC22; the PR 4.2 checks below → AC23.

- **PR 4.1** — the edit modal: everything in §4 Phase 4 but the add forms.
- **PR 4.2** — the new-song form and the bulk copy dialog (AC23).
  Validate: in B add a song A has with PDFs, Use, keep "Also copy its
  sheet music" checked, Save → the new song has them; Copy from another
  band with two songs with PDFs → the toast counts them and each new
  song has its own.

## 6. Not in scope (possible follow-ups)

- **Copy line timings** when the lyrics are copied unchanged.
- **A shared cache of external metadata** (Spotify / MusicBrainz results
  by `spotify_url`) to save lookups. It stores outside answers, not band
  content, so §2.1 doesn't forbid it, but it is a different feature.
- **Songs of bands you're not in:** ruled out by §2.1.

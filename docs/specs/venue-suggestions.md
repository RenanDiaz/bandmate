# Spec: Venue and rehearsal-place suggestions

> **Status:** Phase 1 implemented (PR 1.1), manual validation pending · **Created:** 2026-11-30 · **Owner:** Renán Díaz
> **Origin:** request "¿será muy complicado poder reutilizar los venues en la
> creación de Shows? ¿O los lugares de ensayo en los Rehearsals?".
> **Scope:** suggest the places a band already used while typing the venue of
> a show or the location of a rehearsal. No new table, no migration. One
> phase, one PR.

## 1. Decisions

1. **Derived from history, no `venues` table.** Suggestions are computed from
   the band's own `shows` (`venue`, `venue_address`) and `rehearsals`
   (`location`). A table with a foreign key would bring a backfill of messy
   free text, RLS, a screen to edit / merge / delete venues, and changes in
   the iCal feed (`_shared/ics.ts`), the push texts (`pushMessages.ts` reads
   `payload.venue`) and the change triggers (they compare `venue` in
   `payload.before`). Not worth it to avoid retyping a place. The table stays
   a possible follow-up (§6), and its backfill would come from the same data.
2. **The stored data does not change.** A picked suggestion only fills the
   text fields; what is saved is exactly what the form holds, as today.
3. **Two separate pools.** Shows suggest show venues; rehearsals suggest
   rehearsal locations. A rehearsal room and a bar are different places, and
   mixing them makes both lists noisy.
4. **Only this band.** No suggestions from the user's other bands (another
   city, another circuit; one more query). Possible follow-up (§6).
5. **Grouping key = normalized name.** Lowercase, trimmed, inner whitespace
   collapsed, accents removed (`NFD` + strip combining marks). "Teatro Balboa"
   and " teatro  balboa" are one suggestion. Shown with the spelling of its
   **most recent** use; its address is the most recent **non-empty** address
   of that group.
6. **Ranking = most recent use first**, then use count, then name. Recency
   first (not frequency) so a typo or a venue that closed sinks on its own,
   without a "hide" control. Every status counts (a cancelled show still
   names a real place); future events count too (date = the event's date).
7. **Matching.** A suggestion matches when the normalized query is a
   substring of its normalized name (or, for shows, of its normalized
   address). Empty field + focus → the most recent ones. At most **6** rows.
8. **Picking a show venue fills the address** when the address field is
   empty, or when it still holds the address a previous pick put there
   (tracked in the form; switching from a wrong pick to the right one
   replaces it). An address the user typed or edited is never overwritten.
9. **A small combobox of our own, not `<datalist>`.** `<datalist>` can't fill
   a second field on pick, ignores the dark theme and is poor on iOS.
10. **Failure is silent.** If the history read fails, the fields behave as
    today (plain inputs): no toast, no `reportNetworkFailure()` (the view's
    own load is the reporter). `console.error` only.

## 2. Acceptance criteria

- **AC1** In New show and Edit show, focusing the empty Venue field lists the
  band's most recent venues (up to 6), each with its address and last date
  when known.
- **AC2** Typing filters the list by venue name or address, ignoring case,
  extra spaces and accents ("balboa" finds "Teatro Balboa"; "panama" finds an
  address in "Panamá").
- **AC3** Picking a venue sets the Venue field to its stored spelling and, if
  Address is empty, fills Address.
- **AC4** Address typed by the user is never replaced by a pick; an address
  filled by a previous pick is replaced by the next pick.
- **AC5** Venues written with different case / spacing / accents appear once,
  with the most recent spelling.
- **AC6** In New rehearsal and Edit rehearsal, the Location field suggests
  the band's previous rehearsal locations the same way (no address); show
  venues never appear there, and rehearsal locations never appear in shows.
- **AC7** Keyboard: ↓ / ↑ move through the list, Enter picks the highlighted
  row **without submitting the form**, Escape closes the list **without
  closing the Edit modal**; with the list closed, Enter and Escape behave as
  today.
- **AC8** Touch (iPhone, iPad): tapping a row picks it on the first tap; the
  page doesn't zoom on focus; the list fits a 375 px screen.
- **AC9** A band with no history, or a failed history read, shows plain
  fields with no list, no error and no toast.
- **AC10** Saving stores exactly what the fields show (no ids, no hidden
  data); the iCal feed, push notifications and the detail views are unchanged.
- **AC11** Screen readers announce the field as a combobox with suggestions
  and the highlighted option.

## 3. Design

| Piece | Where |
|-------|-------|
| History reads: `getShowVenueHistory(bandId)` → `{ venue, venue_address, event_date }[]` (rows with a non-empty `venue`), `getRehearsalLocationHistory(bandId)` → `{ location, rehearsal_date }[]` | `showsService.ts`, `rehearsalsService.ts` |
| Pure grouping, ranking, matching: `normalizePlace`, `buildPlaceSuggestions(rows)`, `matchPlaceSuggestions(list, query, limit = 6)` | `src/utils/placeSuggestions.ts` |
| Hook: loads the history once per open form (keyed by band), returns `suggestions` or `[]` on failure | `src/hooks/usePlaceSuggestions.ts` |
| Combobox: `SuggestionInput` (`value`, `onChange`, `suggestions: { key, label, detail? }[]`, `onPick`, input props passed through) | `src/components/ui/SuggestionInput.tsx` |
| Wiring | `NewShowForm`, `EditShowModal`, `NewRehearsalForm`, `EditRehearsalModal` |

**Reads.** One `select` of two or three columns, ordered by date descending,
filtered by `band_id` (same RLS as the existing list reads). Loaded when the
form opens (`NewShowForm`'s collapse, the edit modal's `isOpen`), like the
setlists the forms already load. No new index: a band has hundreds of rows at
most.

**Combobox.** ARIA 1.2 combobox pattern: the input has `role="combobox"`,
`aria-autocomplete="list"`, `aria-expanded`, `aria-controls`,
`aria-activedescendant`; the list is a `role="listbox"` of `role="option"`
rows, absolutely positioned under the input (not portaled; it lives inside
the form and the modal body). Rules:

- `keydown` Enter / Escape while the list is open: `preventDefault()` and
  `stopPropagation()` (Enter would submit the `<Form>`; Escape would reach
  the reactstrap modal and close it).
- Options pick on `pointerdown` with `preventDefault()`, so the input's blur
  doesn't close the list before the pick lands (iOS).
- The list closes on blur, on pick and when nothing matches.
- Text field styling as today plus `${noIosZoom}`; list rows ≥ 44 px tall on
  touch; long names and addresses ellipsize, no horizontal scroll.
- Rows: the name; second line dimmed: address · last date (shows), last date
  (rehearsals), dates formatted like the lists.

**Card overflow.** `NewShowForm` / `NewRehearsalForm` cards had
`overflow: hidden` for their rounded header and footer, which clipped the
list; the radius moved to the header and footer.

**Address fill (AC3, AC4).** The show forms keep `addressFromPick: string |
null`. A pick sets Address when it is empty or equals `addressFromPick`, then
stores the new value there; typing in Address clears `addressFromPick`.

**i18n.** New keys in `en.json` and `es.json`: the listbox label
(`places.suggestions`: "Previous places" / "Lugares anteriores") and the
date line (`places.lastUsed`: "Last: {{date}}" / "Última vez: {{date}}").

**Offline.** Nothing to do: `/shows` and `/rehearsals` render
`NeedsConnection` offline, so the forms never open there.

**Permissions.** Unchanged. The forms are only shown with
`canManageEvents`; the history read uses the existing `SELECT` policies on
`shows` and `rehearsals`. No RLS or migration change.

## 4. Phases and PRs

### Phase 1 — Venue and rehearsal-place suggestions

**Goal:** a band stops retyping the places it already played or rehearsed in.
**Closes:** AC1–AC11.
**Validate (manual):** AC1–AC7, AC9–AC11 in the dev server (Chrome, keyboard
only once, VoiceOver or a screen reader once); AC8 on an iPhone and the iPad
(installed app); AC9 with a new band and with the history request blocked in
DevTools.

- **PR 1.1** — everything in §3, with tests:
  - `placeSuggestions.test.ts`: normalization (case, spaces, accents),
    grouping + most recent spelling, most recent non-empty address, ranking
    ties, matching by name and address, limit.
  - `SuggestionInput.test.tsx` (jsdom): ↓/↑/Enter/Escape, Enter doesn't
    submit the surrounding form, Escape doesn't propagate, pointer pick,
    ARIA attributes.
  - Show form test: address fill rules (AC3, AC4); history failure renders a
    plain field and no toast (AC9).
  - Docs: CLAUDE.md (services table, `src/utils` and `src/hooks` lists),
    README **Features**, this spec's status.

## 5. Open questions

1. **Clearing a venue in Edit show did not persist (pre-existing; fixed in
   PR 1.1).** `EditShowModal` sent `venue: venue.trim() || undefined`, and
   an `undefined` field is dropped from the update, so emptying Venue or
   Address (or Location in rehearsals) kept the old value. The edit modals
   now send `null` (`UpdateShowInput` / `UpdateRehearsalInput` take
   `string | null`). Clearing a place of an upcoming show or rehearsal now
   reaches the change trigger (`IS DISTINCT FROM`), so members get the
   "moved" push, as for any other place change. The same bug remains for
   the optional times, name and notes (out of scope).
2. **Should rehearsals also suggest a show's venue when the rehearsal is
   linked to that show** (e.g. a rehearsal at the venue before the gig)?
   Recommend no for now (Decision 3); revisit if asked.

## 6. Not in scope (possible follow-ups)

- A `venues` table (contacts, capacity, maps link, rename everywhere,
  merge duplicates), backfilled from this same history.
- Suggestions from the user's other bands (like copy-songs-between-bands).
- Hiding a suggestion per device.
- Map / geocoding of addresses.

## Validation notes (2026-11-30)

- Unit / DOM tests: `placeSuggestions.test.ts`, `SuggestionInput.test.tsx`
  (Escape against a real reactstrap `Modal`), `ShowVenueSuggestions.test.tsx`
  (the four forms, address fill, `null` clearing, silent failure).
- Checked in Chromium against a local harness with the services mocked (no
  Supabase in the build environment): list, filtering, Enter pick, Escape
  closes the list then the Edit modal, tap pick at 375 px with no horizontal
  scroll, ellipsis on long names. **Pending:** the real dev server with a
  band's data, VoiceOver, and AC8 on an iPhone and the iPad.

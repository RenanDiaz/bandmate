# Spec: Medleys in setlists

> **Status:** implemented (PR 1.1), manual validation pending · **Created:** 2026-09-27 · **Revised:** 2026-11-29
> (checked against the code after the setlist builder, show clock and
> song performance shipped; see §11) · **Owner:** Renán Díaz
> **Origin:** "que se puedan armar medleys, juntando varias canciones como
> una sola, pudiéndose nombrar o no".
> **Scope:** group consecutive songs of a setlist into a named or unnamed
> medley that reads as one entry everywhere the setlist is shown, without
> changing how anything counts, navigates or stores songs. One phase,
> one PR (§8).
> Song *fragments* ("only the chorus of B") are v2 and excluded (§9).
> **Depends on:** nothing. [setlist-builder.md](setlist-builder.md) §3.4
> reserves the picker's "Add as medley" button for it (`SongPicker`'s
> `onAddSelected(songs, { asMedley })`, today always `false`).

This is a design, not code. Signatures are the contract; no bodies here.

## 0. Where we are

A setlist is a JSONB list of items (`Setlist.songs: SetlistItem[]`): songs
(`{ type: "song", song_id, position, notes? }`) and special items
(`break` / `section` / `note`, with a client-generated `id`). Sixteen files
walk that list with `isSongItem` & co. A *new item type* would touch all of
them; the table is the argument for the model chosen in §1:

| Consumer | What it does with song items |
|----------|------------------------------|
| `SetlistEditor` | drag-and-drop by `getSetlistItemKey` (song → `song_id`), picker drops (`pickerDnd.ts`: insert before the row `over.id` names, append when none matches), `SetlistRowMenu` (⋮ Move / Remove via `moveItem`), notes, `Delete` key, AI "Optimize order" rebuilds the list from song ids per section (spreading each item) |
| `SetlistDetailView` | numbered list (`songNumber` counts songs), reorder mode + sticky `ReorderToolbar`, per-song "Start performance here" (`?song=`), text export input, linked shows |
| `SetlistPerformanceView` + `usePerformItems` | one item per screen; `currentIndex` over the **whole** list (specials included); "Up next" reads `items[currentIndex + 1]` and is hidden in song mode and in the sheet view when the song has PDFs; sidebar reorder (`as="div"` rows) |
| `indexAfterItemsChange` (`performItems.ts`) | keeps the current item by `getSetlistItemKey`, not by object identity |
| `usePerformanceSync` | `performance_sessions.current_song_index` is that same index |
| `performPosition.ts`, `?song=` | saves `currentIndex` per user + setlist; `?song=` opens on a song id |
| Show clock (`handleAudioPlayingChange`) | starts from idle when the **first song item's** backing track plays |
| `useLocalBackingTracks` | one file per song id |
| `PrintableSetlist`, `setlistText.ts` | numbered lines, sections/breaks, subtotals; the text export has per-layout toggles (`duration`, `startTime`, `notes`, `specialItems`, `songCount`, …) |
| `setlistPlan.ts` (`planProgress`, `sectionSubtotals`), `PlanBar` | song count, music and break minutes, section subtotals |
| `SetlistList`, `NewSetlistForm` (Copy of…), `ShowDetailView`, `RehearsalDetailView`, `OfflineSetlistDetail` | count or list songs via `filter(isSongItem)` |
| `duplicateSetlist` | copies song items with a spread (any extra field rides along), new ids for specials |
| `reportsService` | usage counts per song id across setlists |
| `performanceDataSource`, `offlineSetlistService` | `referencedSongIds` → `getSongsByIds`, sheet music, snapshot files; `normalizeSetlistItems` on every read (network and snapshot) |
| `aiSetlistService` | `parseSetlistSections` and the optimize prompt work on song ids |

## 1. Decisions

1. **A medley is a grouping of consecutive song items, not a container
   item.** Each member keeps its `type: "song"` row and gains an optional
   `medley` field (§2). The list stays flat, so every consumer above keeps
   working unchanged: indexes, sync, saved position, `?song=`, show clock,
   backing tracks, reports, `referencedSongIds`, sheet music, offline files,
   duplicate.
2. **Only rendering changes.** The places that *show* a setlist group the
   members visually through one util (`groupSetlistItems`, §4); the places
   that *count* or *navigate* do not change. Performance mode still shows
   one song per screen; it adds a "Medley · 2/3" badge in the top bar.
3. **Members are consecutive**, and every write guarantees it: every
   drag and ⋮ move treats a medley as one block, and `normalizeMedleys`
   (run on read and before every save) repairs anything else — a medley
   with a gap keeps its first contiguous run, a medley with one member is
   dissolved.
4. **Name is optional.** Named: `Medley: Beatles`. Unnamed: the member
   titles joined by ` → ` with a "medley" tag. The label lives on every
   member (kept in sync by normalization) so a member read alone still
   knows its medley.
5. **Two or more members**, songs only. Breaks, sections and notes cannot
   be inside a medley; a medley cannot span a section. Medleys are built
   by joining a song with the **next item**, offered only when that item is
   a song (§3.1), so a medley never crosses a special item by
   construction.
6. **A member counts as a played song** in reports and in the song count.
   A setlist with `A → B → C` has three songs and one medley. Numbering in
   detail, print and export counts the medley as **one** line (§3.3) but
   the panel stats and `PlanBar` keep the song count.
7. **Duration is the sum of the members.** It overestimates when a medley
   plays fragments; v2 fixes that with fragments, not with an override.
8. **Per-song data stays per song:** notes, transposition, sheet music,
   backing tracks, preferred PDF. A medley has a label and nothing else.
9. **Optimize order keeps medleys intact** by post-processing the
   rebuilt list (`regroupMedleys`, §4), not by prompting.
10. **No offline schema bump.** The field rides inside the setlist row's
    JSONB; snapshots made before this PR render as plain songs.
11. **One drag level in v1.** A medley is dragged as one block everywhere
    (editor, detail reorder mode, performance reorder). Members are
    reordered inside their medley only in the editor, and only from their
    ⋮ menu. No nested sortables (§9).

## 2. Data

```ts
// src/services/setlistsService.ts
export interface SetlistMedleyRef {
  /** Client-generated, unique within the setlist (`generateSetlistItemId`). */
  id: string;
  /** Optional display name; identical on every member (normalized). */
  label?: string;
}

export interface SetlistSongItem extends SetlistItemBase {
  type: "song";
  song_id: string;
  notes?: string;
  medley?: SetlistMedleyRef;
}
```

Stored example (positions omitted):

```json
[
  { "type": "section", "id": "item-…", "label": "Set 1" },
  { "type": "song", "song_id": "a" },
  { "type": "song", "song_id": "b", "medley": { "id": "item-m1", "label": "Beatles" } },
  { "type": "song", "song_id": "c", "medley": { "id": "item-m1", "label": "Beatles" } },
  { "type": "song", "song_id": "d", "medley": { "id": "item-m1", "label": "Beatles" } },
  { "type": "song", "song_id": "e" }
]
```

No migration: the column is JSONB. Legacy items without `type` keep going
through `normalizeSetlistItem` and never carry `medley`. `duplicateSetlist`
copies the field as is (medley ids only need to be unique within a
setlist).

## 3. UX

### 3.1 Editor

**Create and extend — from the row's ⋮ menu** (`SetlistRowMenu`, same menu
on touch and pointer; no selection mode in the setlist):

- **Join with next song** on a song row whose next item is a song:
  - neither in a medley → a new unnamed medley of the two;
  - this row is a medley's **last** member → the next song joins it;
  - the next song starts another medley → the two merge (the first
    medley's id and label win);
  - not offered on a medley's first or middle member (the next item is
    already in the medley), nor when the next item is a special item or
    the end of the list.
  After a join that creates a medley, its header's name input opens
  focused (empty allowed; Enter or blur saves, Escape keeps it unnamed).
- **Leave medley** on a member: the song loses the field and is placed
  right after the medley's last member (a middle member never splits the
  group). Two members → the medley dissolves, with the `dissolved` toast.
- **From the picker:** **Add as medley** (second footer button, shown when
  two or more songs are selected) appends the selection, in selection
  order, as one new medley at the end and opens its name input.

**Render:** members are drawn inside a bracket card with a header row:
`♪ Medley · Beatles` (editable name, `✎`), member count, duration sum,
the block's drag handle and a `⋮` menu: Move up / down / to top / to bottom
(the whole block, over the flat list's other entries), **Rename**,
**Ungroup**, **Remove medley** (removes the members, `ConfirmModal`).
Members keep their own row: position number, notes, edit song, and a `⋮`
with **Move up / Move down within the medley** (disabled at the ends),
**Join with next song** (last member only), **Leave medley**, **Remove**
(removing one leaves the rest; one member left → the medley dissolves,
with a toast). Members have **no drag handle** in v1 (decision 11). The
`Delete` key on a focused member row removes that member, same rule.

**Drag:** the medley is one sortable whose id is `medleySortableId(id)`
(`medley:<id>`, a prefix `pickerDnd.ts` and `getSetlistItemKey` never
produce). Every place that turns a sortable id back into an index
(`handleDragEnd` for reorders and for picker drops) goes through
`indexOfSortableId` (§4), which maps a medley id to its first member's
index: a picker song dropped on a medley lands before the block, never
inside it. A block move uses `moveMedley`, not `arrayMove`.

**Save:** `normalizeMedleys` runs before `updateSetlist`.

### 3.2 Detail view and reorder mode

Read-only bracket card with the same header; members listed inside with
their key/BPM/duration badges, notes and the per-song **Start performance
here** button (opening on member 2 is valid). Reorder mode (sticky
`ReorderToolbar`) and the row menu move the medley as one block; no member
reordering here. The header's song count stays the song count.
`OfflineSetlistDetail` renders the same read-only card, with its
`?song=` link per member.

### 3.3 Print and text export

One numbered line per medley, in every text layout, then the members:

```
 4  Medley: Beatles  (11:20)
    Something → Come Together → Here Comes the Sun
```

`stage` prints only the first line plus the `→` line; `technical` prints
the medley line with the summed duration and start, then one indented row
per member with its own key/BPM/duration and no start; `message` prints
`4. *Medley: Beatles* — Something → Come Together → Here Comes the Sun`.
Unnamed medleys print `4  Something → Come Together → Here Comes the Sun
(medley)`. Song notes of members print under their member row as today.
Numbering counts the medley once (decision 6). `PrintableSetlist` mirrors
the `stage` shape.

Toggles: the medley line is always printed (it is not a special item, so
`specialItems` off does not hide it); its summed duration follows
`duration`, its start follows `startTime`; member rows follow `artist`,
`key`, `tempo`, `duration` and `notes` like any song row; `songCount`
keeps counting songs.

### 3.4 Performance mode

- **Badge in the top bar**, next to the counter: `Medley · Beatles · 2/3`
  (or `Medley · 2/3`) whenever the current song is a member. It is shown in
  the Lyrics, Chords and Sheet views alike: "Up next" is hidden in the
  sheet view when the song has PDFs, and the switch between members is
  the moment a musician most needs the cue.
- **Up next** (when shown) names the next member with the same badge
  (`Up next: Come Together · medley 3/3`); leaving the medley shows the
  next item as today.
- The sidebar list groups members under a medley label, indent only (no
  extra header row, §10 #3); tapping a member still jumps to it.
- Reorder mode moves the medley as one block (decision 11).
- Navigation, keyboard shortcuts, sync, saved position, `?song=`, show
  clock: unchanged.
- Song mode (`isSong`) never shows the badge: its synthetic one-item
  setlist has no medley.

### 3.5 Lists that count or list songs

`SetlistList`, `NewSetlistForm` (song count), `ShowDetailView` /
`RehearsalDetailView` (song lists) keep `filter(isSongItem)`;
`RehearsalDetailView` / `ShowDetailView` *may* render the `→` grouping
through `groupSetlistItems` for consistency, not required in the PR.

### 3.6 AI "Optimize order"

`handleApplyOptimization` already spreads every item it places, so members
keep their `medley` field. The rebuilt list goes through
`regroupMedleys(items)` (members pulled behind their medley's first
member, in the model's relative order) before `setSetlistItems`. A member
the model placed in another section follows its first member back into
that section. The prompt is untouched; the preview modal shows the
regrouped order.

## 4. Contract

```ts
// src/services/setlistsService.ts
export function isMedleyMember(item: SetlistItem): item is SetlistSongItem & { medley: SetlistMedleyRef };

/** Enforce §1 #3–#5: members consecutive (first run kept, the rest lose the field),
 *  ≥ 2 members (singletons lose the field), labels copied from the first member
 *  (blank → none). Never moves an item. Idempotent, and returns the input array
 *  itself when nothing changed (it runs on every read, snapshot refreshes on
 *  stage included). Called by normalizeSetlistItems, createSetlist and
 *  updateSetlist (so every save path, detail and performance reorder included). */
export function normalizeMedleys(items: SetlistItem[]): SetlistItem[];

// src/utils/setlistGroups.ts  (pure)
export type SetlistGroup =
  | { kind: "item"; item: SetlistItem; index: number }
  | { kind: "medley"; id: string; label?: string; members: SetlistSongItem[]; firstIndex: number };

/** Items in order, with consecutive medley members folded into one group.
 *  `index` / `firstIndex` are positions in the flat list (perform mode's currentIndex). */
export function groupSetlistItems(items: SetlistItem[]): SetlistGroup[];

/** "A → B → C" (titles resolved through songsById; missing → skipped). */
export function medleyMemberTitles(group: Extract<SetlistGroup, { kind: "medley" }>, songsById: ReadonlyMap<string, Song>): string;
/** "Medley: Beatles" or medleyMemberTitles. */
export function medleyTitle(group: Extract<SetlistGroup, { kind: "medley" }>, songsById: ReadonlyMap<string, Song>, t: Translate): string;

/** Position of `index` inside its medley, 1-based, and the size; undefined when not a member. */
export function medleyPosition(items: SetlistItem[], index: number): { position: number; size: number; label?: string } | undefined;

/** Whether the row at `index` offers "Join with next song" (§3.1). */
export function canJoinWithNext(items: SetlistItem[], index: number): boolean;
/** Join the song at `index` with the next song (new medley, extend, or merge; §3.1).
 *  Returns the list and the resulting medley id, and whether a medley was created. */
export function joinWithNext(items: SetlistItem[], index: number): { items: SetlistItem[]; medleyId: string; created: boolean };
/** The member at `index` leaves its medley and goes right after its last member.
 *  `dissolved` when the medley had two members. */
export function leaveMedley(items: SetlistItem[], index: number): { items: SetlistItem[]; dissolved: boolean };
/** Append `songIds` (selection order, songs already present skipped) as one new medley
 *  at the end (picker's "Add as medley"); fewer than two new songs → plain songs, null id. */
export function appendMedley(items: SetlistItem[], songIds: string[], label?: string): { items: SetlistItem[]; medleyId: string | null };
export function ungroupMedley(items: SetlistItem[], medleyId: string): SetlistItem[];
export function renameMedley(items: SetlistItem[], medleyId: string, label: string | undefined): SetlistItem[];
/** Remove every member of the medley. */
export function removeMedley(items: SetlistItem[], medleyId: string): SetlistItem[];

/** Block moves: the medley as one entry among the groups (MoveTarget from setlistMove.ts),
 *  and a drag to another group's slot. */
export function moveMedley(items: SetlistItem[], medleyId: string, target: MoveTarget): SetlistItem[];
export function moveGroup(items: SetlistItem[], activeSortableId: string, overSortableId: string): SetlistItem[];
/** Any group (a medley or a plain item) moved with the row menu's targets; and its bounds. */
export function moveGroupTo(items: SetlistItem[], sortableId: string, target: MoveTarget): SetlistItem[];
export function canMoveGroup(items: SetlistItem[], sortableId: string, target: MoveTarget): boolean;
/** A member one step up or down inside its medley; unchanged at the ends. */
export function moveWithinMedley(items: SetlistItem[], index: number, direction: "up" | "down"): SetlistItem[];

/** Sortable ids: `medley:<id>` for a medley block, getSetlistItemKey for any other item. */
export function medleySortableId(medleyId: string): string;
export function groupSortableId(group: SetlistGroup): string;
export function medleyIdFromSortableId(sortableId: string): string | null;
/** Flat index for a sortable id (a medley → its first member); -1 when unknown. */
export function indexOfSortableId(items: SetlistItem[], sortableId: string): number;

/** Pull every medley's members behind its first member, keeping their relative order.
 *  Specials keep their slots. Used after Optimize order rebuilt the list. */
export function regroupMedleys(items: SetlistItem[]): SetlistItem[];

/** Sum of member durations in seconds (missing → 0). */
export function medleyDuration(members: SetlistSongItem[], songsById: ReadonlyMap<string, Song>): number;
```

`setlistText.ts` gets a `medley` row kind in `buildRows` (the internal row
model) and renders §3.3; `setlistPlan.ts` / `setlistTextDurations` need no
change (they sum song items).

`SongPicker`: `onAddSelected(songs, { asMedley: true })` from the new
button (shown only with two or more selected); the editor calls
`appendMedley`.

i18n: `setlists.medley.*` — `medley`, `joinWithNext`, `leaveMedley`,
`moveUpInMedley`, `moveDownInMedley`, `addAsMedley`, `rename`, `ungroup`,
`removeMedley`, `removeMedleyConfirm`, `namePlaceholder`, `badge`
(`Medley · {{label}} · {{position}}/{{size}}`), `badgeUnnamed`
(`Medley · {{position}}/{{size}}`), `unnamedSuffix` (`(medley)`),
`dissolved` toast. Both `en.json` and `es.json`.

## 5. Permissions and offline

- Creating, renaming, joining, leaving and ungrouping are setlist edits:
  `canEditContent`, as every other item change. Guests see the grouping
  read-only (no ⋮ medley entries, no drag).
- Offline: the snapshot's `setlist.songs` carries the field; `getSnapshot`
  → `normalizeSetlistItems` applies `normalizeMedleys`, so a snapshot with a
  broken group (a member removed by an older client) still renders. No
  `OFFLINE_SCHEMA_VERSION` change; `referencedSongIds` unchanged.
- `performance_sessions`, `performPosition` and `indexAfterItemsChange`
  untouched (flat index, keys by `song_id`).
- No table, RLS or migration changes.

## 6. Acceptance criteria

1. On songs 2 and 3, ⋮ → Join with next song on 2 creates one unnamed
   medley `2, 3` and focuses its name input; Join with next song on 3 (now
   the last member) adds song 4. The option is absent on a member that is
   not the last, and before a break, section or note.
2. Renaming writes the label on every member; the stored JSON shows the
   same `medley.label` on each; an empty name clears it.
3. Dragging the medley header, or its ⋮ Move entries, moves all members as
   a block, in the editor, the detail's reorder mode and performance
   reorder; a picker song dropped on the medley lands before it, never
   inside. In the editor, a member's ⋮ Move up / down reorders it inside
   the medley only.
4. Leave medley on the middle member of `A → B → C` leaves `A → C`
   followed by plain `B`; removing or leaving a member of a two-song medley
   leaves plain songs and a toast; ungrouping leaves the songs in place
   without the field.
5. Detail, print and every text layout number the medley once and list the
   members with `→`; the `technical` duration column shows the sum; a
   member's note prints under the member; `specialItems` off still prints
   the medley line.
6. Performance mode: the top bar reads `Medley · Beatles · 2/3` on the
   second member in the Lyrics, Chords **and** Sheet views; "Up next",
   where shown, names the third member; `currentIndex` / sync / saved
   position / `?song=` behave exactly as before the PR for the same
   setlist (regression test on `usePerformItems` with grouped fixtures).
7. Reports: the song usage count of each member increments by one for the
   setlist.
8. Optimize order on a setlist with a medley returns members adjacent, in
   the model's relative order.
9. An old offline snapshot (no `medley` field) opens as today; a snapshot
   with a one-member medley opens as a plain song.
10. The picker's Add as medley with three songs selected appends one
    medley of the three, in selection order.
11. Spanish UI: no English label. No `alert` / `confirm`; no console
    errors.

## 7. Tests

Node:

- `src/services/__tests__/setlistsService.medleys.test.ts`:
  `normalizeMedleys` (gap → first run kept; singleton dissolved; labels
  synced from the first member; idempotent; same array back when
  unchanged; positions reindexed).
- `src/utils/__tests__/setlistGroups.test.ts`: `groupSetlistItems`
  (medley inside a section, two medleys back to back, medley at the end),
  `medleyTitle` named/unnamed/missing song, `medleyPosition`,
  `canJoinWithNext` / `joinWithNext` (create, extend, merge, refused
  before a special item and on a non-last member), `leaveMedley` (middle
  member, dissolve), `appendMedley`, `ungroupMedley`, `renameMedley`,
  `removeMedley`, `moveMedley` / `moveGroup` (block stays contiguous,
  over a medley id), `moveWithinMedley` (ends), `indexOfSortableId`,
  `regroupMedleys` (members split by the model, across a section,
  specials keep slots), `medleyDuration`.
- `src/utils/__tests__/setlistText.test.ts` (extend): the three layouts
  with a named and an unnamed medley, numbering, member notes, toggles
  (§3.3).
- `src/utils/__tests__/performItems.test.ts` (extend): grouped fixtures
  keep `indexAfterItemsChange` behaviour.

DOM: editor bracket card (join, leave, rename, ungroup call the utils;
member rows have no drag handle); `SongPicker` Add as medley; performance
badge in the sheet view and "Up next" for a member (render test with the
test i18next instance).

## 8. Phases and PRs

### Phase 1 — medleys

**Goal:** a band groups consecutive songs into a named or unnamed medley
that reads as one entry in the editor, detail, print, text export and
performance mode, with counting, navigation and sync unchanged.
**Closes:** AC1–AC11. **Validate (manual):** AC1–AC6, AC8 and AC10 in the
dev server (AC3 and AC6 also on the iPad: long-press drag of the block,
badge in the sheet view), AC9 with an offline snapshot made before the
change.

**PR 1.1 — medleys**, in this order inside it:

1. Data + utils + tests (§2, §4, §7).
2. Editor: ⋮ Join with next / Leave medley, bracket card with header menu,
   member ⋮ moves, block drag through `medleySortableId` /
   `indexOfSortableId`, picker Add as medley; save through
   `normalizeMedleys`; Optimize order regroup.
3. Detail (read-only + block reorder + Start here per member), offline
   detail, print, text export.
4. Performance mode badge in the top bar, "Up next", sidebar grouping,
   block reorder.
5. i18n, README **Features** (Setlists): "Medleys: group songs into one
   named entry"; CLAUDE.md schema table (`setlists` row: song items may
   carry `medley { id, label? }`) and the setlist builder paragraph (row
   menu entries, `setlistGroups.ts`).

If the PR grows past review size, split after step 3: PR 1.1 is steps 1–3
(data, editor, views) and PR 1.2 is performance mode (step 4) plus step 5.
Both stay in Phase 1; the data model is complete after step 1 either way,
and the phase is validated once both merge.

## 9. Out of scope (v2 candidates)

- **Fragments.** Most medleys play parts: the chorus of B between two
  verses of A. That needs a per-member range (`sectionStart` /
  `sectionEnd` over `timing_data` section names, which already exist for
  songs with sections), performance mode showing only that part of the
  lyrics/chords, and a duration that is no longer the sum. It is the real
  depth of the feature and deserves its own spec once v1 is in use. Until
  then, a member's `notes` ("solo coro") carries the instruction.
- **Dragging members inside a medley** (nested sortables). v1 reorders
  members from their ⋮ menu in the editor only. A nested `SortableContext`
  would have to coexist with picker drops (`pointerWithin` vs
  `closestCenter`), the touch long-press sensor and three reorder
  surfaces; add it if the menu proves too slow.
- **Selecting setlist rows to group them** (a selection mode in the
  setlist, "Group as medley" for non-adjacent songs). Join with next
  covers adjacent songs; moving a song next to another first covers the
  rest.
- **Key per member.** Medleys often re-key a song to match the previous
  one. Transposition is per song today; a per-member override would need
  the perform view to transpose from the setlist item, not the song.
- **Reusable medleys.** A band plays the same medley across setlists. v1
  copies the grouping when a setlist is duplicated
  ([setlist-builder.md](setlist-builder.md) §4.3) and nothing else. A
  "medley library" would promote the medley to a song-like entity; wait
  for the demand.
- **Nested medleys, medleys across sections, medleys with breaks or notes
  inside.**
- **AI awareness.** The generator does not propose medleys; Optimize order
  only keeps them intact (§3.6).

## 10. Open questions

1. **Numbering.** Decision 6 numbers a medley once (`4  Medley: …`). A
   band that counts songs on stage may prefer `4–6`. Ship with once;
   make it a text-export option if asked.
2. **Sync sessions on old clients.** A viewer on a build before this PR
   shows the members as plain songs and follows the same index; nothing
   breaks. Confirm during the device checklist.
3. **Performance sidebar density.** Indent-only grouping (§3.4); add a
   header row only if the indent alone doesn't read on the iPad.

## 11. Changelog

- **2026-11-29 — PR 1.1 implemented.** Built as specified, with these
  precisions: `normalizeMedleys` never reindexes or moves items and also runs
  inside `createSetlist` / `updateSetlist`; the row menu of **every** row
  moves groups (`moveGroupTo`), not only the medley header, so a plain song
  never lands inside a medley; the detail and offline detail number a
  medley's members `4.1`, `4.2`; in the text export, the `stage` layout prints
  members' notes as `Title: note` under the medley, and `technical` names an
  unnamed medley "Medley" on its line (the members follow as rows); the
  performance sidebar's first member carries the medley's name as a caption
  (indent only, no header row).
- **2026-11-29 — review against the code.** Creating a medley moved from
  a row selection (the builder's checkbox is the picker's, the setlist
  rows have none) to ⋮ **Join with next song** / **Leave medley**; the
  `groupAsMedley(songIds)` contract became `joinWithNext`, `leaveMedley`
  and `appendMedley`. One drag level (decision 11): the medley is one
  sortable (`medley:<id>`) everywhere, members move by ⋮ in the editor
  only; nested sortables went to §9. The performance badge moved to the
  top bar because "Up next" is hidden in the sheet view. Added the
  per-member "Start performance here", the text-export toggles, the
  picker's Add as medley AC, `regroupMedleys(items)` on the already
  rebuilt list, and `normalizeMedleys` returning the same array when
  nothing changes. §0 updated to sixteen consumers (show clock, `?song=`,
  `NewSetlistForm`, `setlistPlan`, `duplicateSetlist`).

# Spec: Notes attached to songs in a setlist

> **Status:** implemented (PR 1.1), manual validation pending · **Created:** 2026-12-06 · **Revised:** 2026-12-06 (see §11) · **Owner:** Renán Díaz
> **Origin:** "poder ligar notas con canciones en un setlist, similar a como
> hacen los medleys, cosa que cuando la canción se reordena, las notas sigan
> con ella, antes y/o después". Example: a song in Drop D gets a note
> before it ("Drop D") and one after it ("Back to standard"); moving the
> song must move both.
> **Scope:** a note item can be attached to the song right before or right
> after it; the song, its attached notes (and its medley, if any) then form
> one block that moves together on every reorder surface and in Play next.
> One phase, one PR (§8).
> **Depends on:** [setlist-medleys.md](setlist-medleys.md) (groups, block
> moves, `setlistGroups.ts`) and [perform-play-next.md](perform-play-next.md)
> (`groupStart` / `groupEnd`).

This is a design, not code. Signatures are the contract; no bodies here.

## 0. Where we are

- A note is a special item (`{ type: "note", id, label, position }`) with its
  own row in the editor and detail, and **its own screen** in performance
  mode (`currentIndex` stops on it; "Up next: <note>" on the song before).
  That is what a tuning change needs: the cue is read *before* the song
  starts and *after* it ends, not on the song's screen.
- A song item already has a `notes` field, shown on the song's own screen.
  It is not a substitute: it is read while the song plays, and it cannot
  say "after this song, retune".
- Medleys introduced the idea of a **group**: consecutive items that render
  and move as one block. Reorder surfaces sort groups (`groupSortableId`,
  `moveGroup`, `moveGroupTo`, `indexOfSortableId`); Play next moves and
  anchors on groups (`groupStart` / `groupEnd` in `playNext.ts`, a second
  implementation of the same idea as `runAround` in `setlistGroups.ts`).
- Today a note next to a song keeps its slot when the song moves, so the
  "Drop D" note ends up before whatever song takes that slot.

## 1. Decisions

1. **Only notes attach.** Breaks are timed and sections are structure;
   neither belongs to one song (§9).
2. **The note stores its anchor**: `attached: { song_id, side }` (§2). Not a
   positional flag ("sticks to the next item"): with the anchor stored,
   Optimize order, a deleted song and an older client that left the note
   somewhere else are all detectable and repairable; a positional flag
   silently re-attaches to whatever song ends up next to it.
3. **A block** is: the before-notes, the core (a plain song, or a whole
   medley), the after-notes. The block is the new group: everything that
   already sorts, moves or anchors on groups now uses block bounds, so a
   block moves as one unit in the editor, the detail's reorder mode,
   performance reorder, the row menu's Move entries, picker drops and Play
   next. **The flat list is unchanged**: indexes, sync, saved position,
   `?song=`, show clock, counting and reports see the same items as today.
4. **Attaching to a medley** means attaching to its edge: a before-note
   anchors to the medley's first member, an after-note to its last. The
   medley helpers that change an edge member (`leaveMedley` on the first or
   last member, `moveWithinMedley` at an edge, `joinWithNext` merging two
   medleys) re-anchor those notes to the new edge member (`removeMedley`
   removes the whole block, notes included), so "Drop D before the Beatles medley" stays before
   the medley.
5. **Valid only where it sits.** An attachment is valid when the note is
   on its side of its anchor song with only notes of the same anchor and
   side in between, and the anchor song is the edge of its medley facing
   the note (or a plain song). `normalizeAttachedNotes` drops an invalid
   `attached` field; it never moves or deletes an item. It runs wherever
   `normalizeMedleys` runs (every read, `createSetlist`, `updateSetlist`),
   after it.
6. **The notes go with the song.** Removing a song in the editor removes
   its attached notes (the ⋮ entry says so: "Remove with 2 notes"; Cancel
   still discards everything). `withoutMissingSongs` and
   `removeSongFromSetlists` (a song deleted from the library) drop the
   notes attached to the dropped song. A "Back to standard" without its
   song is noise; a free note is never dropped. A removed **medley
   member's** notes are the medley's (decision 4): they move to the
   remaining members' edge, never removed; removing the whole medley
   removes them.
7. **Notes inside a block keep their order** and have no drag handle (one
   drag level, like medley members). To reorder or move one out: Detach,
   then move it like any note.
8. **Rendering is the only visible change outside the editor**: detail,
   offline detail and the performance sidebar draw attached notes inside the
   song's card / indent with a link icon. Print and text export print them
   exactly as today (they are still notes: same position, same
   `specialItems` toggle).
9. **No offline schema bump, no migration.** The field rides in the
   setlist's JSONB; old snapshots render free notes.

## 2. Data

```ts
// src/services/setlistsService.ts
export interface SetlistNoteAttachment {
  /** The song the note travels with (a song appears once per setlist). */
  song_id: string;
  /** Before or after that song (or that song's medley). */
  side: "before" | "after";
}

export interface SetlistNoteItem extends SetlistItemBase {
  type: "note";
  label: string;
  /** Present when the note moves with a song (docs/specs/setlist-attached-notes.md). */
  attached?: SetlistNoteAttachment;
}
```

Stored example (positions omitted):

```json
[
  { "type": "song", "song_id": "a" },
  { "type": "note", "id": "item-1", "label": "Drop D", "attached": { "song_id": "b", "side": "before" } },
  { "type": "song", "song_id": "b" },
  { "type": "note", "id": "item-2", "label": "Back to standard", "attached": { "song_id": "b", "side": "after" } },
  { "type": "song", "song_id": "c" }
]
```

`normalizeSetlistItem` drops a malformed `attached` (not an object, empty
`song_id`, unknown `side`), like it does for `live`. `duplicateSetlist`
copies the field (spread); new note ids don't matter since the anchor is
the `song_id`.

## 3. UX

### 3.1 Editor

**Song row ⋮** (and a medley header's ⋮, which targets its edges):

- **Add note before** / **Add note after** → opens the existing add-item
  modal (`openAddSpecialItemModal("note")`, label input) and, on confirm,
  inserts the note attached on that side, next to the block's existing
  notes (before-notes: right before the song; after-notes: after the last
  one). Cancel inserts nothing. This is the main flow: the Drop D case is
  one menu entry and one label per note.
- **Remove** reads **Remove with N notes** when the block has attached
  notes, and removes them too (decision 6). The `Delete` key on the song
  row does the same.
- Move up / down / to top / to bottom move the whole block (already group
  moves; the group just got wider).

**Free note row ⋮:**

- **Attach to next song** when the next item is a song (or a medley's first
  member, or a before-note already attached to that song); **Attach to
  previous song**, mirrored. Both can show; neither shows next to a break or
  section. This is how existing setlists adopt the feature.

**Attached note row ⋮:** **Detach** (stays where it is, becomes a free
note), **Remove**. No Move entries (decision 7). Label editing as today.

**Render:** the block is one card. Before-notes sit above the song row,
after-notes below it, each indented with `bi-link-45deg` and the note's
sticky icon; the song row's drag handle drags the card. For a medley, the
notes sit inside the bracket card, above the header's first member / below
the last member. The setlist's sortable ids don't change: a block's
sortable id is its core's (`song_id` or `medley:<id>`); attached notes are
not sortables.

**Picker drops** on a block land before the block (its first index, via
`indexOfSortableId`), never between a note and its song.

**Optimize order:** after `regroupMedleys`, `regroupAttachedNotes` pulls
every attached note next to its anchor on its side (the model only orders
song ids; notes keep their relative order). A free note keeps its slot.

**Save:** `normalizeAttachedNotes` runs (via `updateSetlist`) after
`normalizeMedleys`.

### 3.2 Detail view and reorder mode

Read-only card per block: attached notes above / below the song with the
link icon, same as the editor without menus. Reorder mode and the row menu
move the block. Song numbering is unchanged (notes are not numbered).
`OfflineSetlistDetail` renders the same card.

### 3.3 Performance mode

- Navigation is unchanged: the "Drop D" note is still the screen before the
  song and "Back to standard" the screen after it; "Up next" names them as
  today.
- The sidebar indents attached notes under / above their song (link icon,
  no extra row); performance reorder moves the block.
- **Play next** moves the picked song's whole block (its notes come along),
  and the anchor is the end of the *current* block: picking a song while on
  B in the example lands it after "Back to standard", not between B and its
  retune note. When the performer is on an attached before-note, the
  current block is the song's block.
- Sync and saved position: unchanged (flat index, item keys).

### 3.4 Print and text export

No change: attached notes print where they are, as notes, under the same
`specialItems` / `notes` toggles. (Moving them with the song is what fixes
the output.)

## 4. Contract

```ts
// src/services/setlistsService.ts
export function isAttachedNote(item: SetlistItem): item is SetlistNoteItem & { attached: SetlistNoteAttachment };

/** Decision 5: drop `attached` from notes that are not valid where they sit
 *  (anchor missing, wrong side, another item in between, anchor not the medley
 *  edge facing the note). Never moves or deletes an item. Idempotent; returns
 *  the input array itself when nothing changed. Run after normalizeMedleys in
 *  normalizeSetlistItems, createSetlist and updateSetlist. */
export function normalizeAttachedNotes(items: SetlistItem[]): SetlistItem[];

/** Also drops notes attached to a dropped song (decision 6). */
export function withoutMissingSongs(items: SetlistItem[], hasSong: (songId: string) => boolean): SetlistItem[];

// src/utils/setlistGroups.ts  (pure)
/** Flat bounds of the block holding `index`: before-notes, core (song or whole
 *  medley), after-notes. A free note, break or section is its own block.
 *  The one implementation: playNext.ts's groupStart / groupEnd call it. */
export function blockBounds(items: SetlistItem[], index: number): { start: number; end: number };

export type SetlistGroup =
  | { kind: "item"; item: SetlistItem; index: number; before: SetlistNoteItem[]; after: SetlistNoteItem[] }
  | (SetlistMedleyGroup & { before: SetlistNoteItem[]; after: SetlistNoteItem[] });
/** groupSetlistItems folds attached notes into their block's `before` / `after`
 *  (empty arrays otherwise); they are no longer top-level groups. */

/** Insert an attached note on `side` of the block holding `index` (the modal's
 *  confirmed label); returns its id. */
export function addAttachedNote(items: SetlistItem[], index: number, side: "before" | "after", label: string): { items: SetlistItem[]; noteId: string };
/** Whether the free note at `index` can attach to the next / previous song (§3.1). */
export function canAttachNote(items: SetlistItem[], index: number, side: "before" | "after"): boolean;
/** `side: "before"` attaches to the next song, `"after"` to the previous one. */
export function attachNote(items: SetlistItem[], index: number, side: "before" | "after"): SetlistItem[];
export function detachNote(items: SetlistItem[], index: number): SetlistItem[];
/** The song (or medley member) at `index` with its attached notes; a member's
 *  notes only when it is an edge member (decision 4). */
export function removeSongWithNotes(items: SetlistItem[], index: number): SetlistItem[];
export function attachedNoteCount(items: SetlistItem[], index: number): number;
/** Pull each attached note next to its anchor on its side, keeping their order. */
export function regroupAttachedNotes(items: SetlistItem[]): SetlistItem[];
```

Changed, same signatures: `moveGroup`, `moveGroupTo`, `canMoveGroup`,
`indexOfSortableId` (block bounds instead of medley runs);
`leaveMedley`, `moveWithinMedley`, `joinWithNext`, `ungroupMedley`
(re-anchor edge notes, decision 4; `ungroupMedley` needs none since the edge
songs keep their notes); `groupStart` / `groupEnd` in `playNext.ts`
(delegate to `blockBounds`). `joinWithNext` stays as is: a song with an
after-note has a note as its next item, so it is not offered — the user
detaches first (§10 #2).

i18n: `setlists.attachedNotes.*` — `addBefore`, `addAfter`, `attachNext`,
`attachPrevious`, `detach`, `removeWithNotes` (`Remove with {{count}} note`
/ plural), `attachedTo` (aria label: `Attached to {{title}}`). Both
`en.json` and `es.json`.

## 5. Permissions and offline

- Adding, attaching, detaching and removing are setlist edits:
  `canEditContent`. Guests see the cards read-only.
- Offline: the snapshot's rows carry the field and `normalizeSetlistItems`
  applies `normalizeAttachedNotes`. No `OFFLINE_SCHEMA_VERSION` change.
- Play next offline / sync viewers / guests: unchanged (not available).
- No table, RLS or migration changes.

## 6. Acceptance criteria

1. On song B, ⋮ → Add note before, type "Drop D"; ⋮ → Add note after, type
   "Back to standard". Both render inside B's card with the link icon; the
   stored JSON has `attached: { song_id: B, side }` on each.
2. Dragging B, or its ⋮ Move up / down / to top / to bottom, moves both
   notes with it, in the editor, the detail's reorder mode and performance
   reorder. A picker song dropped on B's card lands before "Drop D".
3. A free note right before a song → ⋮ Attach to next song; right after →
   Attach to previous song; not offered next to a break or section.
   Detach leaves the note in place as a free note, and moving the song no
   longer moves it.
4. Removing B in the editor (⋮ "Remove with 2 notes" or `Delete`) removes
   the notes too. Deleting B from the library removes B and both notes from
   every setlist; a free note next to it stays.
5. A medley with a before-note attached: Leave medley on its first member
   keeps the note before the medley (re-anchored); the medley moves with
   its note.
6. Optimize order on a setlist with an attached block returns the notes
   next to their song, on their side.
7. Performance mode: "Drop D", B and "Back to standard" are three screens
   in that order, "Up next" names them as today; Play next on B from an
   earlier song moves all three right after the current block; Play next
   picked while on B lands after "Back to standard". Sync, saved position
   and `?song=` behave as before (regression tests with attached fixtures).
8. Print and every text layout show the notes where they are, under the
   same toggles as before.
9. An old offline snapshot opens as today; a note whose anchor is no longer
   adjacent (stored by hand) renders as a free note.
10. Spanish UI: no English label. No `alert` / `confirm`; no console
    errors.

## 7. Tests

Node:

- `src/services/__tests__/setlistsService.attachedNotes.test.ts`:
  `normalizeAttachedNotes` (valid before / after, chains of two, wrong side,
  item in between, missing anchor, medley middle member, idempotent, same
  array back), malformed `attached` dropped by `normalizeSetlistItem`,
  `withoutMissingSongs` dropping attached notes only.
- `src/utils/__tests__/setlistGroups.test.ts` (extend): `blockBounds`
  (plain, medley with edge notes, free note), `groupSetlistItems` folding,
  `addAttachedNote`, `canAttachNote` / `attachNote` / `detachNote`,
  `removeSongWithNotes`, `moveGroup` / `moveGroupTo` / `indexOfSortableId`
  with blocks, medley helpers re-anchoring, `regroupAttachedNotes`.
- `src/utils/__tests__/playNext.test.ts` (extend): move carries the notes;
  anchor after the current block's after-notes, including when the current
  item is a before-note.
- `src/utils/__tests__/performItems.test.ts` (extend): attached fixtures
  keep `indexAfterItemsChange` behaviour.

DOM: editor card (add before / after through the modal, Cancel adds
nothing, Detach, "Remove with N notes"); detail card render test.

## 8. Phases and PRs

### Phase 1 — attached notes

**Goal:** a note attached before or after a song moves with it everywhere a
setlist is reordered, including Play next, and is removed with it.
**Closes:** AC1–AC10. **Validate (manual):** AC1–AC7 in the dev server (AC2
and AC7 also on the iPad: long-press drag of the card, Play next), AC9 with
an offline snapshot made before the change.

**PR 1.1 — attached notes**, in this order inside it:

1. Data, `normalizeAttachedNotes`, `blockBounds` and the utils + tests (§2,
   §4, §7); `playNext.ts` on `blockBounds`.
2. Editor: ⋮ entries, card rendering, remove with notes, Optimize order
   regroup.
3. Detail, offline detail, performance sidebar.
4. i18n; README **Features** (Setlists): "Notes attached to a song (a
   tuning change before, back to standard after) move and are removed with
   it"; CLAUDE.md schema table (`setlists` row: a note may carry `attached
   { song_id, side }`) and the Medleys paragraph (blocks, `blockBounds`).

If it grows past review size, split after step 1 (PR 1.1: data + utils +
Play next, nothing visible but correct moves on existing surfaces) and PR
1.2 (steps 2–4). The phase is validated once both merge.

## 9. Out of scope

- **Attaching breaks or sections.** Revisit if a band asks for "5-minute
  break to restring" tied to a song.
- **Reordering notes inside a block** (decision 7): Detach, move, attach.
- **Song-level defaults** ("this song is always in Drop D" → the note is
  added whenever the song enters a setlist). Tuning on the song itself
  (a `tuning` field) is the better model for that, and could generate the
  cues automatically by comparing consecutive songs; a separate spec if
  this one gets used.
- **Notes attached to a medley member in the middle.**

## 10. Open questions

None open. Resolved with the owner on 2026-12-06:

1. **Deleting a song from the library drops its attached notes**
   (decision 6) — confirmed.
2. **A song with an after-note can't Join with next** (its next item is the
   note): detach, join, re-attach in v1 — confirmed.
3. **Only notes attach** (decision 1) — confirmed.

## 11. Changelog

- **2026-12-06 — PR 1.1 implemented.** Built as specified, with these
  precisions:
  - **Contract.** `groupSetlistItems` stays medley-level (print, text
    export and the read-only views keep using it); the blocks are a new
    `groupSetlistBlocks(items): SetlistBlock[]` (`{ core, before, after,
    start, end }`, notes as `IndexedNote`) with `blockSortableId` and
    `blockBounds`, instead of `before` / `after` fields on
    `SetlistGroup`. `moveGroup`, `moveGroupTo`, `canMoveGroup`,
    `groupIndexOf` and `indexOfSortableId` work on blocks;
    `playNext.ts`'s `groupStart` / `groupEnd` call `blockBounds`. The
    service gained `attachedNoteAnchorIndex`, `removeSongsWithNotes(items,
    songIds)` (shared by `withoutMissingSongs`, `removeMedley` and
    `withoutLiveAdditions`) and `normalizeSetlistStructure` (medleys, then
    attachments; every read and write path and Play next use it). The
    editor's removal is `removeItemWithNotes(items, index)` (utils), the
    contract's `removeSongWithNotes`.
  - **Medley members** (decision 6): removing one, or the library losing
    it, never removes notes — they re-anchor to the remaining edge, also
    when the medley dissolves into one song. `leaveMedley` places the song
    after the whole block (after the medley's after-notes, which stay with
    the medley).
  - **Editor.** "Add note before / after" is on plain song rows and on the
    medley header's ⋮ (members have none); it opens the existing note modal
    titled "Note before <song>", Cancel adds nothing. Editing an attached
    note's text keeps its attachment. Optimize order rebuilds the list
    without the attached notes and puts them back with
    `regroupAttachedNotes` (its old "notes before a song" heuristic keeps
    handling free notes); the detail's Optimize order regroups them too.
  - **Rendering.** Sortable surfaces (editor, detail reorder, performance
    reorder) draw the notes inside the block's sortable node
    (`AttachedBlock` + `AttachedNoteRow`, `src/components/setlist/
    AttachedNotes.tsx`; inside the bracket for a medley in the editor and
    detail reorder). The read-only detail, offline detail and the
    performance sidebar draw an attached note in place, indented with the
    link icon (it already sits next to its song), not inside a card.

import { describe, expect, it } from "vitest";
import {
  attachedNoteAnchorIndex,
  normalizeAttachedNotes,
  normalizeSetlistItem,
  removeSongsWithNotes,
  withoutMissingSongs,
  type SetlistItem,
} from "../../services/setlistsService";
import {
  addAttachedNote,
  attachNote,
  attachedNoteCount,
  blockBounds,
  canAttachNote,
  canMoveGroup,
  detachNote,
  groupIndexOf,
  groupSetlistBlocks,
  indexOfSortableId,
  leaveMedley,
  medleySortableId,
  moveGroup,
  moveGroupTo,
  moveWithinMedley,
  regroupAttachedNotes,
  regroupMedleys,
  removeItemWithNotes,
  removeMedley,
  ungroupMedley,
} from "../setlistGroups";
import { applyPlayNextOp, groupEnd, groupStart, playNextOp } from "../playNext";

// docs/specs/setlist-attached-notes.md §7

const song = (id: string, medley?: string): SetlistItem => ({
  type: "song",
  song_id: id,
  position: 0,
  ...(medley ? { medley: { id: medley } } : {}),
});
const note = (id: string, attachedTo?: string, side: "before" | "after" = "before"): SetlistItem => ({
  type: "note",
  id,
  label: id,
  position: 0,
  ...(attachedTo ? { attached: { song_id: attachedTo, side } } : {}),
});
const section = (id: string): SetlistItem => ({ type: "section", id, label: id, position: 0 });

const positioned = (items: SetlistItem[]) => items.map((item, position) => ({ ...item, position }));

/** "a", "n>b" (note before b), "b<n" (note after b), "n" (free note), "a@m" (medley member). */
const order = (items: SetlistItem[]) =>
  items.map((item) => {
    if (item.type === "song") return item.medley ? `${item.song_id}@${item.medley.id}` : item.song_id;
    if (item.type === "note" && item.attached) {
      return item.attached.side === "before" ? `${item.id}>${item.attached.song_id}` : `${item.attached.song_id}<${item.id}`;
    }
    return item.id;
  });

/** The Drop D example: a, [drop>b, b, b<std], c. */
const dropD = () => positioned([song("a"), note("drop", "b", "before"), song("b"), note("std", "b", "after"), song("c")]);

describe("normalizeSetlistItem: attachments", () => {
  it("keeps a well-formed attachment and drops a malformed one", () => {
    const ok = normalizeSetlistItem({ type: "note", id: "n", label: "x", position: 0, attached: { song_id: "a", side: "after" } });
    expect(ok).toMatchObject({ attached: { song_id: "a", side: "after" } });
    const bad = normalizeSetlistItem({
      type: "note",
      id: "n",
      label: "x",
      position: 0,
      attached: { song_id: "", side: "sideways" },
    } as unknown as SetlistItem);
    expect(bad).not.toHaveProperty("attached");
    expect(bad).toMatchObject({ type: "note", label: "x" });
  });
});

describe("attachedNoteAnchorIndex / normalizeAttachedNotes", () => {
  it("finds the anchor through a chain of notes on the same side", () => {
    const items = positioned([note("n1", "b"), note("n2", "b"), song("b"), note("n3", "b", "after"), note("n4", "b", "after")]);
    expect([0, 1, 3, 4].map((i) => attachedNoteAnchorIndex(items, i))).toEqual([2, 2, 2, 2]);
    expect(attachedNoteAnchorIndex(items, 2)).toBe(-1);
    expect(normalizeAttachedNotes(items)).toBe(items);
  });

  it("drops attachments that are not valid where they sit, never moving an item", () => {
    const items = positioned([
      note("wrongSide", "b", "after"),
      song("b"),
      note("gap", "c"),
      section("s"),
      song("c"),
      note("missing", "zz"),
      song("d"),
    ]);
    const normalized = normalizeAttachedNotes(items);
    expect(order(normalized)).toEqual(["wrongSide", "b", "gap", "s", "c", "missing", "d"]);
    expect(normalizeAttachedNotes(normalized)).toBe(normalized);
  });

  it("accepts the edges of a medley only", () => {
    const items = positioned([note("n1", "a"), song("a", "m"), song("b", "m"), note("n2", "b", "after")]);
    expect(normalizeAttachedNotes(items)).toBe(items);
    // A note anchored to a member that is not the edge facing it is free.
    const inner = positioned([note("n1", "b"), song("a", "m"), song("b", "m"), note("n2", "a", "after")]);
    expect(order(normalizeAttachedNotes(inner))).toEqual(["n1", "a@m", "b@m", "n2"]);
  });
});

describe("blocks", () => {
  it("folds attached notes into their song's block", () => {
    const blocks = groupSetlistBlocks(dropD());
    expect(blocks.map((block) => [block.start, block.end])).toEqual([[0, 0], [1, 3], [4, 4]]);
    expect(blocks[1].before.map((n) => n.item.id)).toEqual(["drop"]);
    expect(blocks[1].after.map((n) => n.item.id)).toEqual(["std"]);
    expect(blockBounds(dropD(), 3)).toEqual({ start: 1, end: 3 });
  });

  it("folds a medley's edge notes into the medley's block", () => {
    const items = positioned([note("n1", "a"), song("a", "m"), song("b", "m"), note("n2", "b", "after"), note("free"), song("c")]);
    const blocks = groupSetlistBlocks(items);
    expect(blocks.map((block) => [block.core.kind, block.start, block.end])).toEqual([
      ["medley", 0, 3],
      ["item", 4, 4],
      ["item", 5, 5],
    ]);
  });

  it("moves a song with its notes (drag and row menu), in every direction", () => {
    expect(order(moveGroupTo(dropD(), "b", "top"))).toEqual(["drop>b", "b", "b<std", "a", "c"]);
    expect(order(moveGroupTo(dropD(), "b", "bottom"))).toEqual(["a", "c", "drop>b", "b", "b<std"]);
    expect(order(moveGroup(dropD(), "c", "b"))).toEqual(["a", "c", "drop>b", "b", "b<std"]);
    expect(order(moveGroup(dropD(), "a", "c"))).toEqual(["drop>b", "b", "b<std", "c", "a"]);
    expect(canMoveGroup(dropD(), "b", "up")).toBe(true);
    expect(canMoveGroup(dropD(), "drop", "up")).toBe(false);
    expect(groupIndexOf(dropD(), 3)).toEqual({ groupIndex: 1, groupCount: 3 });
  });

  it("drops a picker song before the block, never between a note and its song", () => {
    expect(indexOfSortableId(dropD(), "b")).toBe(1);
    const medley = positioned([song("a"), note("n", "b"), song("b", "m"), song("c", "m")]);
    expect(indexOfSortableId(medley, medleySortableId("m"))).toBe(1);
  });
});

describe("editing attachments", () => {
  it("adds notes before and after a song, next to the ones already there", () => {
    let items = positioned([song("a"), song("b")]);
    const first = addAttachedNote(items, 1, "before", " Drop D ");
    items = first.items;
    expect(first.noteId).not.toBeNull();
    items = addAttachedNote(items, 2, "after", "Standard").items;
    items = addAttachedNote(items, 2, "before", "Capo").items;
    items = addAttachedNote(items, 3, "after", "Capo off").items;
    expect(items.map((item) => (item.type === "note" ? `${item.label}:${item.attached?.side}` : item.type === "song" ? item.song_id : "")))
      .toEqual(["a", "Drop D:before", "Capo:before", "b", "Standard:after", "Capo off:after"]);
    expect(items.map((item) => item.position)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(addAttachedNote(items, 3, "before", "   ").items).toBe(items);
  });

  it("adds a medley's notes at its edges", () => {
    const items = positioned([song("a", "m"), song("b", "m"), song("c", "m")]);
    const before = addAttachedNote(items, 1, "before", "x").items;
    expect(order(before)).toEqual([`${(before[0] as { id: string }).id}>a`, "a@m", "b@m", "c@m"]);
    const after = addAttachedNote(items, 0, "after", "y").items;
    expect(order(after).slice(0, 3)).toEqual(["a@m", "b@m", "c@m"]);
    expect(order(after)[3]).toMatch(/^c</);
  });

  it("attaches a free note to the next or previous song, and detaches it", () => {
    const items = positioned([song("a"), note("n"), song("b"), note("n2"), section("s")]);
    expect(canAttachNote(items, 1, "before")).toBe(true);
    expect(canAttachNote(items, 1, "after")).toBe(true);
    expect(canAttachNote(items, 3, "before")).toBe(false); // a section follows
    expect(canAttachNote(items, 0, "before")).toBe(false); // not a note
    expect(order(attachNote(items, 1, "before"))).toEqual(["a", "n>b", "b", "n2", "s"]);
    const attached = attachNote(items, 1, "after");
    expect(order(attached)).toEqual(["a", "a<n", "b", "n2", "s"]);
    expect(canAttachNote(attached, 1, "after")).toBe(false); // already attached
    expect(order(detachNote(attached, 1))).toEqual(["a", "n", "b", "n2", "s"]);
  });

  it("attaches through notes already attached on that side", () => {
    const items = positioned([note("free"), note("n", "b"), song("b")]);
    expect(order(attachNote(items, 0, "before"))).toEqual(["free>b", "n>b", "b"]);
  });

  it("removes a song with its notes; a free note next to it stays", () => {
    const items = positioned([note("free"), ...dropD()]);
    expect(attachedNoteCount(items, 3)).toBe(2);
    expect(attachedNoteCount(items, 1)).toBe(0);
    expect(order(removeItemWithNotes(items, 3))).toEqual(["free", "a", "c"]);
    // Removing a note removes only it.
    expect(order(removeItemWithNotes(dropD(), 1))).toEqual(["a", "b", "b<std", "c"]);
  });

  it("removing a medley member keeps the medley's notes at its new edge", () => {
    const items = positioned([note("n1", "a"), song("a", "m"), song("b", "m"), song("c", "m"), note("n2", "c", "after")]);
    expect(attachedNoteCount(items, 1)).toBe(0);
    expect(order(removeItemWithNotes(items, 1))).toEqual(["n1>b", "b@m", "c@m", "c<n2"]);
    expect(order(removeItemWithNotes(items, 3))).toEqual(["n1>a", "a@m", "b@m", "b<n2"]);
    // Two members → one: the medley dissolves, the notes stay with the song left.
    const pair = positioned([note("n1", "a"), song("a", "m"), song("b", "m")]);
    expect(order(removeItemWithNotes(pair, 1))).toEqual(["n1>b", "b"]);
    expect(order(removeMedley(items, "m"))).toEqual([]);
  });
});

describe("medley helpers keep the medley's notes", () => {
  const medley = () =>
    positioned([note("n1", "a"), song("a", "m"), song("b", "m"), song("c", "m"), note("n2", "c", "after"), song("d")]);

  it("leaving the first member: the note stays before the medley, the song goes after the block", () => {
    expect(order(leaveMedley(medley(), 1).items)).toEqual(["n1>b", "b@m", "c@m", "c<n2", "a", "d"]);
  });

  it("leaving the last member: the after-note stays with the medley", () => {
    expect(order(leaveMedley(medley(), 3).items)).toEqual(["n1>a", "a@m", "b@m", "b<n2", "c", "d"]);
  });

  it("moving a member across an edge re-anchors the edge notes", () => {
    expect(order(moveWithinMedley(medley(), 1, "down"))).toEqual(["n1>b", "b@m", "a@m", "c@m", "c<n2", "d"]);
    expect(order(moveWithinMedley(medley(), 3, "up"))).toEqual(["n1>a", "a@m", "c@m", "b@m", "b<n2", "d"]);
  });

  it("ungrouping keeps the notes on the edge songs", () => {
    expect(order(ungroupMedley(medley(), "m"))).toEqual(["n1>a", "a", "b", "c", "c<n2", "d"]);
  });

  it("the medley block moves with its notes", () => {
    expect(order(moveGroupTo(medley(), medleySortableId("m"), "down"))).toEqual(["d", "n1>a", "a@m", "b@m", "c@m", "c<n2"]);
  });
});

describe("regroupAttachedNotes (Optimize order)", () => {
  it("pulls each note next to its song, on its side", () => {
    const rebuilt = positioned([song("c"), song("b"), song("a"), note("drop", "b"), note("std", "b", "after"), note("free")]);
    expect(order(regroupAttachedNotes(rebuilt))).toEqual(["c", "drop>b", "b", "b<std", "a", "free"]);
    const done = regroupAttachedNotes(rebuilt);
    expect(regroupAttachedNotes(done)).toBe(done);
  });

  it("sends a medley's notes to its edges after the model reordered its members", () => {
    const rebuilt = positioned([song("b", "m"), song("x"), song("a", "m"), note("n1", "a"), note("n2", "b", "after")]);
    expect(order(regroupAttachedNotes(regroupMedleys(rebuilt)))).toEqual(["n1>b", "b@m", "a@m", "a<n2", "x"]);
  });

  it("leaves notes whose song is gone where they are", () => {
    const items = positioned([song("a"), note("n", "zz")]);
    expect(regroupAttachedNotes(items)).toBe(items);
  });
});

describe("library deletion (withoutMissingSongs / removeSongsWithNotes)", () => {
  it("drops the deleted song's notes and keeps free notes", () => {
    const items = positioned([note("free"), ...dropD()]);
    expect(order(withoutMissingSongs(items, (id) => id !== "b"))).toEqual(["free", "a", "c"]);
    expect(withoutMissingSongs(items, () => true)).toBe(items);
    expect(removeSongsWithNotes(items, new Set(["zz"]))).toBe(items);
  });
});

describe("Play next with attached notes", () => {
  it("the current block includes its notes, from any of its items", () => {
    expect([groupStart(dropD(), 1), groupEnd(dropD(), 1)]).toEqual([1, 3]);
    expect([groupStart(dropD(), 2), groupEnd(dropD(), 2)]).toEqual([1, 3]);
  });

  it("moving a later song carries its notes", () => {
    const items = positioned([song("x"), ...dropD()]);
    const op = playNextOp(items, 0, "b");
    expect(op).toEqual({ type: "move", songId: "b", afterKeys: ["x"] });
    if (op?.type !== "move") return;
    expect(order(applyPlayNextOp(items, op))).toEqual(["x", "drop>b", "b", "b<std", "a", "c"]);
  });

  it("a pick made on the song lands after its after-note", () => {
    const op = playNextOp(dropD(), 2, "c");
    // c already follows b's block: nothing to write.
    expect(op).toBeNull();
    const inserted = applyPlayNextOp(dropD(), {
      type: "insert",
      songId: "z",
      afterKeys: ["b", "drop", "a"],
      live: { kind: "added", added_at: "2026-12-06T00:00:00Z" },
    });
    expect(order(inserted)).toEqual(["a", "drop>b", "b", "b<std", "z", "c"]);
  });

  it("a pick made on the before-note does not split it from its song", () => {
    const inserted = applyPlayNextOp(dropD(), {
      type: "insert",
      songId: "z",
      afterKeys: ["drop", "a"],
      live: { kind: "added", added_at: "2026-12-06T00:00:00Z" },
    });
    expect(order(inserted)).toEqual(["a", "drop>b", "b", "b<std", "z", "c"]);
  });
});

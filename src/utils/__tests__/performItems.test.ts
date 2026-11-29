import { describe, expect, it } from "vitest";
import { indexAfterItemsChange } from "../performItems";
import type { SetlistItem } from "../../services/setlistsService";

const s = (songId: string, position = 0): SetlistItem => ({ type: "song", song_id: songId, position });
const brk = (id: string, position = 0): SetlistItem => ({ type: "break", id, label: "Break", position });

const before = [s("a"), brk("b1"), s("c"), s("d"), s("e")];

describe("indexAfterItemsChange (§8.2: keep the current item by identity)", () => {
  it("follows the current song when rows are reordered", () => {
    // On "d" (index 3); a bandmate moves it to the top.
    expect(indexAfterItemsChange(before, 3, [s("d"), s("a"), brk("b1"), s("c"), s("e")])).toBe(0);
  });

  it("follows a special item by its id", () => {
    expect(indexAfterItemsChange(before, 1, [s("a"), s("c"), brk("b1"), s("d"), s("e")])).toBe(2);
  });

  it("current item removed → the next remaining item, not the start", () => {
    // On "c" (index 2); "c" is removed: "d" moved up into its slot.
    expect(indexAfterItemsChange(before, 2, [s("a"), brk("b1"), s("d"), s("e")])).toBe(2);
  });

  it("current and following items removed → the nearest preceding one", () => {
    expect(indexAfterItemsChange(before, 3, [s("a"), brk("b1"), s("c")])).toBe(2);
  });

  it("everything replaced → clamped, never beyond the end", () => {
    expect(indexAfterItemsChange(before, 4, [s("x"), s("y")])).toBe(1);
    expect(indexAfterItemsChange(before, 2, [])).toBe(0);
  });

  it("unchanged items → same index", () => {
    expect(indexAfterItemsChange(before, 4, [...before])).toBe(4);
  });
});

describe("indexAfterItemsChange with medleys (setlist-medleys AC6)", () => {
  const m = (songId: string, medleyId: string): SetlistItem => ({ type: "song", song_id: songId, position: 0, medley: { id: medleyId } });

  it("grouping or ungrouping songs mid-show keeps the current song and its flat index", () => {
    const grouped = [s("a"), brk("b1"), m("c", "x"), m("d", "x"), s("e")];
    expect(indexAfterItemsChange(before, 3, grouped)).toBe(3);
    expect(indexAfterItemsChange(grouped, 3, before)).toBe(3);
  });

  it("follows a medley member when the whole block moves", () => {
    const grouped = [s("a"), brk("b1"), m("c", "x"), m("d", "x"), s("e")];
    const moved = [m("c", "x"), m("d", "x"), s("a"), brk("b1"), s("e")];
    expect(indexAfterItemsChange(grouped, 3, moved)).toBe(1);
  });
});

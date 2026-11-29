import { describe, expect, it } from "vitest";
import { normalizeMedleys, normalizeSetlistItems, type SetlistItem } from "../setlistsService";

const song = (id: string, medley?: { id: string; label?: string }): SetlistItem =>
  medley ? { type: "song", song_id: id, position: 0, medley } : { type: "song", song_id: id, position: 0 };

const medleyOf = (items: SetlistItem[]) =>
  items.map((item) => (item.type === "song" ? `${item.song_id}:${item.medley?.id ?? "-"}:${item.medley?.label ?? ""}` : item.type));

describe("normalizeMedleys", () => {
  it("returns the same array when there is nothing to fix", () => {
    const plain = [song("a"), song("b")];
    expect(normalizeMedleys(plain)).toBe(plain);
    const grouped = [song("a", { id: "m", label: "X" }), song("b", { id: "m", label: "X" }), song("c")];
    expect(normalizeMedleys(grouped)).toBe(grouped);
  });

  it("keeps the first contiguous run and strips members after a gap", () => {
    const items = [song("a", { id: "m" }), song("b", { id: "m" }), song("c"), song("d", { id: "m" })];
    expect(medleyOf(normalizeMedleys(items))).toEqual(["a:m:", "b:m:", "c:-:", "d:-:"]);
  });

  it("dissolves a medley with one member, also across a special item", () => {
    const items: SetlistItem[] = [
      song("a", { id: "m" }),
      { type: "break", id: "brk", label: "Break", position: 1 },
      song("b", { id: "m" }),
    ];
    expect(medleyOf(normalizeMedleys(items))).toEqual(["a:-:", "break", "b:-:"]);
  });

  it("copies the first member's label to every member and drops blank labels", () => {
    const items = [song("a", { id: "m", label: " Beatles " }), song("b", { id: "m", label: "Other" }), song("c", { id: "m" })];
    expect(medleyOf(normalizeMedleys(items))).toEqual(["a:m:Beatles", "b:m:Beatles", "c:m:Beatles"]);
    const blank = [song("a", { id: "n", label: "  " }), song("b", { id: "n", label: "x" })];
    expect(normalizeMedleys(blank).map((item) => (item.type === "song" ? item.medley : null))).toEqual([{ id: "n" }, { id: "n" }]);
  });

  it("is idempotent and never moves an item", () => {
    const items = [song("a", { id: "m", label: "L" }), song("b"), song("c", { id: "m" }), song("d", { id: "m" })];
    const once = normalizeMedleys(items);
    expect(normalizeMedleys(once)).toBe(once);
    expect(once.map((item) => (item.type === "song" ? item.song_id : ""))).toEqual(["a", "b", "c", "d"]);
  });

  it("tells two medleys back to back apart", () => {
    const items = [song("a", { id: "m" }), song("b", { id: "m" }), song("c", { id: "n" }), song("d", { id: "n" })];
    expect(normalizeMedleys(items)).toBe(items);
  });

  it("runs on read through normalizeSetlistItems", () => {
    const items = [song("a", { id: "m" }), song("b")];
    expect(medleyOf(normalizeSetlistItems(items))).toEqual(["a:-:", "b:-:"]);
  });
});

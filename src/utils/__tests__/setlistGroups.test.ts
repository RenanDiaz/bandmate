import { describe, expect, it } from "vitest";
import type { SetlistItem } from "../../services/setlistsService";
import type { Song } from "../../services/songsService";
import {
  appendMedley,
  canJoinWithNext,
  canMoveGroup,
  groupIndexOf,
  groupSetlistItems,
  indexOfSortableId,
  joinWithNext,
  leaveMedley,
  medleyDuration,
  medleyPosition,
  medleySortableId,
  medleyTitle,
  moveGroup,
  moveGroupTo,
  moveMedley,
  moveWithinMedley,
  regroupMedleys,
  removeMedley,
  renameMedley,
  ungroupMedley,
  type SetlistMedleyGroup,
} from "../setlistGroups";

const song = (id: string, medley?: string, label?: string): SetlistItem => ({
  type: "song",
  song_id: id,
  position: 0,
  ...(medley ? { medley: label ? { id: medley, label } : { id: medley } } : {}),
});
const section = (id: string): SetlistItem => ({ type: "section", id, label: id, position: 0 });

const order = (items: SetlistItem[]) =>
  items.map((item) => (item.type === "song" ? (item.medley ? `${item.song_id}@${item.medley.id}` : item.song_id) : item.id));

const songs = new Map<string, Song>(
  ["a", "b", "c", "d"].map((id, i) => [id, { id, title: id.toUpperCase(), duration: 60 * (i + 1) } as Song])
);
const t = (key: string, options?: Record<string, unknown>) => `${key}|${JSON.stringify(options ?? {})}`;

describe("groupSetlistItems", () => {
  it("folds consecutive members, keeps flat indexes", () => {
    const groups = groupSetlistItems([section("s"), song("a"), song("b", "m"), song("c", "m"), song("d")]);
    expect(groups.map((g) => (g.kind === "medley" ? `M${g.firstIndex}:${g.members.length}` : `I${g.index}`))).toEqual([
      "I0",
      "I1",
      "M2:2",
      "I4",
    ]);
  });

  it("tells two medleys back to back apart, and handles one at the end", () => {
    const groups = groupSetlistItems([song("a", "m"), song("b", "m"), song("c", "n"), song("d", "n")]);
    expect(groups.map((g) => (g.kind === "medley" ? g.id : "item"))).toEqual(["m", "n"]);
  });
});

describe("titles, position and duration", () => {
  const group = groupSetlistItems([song("a", "m"), song("x", "m"), song("c", "m")])[0] as SetlistMedleyGroup;

  it("names an unnamed medley by its titles, skipping missing songs", () => {
    expect(medleyTitle(group, songs, t)).toBe("A → C");
  });

  it("uses the label when there is one", () => {
    const named = { ...group, label: "Beatles" };
    expect(medleyTitle(named, songs, t)).toBe('setlists.medley.named|{"label":"Beatles"}');
  });

  it("gives the 1-based position inside the medley", () => {
    const items = [song("z"), song("a", "m", "L"), song("b", "m", "L"), song("c", "m", "L")];
    expect(medleyPosition(items, 2)).toEqual({ position: 2, size: 3, label: "L" });
    expect(medleyPosition(items, 0)).toBeUndefined();
  });

  it("sums member durations, missing as 0", () => {
    expect(medleyDuration(group.members, songs)).toBe(60 + 180);
  });
});

describe("joinWithNext", () => {
  it("creates a medley from two plain songs", () => {
    const result = joinWithNext([song("a"), song("b"), song("c")], 0);
    expect(result.created).toBe(true);
    expect(order(result.items)).toEqual([`a@${result.medleyId}`, `b@${result.medleyId}`, "c"]);
  });

  it("extends from the last member and joins a plain song to the next medley", () => {
    expect(order(joinWithNext([song("a", "m"), song("b", "m"), song("c")], 1).items)).toEqual(["a@m", "b@m", "c@m"]);
    expect(order(joinWithNext([song("a"), song("b", "m"), song("c", "m")], 0).items)).toEqual(["a@m", "b@m", "c@m"]);
  });

  it("merges two medleys, the first one's id and label winning", () => {
    const result = joinWithNext([song("a", "m", "First"), song("b", "m", "First"), song("c", "n", "Second"), song("d", "n", "Second")], 1);
    expect(order(result.items)).toEqual(["a@m", "b@m", "c@m", "d@m"]);
    expect(result.items.every((item) => item.type === "song" && item.medley?.label === "First")).toBe(true);
    expect(result.created).toBe(false);
  });

  it("is refused before a special item, at the end and on a non-last member", () => {
    const items = [song("a", "m"), song("b", "m"), section("s"), song("c")];
    expect(canJoinWithNext(items, 0)).toBe(false);
    expect(canJoinWithNext(items, 1)).toBe(false);
    expect(canJoinWithNext(items, 3)).toBe(false);
    expect(joinWithNext(items, 0).items).toBe(items);
  });
});

describe("leaveMedley", () => {
  it("moves a middle member right after the medley", () => {
    const result = leaveMedley([song("a", "m"), song("b", "m"), song("c", "m"), song("d")], 1);
    expect(result.dissolved).toBe(false);
    expect(order(result.items)).toEqual(["a@m", "c@m", "b", "d"]);
    expect(result.items.map((item) => item.position)).toEqual([0, 1, 2, 3]);
  });

  it("dissolves a two-song medley in place", () => {
    const result = leaveMedley([song("a", "m"), song("b", "m")], 0);
    expect(result.dissolved).toBe(true);
    expect(order(result.items)).toEqual(["a", "b"]);
  });
});

describe("append, ungroup, rename, remove", () => {
  it("appends a new medley in selection order, skipping songs already present", () => {
    const result = appendMedley([song("a")], ["c", "a", "b"], "Mix");
    expect(order(result.items)).toEqual(["a", `c@${result.medleyId}`, `b@${result.medleyId}`]);
    expect(appendMedley([song("a")], ["a", "b"]).medleyId).toBeNull();
  });

  it("ungroups, renames and removes", () => {
    const items = [song("a", "m", "Old"), song("b", "m", "Old"), song("c")];
    expect(order(ungroupMedley(items, "m"))).toEqual(["a", "b", "c"]);
    expect(renameMedley(items, "m", " New ").map((item) => (item.type === "song" ? item.medley?.label : null))).toEqual([
      "New",
      "New",
      undefined,
    ]);
    expect(renameMedley(items, "m", "").every((item) => item.type !== "song" || !item.medley?.label)).toBe(true);
    expect(order(removeMedley(items, "m"))).toEqual(["c"]);
    expect(ungroupMedley(items, "zzz")).toBe(items);
  });
});

describe("block moves", () => {
  const items = [section("s"), song("a"), song("b", "m"), song("c", "m"), song("d")];

  it("moves a medley as one block with the menu targets", () => {
    expect(order(moveMedley(items, "m", "up"))).toEqual(["s", "b@m", "c@m", "a", "d"]);
    expect(order(moveMedley(items, "m", "bottom"))).toEqual(["s", "a", "d", "b@m", "c@m"]);
  });

  it("never drops a plain song inside a medley", () => {
    expect(order(moveGroupTo(items, "d", "up"))).toEqual(["s", "a", "d", "b@m", "c@m"]);
    expect(order(moveGroupTo(items, "a", "down"))).toEqual(["s", "b@m", "c@m", "a", "d"]);
  });

  it("drags among groups", () => {
    expect(order(moveGroup(items, medleySortableId("m"), "s"))).toEqual(["b@m", "c@m", "s", "a", "d"]);
    expect(order(moveGroup(items, "s", medleySortableId("m")))).toEqual(["a", "b@m", "c@m", "s", "d"]);
  });

  it("bounds the menu by groups", () => {
    expect(canMoveGroup(items, "d", "down")).toBe(false);
    expect(canMoveGroup(items, medleySortableId("m"), "down")).toBe(true);
    expect(groupIndexOf(items, 3)).toEqual({ groupIndex: 2, groupCount: 4 });
  });

  it("maps a sortable id to a flat index", () => {
    expect(indexOfSortableId(items, medleySortableId("m"))).toBe(2);
    expect(indexOfSortableId(items, "d")).toBe(4);
    expect(indexOfSortableId(items, "nope")).toBe(-1);
  });

  it("moves a member inside its medley only", () => {
    expect(order(moveWithinMedley(items, 3, "up"))).toEqual(["s", "a", "c@m", "b@m", "d"]);
    expect(moveWithinMedley(items, 2, "up")).toBe(items);
    expect(moveWithinMedley(items, 1, "down")).toBe(items);
  });
});

describe("regroupMedleys", () => {
  it("pulls members behind the first, in their relative order; specials keep their order", () => {
    const shuffled = [song("c", "m"), section("s"), song("a"), song("b", "m"), song("d", "m")];
    expect(order(regroupMedleys(shuffled))).toEqual(["c@m", "b@m", "d@m", "s", "a"]);
  });

  it("returns the same array when already grouped", () => {
    const items = [song("a", "m"), song("b", "m"), song("c")];
    expect(regroupMedleys(items)).toBe(items);
  });
});

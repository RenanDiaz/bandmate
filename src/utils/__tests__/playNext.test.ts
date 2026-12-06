import { describe, expect, it } from "vitest";
import type { SetlistItem } from "../../services/setlistsService";
import {
  applyPlayNextOp,
  foldSearch,
  groupEnd,
  groupStart,
  keepAsPlanned,
  liveAdditions,
  otherBandGroups,
  playNextGroups,
  playNextOp,
  withoutLiveAdditions,
} from "../playNext";

const NOW = new Date("2026-12-06T22:00:00.000Z");

const song = (id: string, position: number, extra: Partial<SetlistItem> = {}): SetlistItem =>
  ({ type: "song", song_id: id, position, ...extra }) as SetlistItem;
const brk = (id: string, position: number): SetlistItem => ({ type: "break", id, label: "Break", position });
const medley = (id: string, position: number, medleyId: string): SetlistItem =>
  ({ type: "song", song_id: id, position, medley: { id: medleyId } }) as SetlistItem;

const ids = (items: SetlistItem[]) => items.map((item) => (item.type === "song" ? item.song_id : item.id));

/** a, b, [c d], e */
const BASE: SetlistItem[] = [song("a", 0), song("b", 1), medley("c", 2, "m"), medley("d", 3, "m"), song("e", 4)];

describe("groupStart / groupEnd", () => {
  it("spans a medley and is the item itself otherwise", () => {
    expect([groupStart(BASE, 3), groupEnd(BASE, 2)]).toEqual([2, 3]);
    expect([groupStart(BASE, 1), groupEnd(BASE, 1)]).toEqual([1, 1]);
  });
});

describe("playNextOp", () => {
  it("moves a later setlist song right after the current one", () => {
    const op = playNextOp(BASE, 0, "e", NOW);
    expect(op).toEqual({ type: "move", songId: "e", afterKeys: ["a"] });
    expect(ids(applyPlayNextOp(BASE, op as never))).toEqual(["a", "e", "b", "c", "d"]);
  });

  it("returns null for the current song, the song already next and the rest of the current medley", () => {
    expect(playNextOp(BASE, 0, "a", NOW)).toBeNull();
    expect(playNextOp(BASE, 0, "b", NOW)).toBeNull();
    expect(playNextOp(BASE, 2, "d", NOW)).toBeNull();
    // The medley is next after b: picking either member keeps it there.
    expect(playNextOp(BASE, 1, "d", NOW)).toBeNull();
  });

  it("jumps back to a song already played", () => {
    expect(playNextOp(BASE, 4, "b", NOW)).toEqual({ type: "jump", index: 1 });
  });

  it("anchors after the whole current medley and moves a medley as one block", () => {
    const withF = [...BASE, song("f", 5)];
    const op = playNextOp(withF, 2, "f", NOW);
    expect(op).toEqual({ type: "move", songId: "f", afterKeys: ["d", "c", "b", "a"] });
    expect(ids(applyPlayNextOp(withF, op as never))).toEqual(["a", "b", "c", "d", "f", "e"]);
    expect(playNextOp(BASE, 2, "e", NOW)).toBeNull();
    const moved = playNextOp(BASE, 0, "d", NOW);
    expect(ids(applyPlayNextOp(BASE, moved as never))).toEqual(["a", "c", "d", "b", "e"]);
  });

  it("inserts a library song as added mid-show and as encore at the end", () => {
    const mid = playNextOp(BASE, 1, "x", NOW);
    expect(mid).toEqual({
      type: "insert",
      songId: "x",
      afterKeys: ["b", "a"],
      live: { kind: "added", added_at: NOW.toISOString() },
    });
    const next = applyPlayNextOp(BASE, mid as never);
    expect(ids(next)).toEqual(["a", "b", "x", "c", "d", "e"]);
    expect(next.map((item) => item.position)).toEqual([0, 1, 2, 3, 4, 5]);

    const end = playNextOp(BASE, 4, "x", NOW);
    expect(end?.type === "insert" && end.live.kind).toBe("encore");
    expect(ids(applyPlayNextOp(BASE, end as never))).toEqual(["a", "b", "c", "d", "e", "x"]);
  });

  it("a song picked after an encore is an encore too", () => {
    const items = [song("a", 0), song("x", 1, { live: { kind: "encore", added_at: "t" } } as never), song("b", 2)];
    const op = playNextOp(items, 1, "y", NOW);
    expect(op?.type === "insert" && op.live.kind).toBe("encore");
  });

  it("a break as current item anchors on the break", () => {
    const items = [song("a", 0), brk("p", 1), song("b", 2), song("c", 3)];
    expect(ids(applyPlayNextOp(items, playNextOp(items, 1, "c", NOW) as never))).toEqual(["a", "p", "c", "b"]);
  });
});

describe("applyPlayNextOp on a re-read setlist", () => {
  it("is idempotent: an op already applied returns the same array", () => {
    const op = playNextOp(BASE, 0, "x", NOW);
    const once = applyPlayNextOp(BASE, op as never);
    expect(applyPlayNextOp(once, op as never)).toBe(once);
    const move = playNextOp(BASE, 0, "e", NOW);
    const moved = applyPlayNextOp(BASE, move as never);
    expect(applyPlayNextOp(moved, move as never)).toBe(moved);
  });

  it("falls back to the nearest earlier key when the anchor is gone", () => {
    const op = playNextOp(BASE, 1, "x", NOW);
    const reread = BASE.filter((item) => item.type !== "song" || item.song_id !== "b");
    expect(ids(applyPlayNextOp(reread, op as never))).toEqual(["a", "x", "c", "d", "e"]);
  });

  it("an insert whose song another device already added moves it and keeps that item", () => {
    const op = playNextOp(BASE, 0, "x", NOW);
    const other = [...BASE, song("x", 5, { live: { kind: "encore", added_at: "other" } } as never)];
    const next = applyPlayNextOp(other, op as never);
    expect(ids(next)).toEqual(["a", "x", "b", "c", "d", "e"]);
    expect((next[1] as { live?: { added_at: string } }).live?.added_at).toBe("other");
  });

  it("a move whose song was removed meanwhile becomes an unmarked insert", () => {
    const op = playNextOp(BASE, 0, "e", NOW);
    const reread = BASE.slice(0, 4);
    const next = applyPlayNextOp(reread, op as never);
    expect(ids(next)).toEqual(["a", "e", "b", "c", "d"]);
    expect("live" in next[1]).toBe(false);
  });
});

describe("playNextGroups", () => {
  const songsById = Object.fromEntries(
    ["a", "b", "c", "d", "e", "x", "y"].map((id) => [id, { id, title: `Canción ${id.toUpperCase()}`, artist: id === "e" ? "Café Tacvba" : "Band" }])
  );
  const library = Object.values(songsById);

  it("splits the setlist around the current group and lists the rest of the library", () => {
    const groups = playNextGroups(BASE, 2, songsById, library, "");
    expect(groups.played.map((c) => c.song.id)).toEqual(["a", "b"]);
    expect(groups.remaining.map((c) => [c.song.id, c.index])).toEqual([["e", 4]]);
    expect(groups.library.map((c) => c.song.id)).toEqual(["x", "y"]);
  });

  it("filters on title or artist, without accents or case", () => {
    const groups = playNextGroups(BASE, 0, songsById, library, "cafe");
    expect(groups.remaining.map((c) => c.song.id)).toEqual(["e"]);
    expect(groups.library).toEqual([]);
    expect(playNextGroups(BASE, 0, songsById, library, "CANCION X").library.map((c) => c.song.id)).toEqual(["x"]);
  });

  it("lists a medley as one candidate at its first item, remaining or played", () => {
    const ahead = playNextGroups(BASE, 0, songsById, library, "");
    expect(ahead.remaining.map((c) => [c.song.id, c.index])).toEqual([["b", 1], ["c", 2], ["e", 4]]);
    expect(ahead.remaining[1].medley).toEqual({ id: "m", label: undefined, songs: [songsById.c, songsById.d] });
    expect(ahead.library.map((c) => c.song.id)).toEqual(["x", "y"]);
    const behind = playNextGroups(BASE, 4, songsById, library, "");
    expect(behind.played.map((c) => [c.song.id, c.index, c.medley?.songs.length])).toEqual([
      ["a", 0, undefined],
      ["b", 1, undefined],
      ["c", 2, 2],
    ]);
  });

  it("matches a medley by its label or any member, and keeps every member in the row", () => {
    const labelled = BASE.map((item) =>
      item.type === "song" && item.medley ? ({ ...item, medley: { id: "m", label: "Éxitos" } } as SetlistItem) : item
    );
    const byMember = playNextGroups(labelled, 0, songsById, library, "cancion d");
    expect(byMember.remaining.map((c) => c.medley?.songs.map((song) => song.id))).toEqual([["c", "d"]]);
    expect(byMember.remaining[0].medley?.label).toBe("Éxitos");
    expect(playNextGroups(labelled, 0, songsById, library, "exitos").remaining.map((c) => c.song.id)).toEqual(["c"]);
    expect(playNextGroups(labelled, 0, songsById, library, "cafe").remaining.map((c) => c.song.id)).toEqual(["e"]);
  });

  it("skips a medley member whose song didn't load, and the medley being played", () => {
    const withoutC = Object.fromEntries(Object.entries(songsById).filter(([id]) => id !== "c"));
    expect(playNextGroups(BASE, 0, withoutC, library, "").remaining[1].medley?.songs.map((song) => song.id)).toEqual(["d"]);
    expect(playNextGroups(BASE, 3, songsById, library, "").remaining.map((c) => c.song.id)).toEqual(["e"]);
  });

  it("foldSearch drops accents and case", () => {
    expect(foldSearch("  Canción ")).toBe("cancion");
  });
});

describe("otherBandGroups (Phase 2, AC11)", () => {
  const bands = [
    { id: 9, name: "A band", color: "red" },
    { id: 3, name: "B band", color: "blue" },
    { id: 4, name: "C band", color: "green" },
  ];
  const songs = [
    { id: "1", band_id: 3, title: "Zamba" },
    { id: "2", band_id: 3, title: "Bésame mucho", artist: "Velázquez" },
    { id: "3", band_id: 9, title: "Clandestino" },
  ];

  it("groups by band in the given order, each by title, and drops empty bands", () => {
    const groups = otherBandGroups(songs, bands, "");
    expect(groups.map((g) => g.band.id)).toEqual([9, 3]);
    expect(groups[1].songs.map((c) => c.song.title)).toEqual(["Bésame mucho", "Zamba"]);
  });

  it("filters by title or artist, ignoring accents", () => {
    expect(otherBandGroups(songs, bands, "besame").map((g) => g.songs.map((c) => c.song.id))).toEqual([["2"]]);
    expect(otherBandGroups(songs, bands, "velaz")[0].songs[0].song.id).toBe("2");
    expect(otherBandGroups(songs, bands, "nothing")).toEqual([]);
  });
});

describe("after the show (Phase 3, AC15)", () => {
  const added = { kind: "added" as const, added_at: "2026-12-06T22:00:00Z" };
  const encore = { kind: "encore" as const, added_at: "2026-12-06T23:00:00Z" };
  const ITEMS2: SetlistItem[] = [
    song("a", 0),
    song("x", 1, { live: added }),
    medley("b", 2, "m"),
    { type: "song", song_id: "y", position: 3, medley: { id: "m" }, live: added } as SetlistItem,
    brk("br", 4),
    song("z", 5, { live: encore }),
  ];

  it("liveAdditions lists the marked songs", () => {
    expect(liveAdditions(ITEMS2).map((item) => item.song_id)).toEqual(["x", "y", "z"]);
  });

  it("withoutLiveAdditions removes only them, renumbers and dissolves a medley left with one member", () => {
    const kept = withoutLiveAdditions(ITEMS2);
    expect(ids(kept)).toEqual(["a", "b", "br"]);
    expect(kept.map((item) => item.position)).toEqual([0, 1, 2]);
    expect((kept[1] as { medley?: unknown }).medley).toBeUndefined();
    expect(withoutLiveAdditions(BASE)).toBe(BASE);
  });

  it("keepAsPlanned clears one song's mark and nothing else", () => {
    const next = keepAsPlanned(ITEMS2, "z");
    expect((next[5] as { live?: unknown }).live).toBeUndefined();
    expect(next[1]).toBe(ITEMS2[1]);
    expect(keepAsPlanned(ITEMS2, "a")).toBe(ITEMS2);
  });
});

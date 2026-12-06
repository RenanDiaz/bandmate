import { describe, expect, it, vi } from "vitest";
import type { Setlist, SetlistItem } from "../../services/setlistsService";
import type { Song } from "../../services/songsService";
import { playNextOp, type PlayNextWriteOp } from "../../utils/playNext";
import type { PerformanceRows } from "../performanceDataSource";
import { PlayNextController, type PlayNextControllerDeps } from "../playNextController";

class Conflict extends Error {}

const item = (id: string, position: number): SetlistItem => ({ type: "song", song_id: id, position });
const songRow = (id: string): Song => ({ id, title: id.toUpperCase(), band_id: 7, user_id: "u", created_at: "" }) as Song;

function setlistRow(ids: string[], updatedAt = "v1"): Setlist {
  return {
    id: "s1",
    band_id: 7,
    user_id: "u",
    name: "Gig",
    songs: ids.map(item),
    created_at: "",
    updated_at: updatedAt,
  };
}

function rowsOf(setlist: Setlist): PerformanceRows {
  return {
    setlist,
    songsById: Object.fromEntries(setlist.songs.map((s) => [(s as { song_id: string }).song_id, songRow((s as { song_id: string }).song_id)])),
    sheetMusicBySongId: {},
    preferredSheetMusicIds: {},
    preferredInstrument: null,
  };
}

const order = (rows: PerformanceRows) =>
  [...rows.setlist.songs].sort((a, b) => a.position - b.position).map((s) => (s as { song_id: string }).song_id);

function setup(overrides: Partial<PlayNextControllerDeps> = {}) {
  let base = setlistRow(["a", "b", "c"]);
  let version = 1;
  const deps: PlayNextControllerDeps = {
    getBaseSetlist: () => base,
    write: vi.fn(async (_b: Setlist, items: SetlistItem[]) => ({ ...base, songs: items, updated_at: `v${++version}` })),
    isConflict: (e) => e instanceof Conflict,
    reread: vi.fn(async () => base),
    commit: vi.fn((saved: Setlist) => {
      base = saved;
    }),
    loadSheetMusic: vi.fn(async () => []),
    ...overrides,
  };
  const controller = new PlayNextController(deps);
  return {
    controller,
    deps,
    getBase: () => base,
    setBase: (next: Setlist) => {
      base = next;
    },
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("PlayNextController", () => {
  it("shows a pick at once, writes it against the read updated_at and commits it", async () => {
    const { controller, deps, getBase } = setup();
    const op = playNextOp(getBase().songs, 0, "x") as PlayNextWriteOp;
    controller.pick(op, songRow("x"));

    const shown = controller.overlay(rowsOf(getBase()));
    expect(order(shown)).toEqual(["a", "x", "b", "c"]);
    expect(shown.songsById.x.title).toBe("X");
    expect(controller.getStatus()).toBe("saving");

    await flush();
    expect(deps.write).toHaveBeenCalledWith(expect.objectContaining({ updated_at: "v1" }), expect.any(Array));
    expect(deps.commit).toHaveBeenCalledTimes(1);
    expect(controller.getStatus()).toBe("idle");
    expect(controller.getPendingCount()).toBe(0);
    // Saved: the base has it, the overlay adds nothing but the song row.
    expect(order(controller.overlay(rowsOf(getBase())))).toEqual(["a", "x", "b", "c"]);
  });

  it("keeps the overlay identical for the same rows and version", () => {
    const { controller, getBase } = setup();
    const rows = rowsOf(getBase());
    expect(controller.overlay(rows)).toBe(rows);
    controller.pick(playNextOp(getBase().songs, 0, "c") as PlayNextWriteOp);
    expect(controller.overlay(rows)).toBe(controller.overlay(rows));
  });

  it("writes two quick picks in order, the second on top of the first", async () => {
    const { controller, deps, getBase } = setup();
    controller.pick(playNextOp(getBase().songs, 0, "x") as PlayNextWriteOp, songRow("x"));
    const afterFirst = controller.overlay(rowsOf(getBase())).setlist.songs;
    controller.pick(playNextOp(afterFirst, 1, "y") as PlayNextWriteOp, songRow("y"));
    expect(order(controller.overlay(rowsOf(getBase())))).toEqual(["a", "x", "y", "b", "c"]);
    await flush();
    await flush();
    expect(deps.write).toHaveBeenCalledTimes(2);
    expect(order(rowsOf(getBase()))).toEqual(["a", "x", "y", "b", "c"]);
    expect(getBase().updated_at).toBe("v3");
  });

  it("on a conflict re-reads, re-applies the op on the fresh setlist and retries once", async () => {
    const fresh = setlistRow(["a", "b", "c", "z"], "v9");
    let calls = 0;
    const { controller, deps, getBase } = setup({
      write: vi.fn(async (b: Setlist, items: SetlistItem[]) => {
        calls += 1;
        if (calls === 1) throw new Conflict();
        return { ...b, songs: items, updated_at: "v10" };
      }),
      reread: vi.fn(async () => fresh),
    });
    controller.pick(playNextOp(getBase().songs, 0, "x") as PlayNextWriteOp, songRow("x"));
    await flush();
    await flush();
    expect(deps.reread).toHaveBeenCalledWith("s1");
    expect(deps.write).toHaveBeenLastCalledWith(expect.objectContaining({ updated_at: "v9" }), expect.any(Array));
    expect(order(rowsOf(getBase()))).toEqual(["a", "x", "b", "c", "z"]);
    expect(controller.getStatus()).toBe("idle");
  });

  it("a failed write keeps the pick on this device; retry saves it", async () => {
    let fail = true;
    const { controller, deps, getBase } = setup({
      write: vi.fn(async (b: Setlist, items: SetlistItem[]) => {
        if (fail) throw new Error("network");
        return { ...b, songs: items, updated_at: "v2" };
      }),
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    controller.pick(playNextOp(getBase().songs, 0, "c") as PlayNextWriteOp);
    await flush();
    expect(controller.getStatus()).toBe("failed");
    expect(controller.getPendingCount()).toBe(1);
    expect(order(controller.overlay(rowsOf(getBase())))).toEqual(["a", "c", "b"]);
    expect(deps.commit).not.toHaveBeenCalled();

    fail = false;
    controller.retry();
    await flush();
    expect(controller.getStatus()).toBe("idle");
    expect(order(rowsOf(getBase()))).toEqual(["a", "c", "b"]);
    warn.mockRestore();
  });

  it("a second conflict is a failure", async () => {
    const { controller, deps, getBase } = setup({
      write: vi.fn(async () => {
        throw new Conflict();
      }),
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    controller.pick(playNextOp(getBase().songs, 0, "c") as PlayNextWriteOp);
    await flush();
    await flush();
    expect(deps.write).toHaveBeenCalledTimes(2);
    expect(controller.getStatus()).toBe("failed");
    warn.mockRestore();
  });

  it("skips the write when the re-read setlist already has the pick", async () => {
    const { controller, deps, getBase, setBase } = setup();
    const op = playNextOp(getBase().songs, 0, "c") as PlayNextWriteOp;
    setBase(setlistRow(["a", "c", "b"], "v5"));
    controller.pick(op);
    await flush();
    expect(deps.write).not.toHaveBeenCalled();
    expect(deps.commit).toHaveBeenCalledWith(expect.objectContaining({ updated_at: "v5" }));
  });

  it("adds the inserted song's sheet music once it loads", async () => {
    const sm = { id: "pdf", song_id: "x" };
    const { controller, getBase } = setup({ loadSheetMusic: vi.fn(async () => [sm as never]) });
    controller.pick(playNextOp(getBase().songs, 2, "x") as PlayNextWriteOp, songRow("x"));
    await flush();
    expect(controller.overlay(rowsOf(getBase())).sheetMusicBySongId.x).toEqual([sm]);
  });

  it("reloadSheetMusic shows PDFs that arrived after the rows read the song (copy from another band)", async () => {
    const pdf = { id: "pdf", song_id: "x" } as never;
    const loadSheetMusic = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([pdf]);
    const { controller, getBase } = setup({ loadSheetMusic });
    controller.pick(playNextOp(getBase().songs, 2, "x") as PlayNextWriteOp, songRow("x"));
    await flush();
    // The session's rows now carry the song with no PDF (read before the copy landed).
    const rows = { ...rowsOf(getBase()), sheetMusicBySongId: { x: [] } };
    expect(controller.overlay(rows).sheetMusicBySongId.x).toEqual([]);
    controller.reloadSheetMusic("x");
    await flush();
    expect(controller.overlay(rows).sheetMusicBySongId.x).toEqual([pdf]);
    // An upload since then replaces the rows' list: the rows win again.
    const uploaded = [{ id: "mine", song_id: "x" } as never];
    expect(controller.overlay({ ...rows, sheetMusicBySongId: { x: uploaded } }).sheetMusicBySongId.x).toBe(uploaded);
  });
});

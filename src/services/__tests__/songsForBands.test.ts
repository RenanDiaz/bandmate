import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSongs, getSongsForBands } from "../songsService";
import { PermissionError } from "../permissionError";

/** Fake Supabase: records every builder call and resolves with `state.rows`. */
const state = vi.hoisted(() => ({
  calls: [] as Array<[string, ...unknown[]]>,
  rows: null as unknown[] | null,
  error: null as unknown,
  user: { id: "me" } as { id: string } | null,
}));

vi.mock("../../lib/supabaseClient", () => {
  function from(table: string) {
    state.calls.push(["from", table]);
    const builder: Record<string, unknown> = {
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve({ data: state.rows, error: state.error }).then(resolve, reject),
    };
    for (const method of ["select", "in", "insert"]) {
      builder[method] = (...args: unknown[]) => {
        state.calls.push([method, ...args]);
        return builder;
      };
    }
    return builder;
  }
  const auth = { getSession: async () => ({ data: { session: state.user ? { user: state.user } : null } }) };
  return { supabase: { from, auth } };
});

beforeEach(() => {
  state.calls = [];
  state.rows = [];
  state.error = null;
  state.user = { id: "me" };
});

describe("getSongsForBands", () => {
  it("no ids: resolves [] without calling Supabase", async () => {
    await expect(getSongsForBands([])).resolves.toEqual([]);
    expect(state.calls).toEqual([]);
  });

  it("one query with the light columns, filtered by in(band_id), ids deduplicated", async () => {
    state.rows = [{ id: "s1", band_id: 2, title: "Oye" }];
    await expect(getSongsForBands([2, 3, 2])).resolves.toEqual([{ id: "s1", band_id: 2, title: "Oye" }]);
    expect(state.calls).toEqual([
      ["from", "songs"],
      ["select", "id, band_id, title, artist, key, tempo"],
      ["in", "band_id", [2, 3]],
    ]);
  });

  it("null data → []", async () => {
    state.rows = null;
    await expect(getSongsForBands([2])).resolves.toEqual([]);
  });

  it("throws the Supabase error", async () => {
    state.error = { message: "boom" };
    await expect(getSongsForBands([2])).rejects.toEqual({ message: "boom" });
  });
});

describe("createSongs", () => {
  it("no songs: resolves [] without calling Supabase", async () => {
    await expect(createSongs([])).resolves.toEqual([]);
    expect(state.calls).toEqual([]);
  });

  it("one insert with the current user as author", async () => {
    state.rows = [{ id: "n1" }, { id: "n2" }];
    await expect(
      createSongs([
        { band_id: 7, title: "A" },
        { band_id: 7, title: "B", key: "C" },
      ])
    ).resolves.toEqual([{ id: "n1" }, { id: "n2" }]);
    expect(state.calls).toEqual([
      ["from", "songs"],
      [
        "insert",
        [
          { band_id: 7, title: "A", user_id: "me" },
          { band_id: 7, title: "B", key: "C", user_id: "me" },
        ],
      ],
      ["select"],
    ]);
  });

  it("an RLS refusal is a PermissionError; other errors are rethrown", async () => {
    state.error = { code: "42501", message: "new row violates row-level security policy" };
    await expect(createSongs([{ band_id: 7, title: "A" }])).rejects.toBeInstanceOf(PermissionError);
    state.error = { code: "23505", message: "dup" };
    await expect(createSongs([{ band_id: 7, title: "A" }])).rejects.toEqual({ code: "23505", message: "dup" });
  });

  it("without a user it throws before inserting", async () => {
    state.user = null;
    await expect(createSongs([{ band_id: 7, title: "A" }])).rejects.toThrow("User not authenticated");
    expect(state.calls).toEqual([]);
  });
});

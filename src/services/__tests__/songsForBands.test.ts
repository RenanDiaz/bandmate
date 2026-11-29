import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSongsForBands } from "../songsService";

/** Fake Supabase: records every builder call and resolves with `state.rows`. */
const state = vi.hoisted(() => ({
  calls: [] as Array<[string, ...unknown[]]>,
  rows: null as unknown[] | null,
  error: null as unknown,
}));

vi.mock("../../lib/supabaseClient", () => {
  function from(table: string) {
    state.calls.push(["from", table]);
    const builder: Record<string, unknown> = {
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve({ data: state.rows, error: state.error }).then(resolve, reject),
    };
    for (const method of ["select", "in"]) {
      builder[method] = (...args: unknown[]) => {
        state.calls.push([method, ...args]);
        return builder;
      };
    }
    return builder;
  }
  return { supabase: { from, auth: {} } };
});

beforeEach(() => {
  state.calls = [];
  state.rows = [];
  state.error = null;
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

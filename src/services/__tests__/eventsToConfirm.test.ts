import { beforeEach, describe, expect, it, vi } from "vitest";
import { getShowsToConfirm } from "../showsService";
import { getRehearsalsToConfirm } from "../rehearsalsService";

/** Event-completion AC8: the "To confirm" reads' filters. */
const state = vi.hoisted(() => ({ calls: [] as Array<[string, ...unknown[]]> }));

vi.mock("../../lib/supabaseClient", () => {
  function from(table: string) {
    state.calls.push(["from", table]);
    const builder: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gte", "lt", "order"]) {
      builder[m] = (...args: unknown[]) => {
        state.calls.push([m, ...args]);
        return builder;
      };
    }
    builder.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve);
    return builder;
  }
  return { supabase: { from, auth: {} } };
});

beforeEach(() => {
  state.calls = [];
});

describe("events to confirm", () => {
  it("shows: open, in [today − 30, today), newest first", async () => {
    await getShowsToConfirm(7, "2026-11-30");
    expect(state.calls).toEqual([
      ["from", "shows"],
      ["select", "*"],
      ["eq", "band_id", 7],
      ["eq", "status", "upcoming"],
      ["gte", "event_date", "2026-10-31"],
      ["lt", "event_date", "2026-11-30"],
      ["order", "event_date", { ascending: false }],
    ]);
  });

  it("rehearsals: same window on rehearsal_date, status scheduled", async () => {
    await getRehearsalsToConfirm(7, "2026-11-30");
    expect(state.calls).toEqual([
      ["from", "rehearsals"],
      ["select", "*"],
      ["eq", "band_id", 7],
      ["eq", "status", "scheduled"],
      ["gte", "rehearsal_date", "2026-10-31"],
      ["lt", "rehearsal_date", "2026-11-30"],
      ["order", "rehearsal_date", { ascending: false }],
    ]);
  });
});

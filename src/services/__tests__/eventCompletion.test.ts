import { beforeEach, describe, expect, it, vi } from "vitest";
import { PermissionError } from "../permissionError";
import { markShowCancelled, markShowCompleted, reopenShow } from "../showsService";
import { markRehearsalCancelled, reopenRehearsal } from "../rehearsalsService";

/**
 * Event-completion spec, PR 1.1: which path a cancel takes (AC5) and what
 * Reopen writes (AC4). The fake records plain updates and RPC calls.
 */
const state = vi.hoisted(() => ({
  updates: [] as Array<{ table: string; values: Record<string, unknown> }>,
  rpcs: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  rpcAnswer: { data: null as unknown, error: null as { code?: string; message?: string } | null },
}));

vi.mock("../../lib/supabaseClient", () => {
  function from(table: string) {
    let op: "select" | "update" = "select";
    const result = () => {
      if (op === "update") return { data: { id: "row-1", band_id: 1 }, error: null };
      if (table === "band_members") return { data: { role: "member" }, error: null };
      return { data: { band_id: 1 }, error: null };
    };
    const builder = {
      select: () => builder,
      eq: () => builder,
      update: (values: Record<string, unknown>) => {
        op = "update";
        state.updates.push({ table, values });
        return builder;
      },
      single: async () => result(),
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve(result()).then(resolve, reject),
    };
    return builder;
  }
  return {
    supabase: {
      from,
      rpc: async (fn: string, args: Record<string, unknown>) => {
        state.rpcs.push({ fn, args });
        return state.rpcAnswer;
      },
      auth: { getUser: async () => ({ data: { user: { id: "user-a" } } }) },
    },
  };
});

vi.mock("../../lib/authSession", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/authSession")>()),
  getSessionUser: vi.fn(async () => ({ id: "user-a" })),
}));

const TODAY = "2026-11-30";

beforeEach(() => {
  state.updates = [];
  state.rpcs = [];
  state.rpcAnswer = { data: { id: "row-1", status: "cancelled" }, error: null };
});

describe("cancel: silent before today, notifying from today (AC5)", () => {
  it("a show dated yesterday goes through cancel_past_event and returns its row", async () => {
    const row = await markShowCancelled({ id: "s1", event_date: "2026-11-29" }, TODAY);
    expect(state.rpcs).toEqual([{ fn: "cancel_past_event", args: { p_kind: "show", p_id: "s1" } }]);
    expect(state.updates).toEqual([]);
    expect(row).toEqual({ id: "row-1", status: "cancelled" });
  });

  it("a rehearsal dated yesterday goes through cancel_past_event", async () => {
    await markRehearsalCancelled({ id: "r1", rehearsal_date: "2026-11-29" }, TODAY);
    expect(state.rpcs).toEqual([{ fn: "cancel_past_event", args: { p_kind: "rehearsal", p_id: "r1" } }]);
    expect(state.updates).toEqual([]);
  });

  it("today's or a future event is a plain update (the trigger notifies)", async () => {
    await markShowCancelled({ id: "s1", event_date: TODAY }, TODAY);
    await markRehearsalCancelled({ id: "r1", rehearsal_date: "2026-12-05" }, TODAY);
    expect(state.rpcs).toEqual([]);
    expect(state.updates.map((u) => [u.table, u.values.status])).toEqual([
      ["shows", "cancelled"],
      ["rehearsals", "cancelled"],
    ]);
  });

  it("a refusal (42501) is a PermissionError; other errors pass through", async () => {
    state.rpcAnswer = { data: null, error: { code: "42501", message: "event not found or not allowed" } };
    await expect(markShowCancelled({ id: "s1", event_date: "2026-11-01" }, TODAY)).rejects.toBeInstanceOf(
      PermissionError,
    );
    state.rpcAnswer = { data: null, error: { code: "22023", message: "event-not-past" } };
    await expect(
      markRehearsalCancelled({ id: "r1", rehearsal_date: "2026-11-01" }, TODAY),
    ).rejects.toMatchObject({ code: "22023" });
  });
});

describe("complete and reopen (AC1, AC4)", () => {
  it("complete writes completed; reopen writes the open status back", async () => {
    await markShowCompleted("s1");
    await reopenShow("s1");
    await reopenRehearsal("r1");
    expect(state.updates.map((u) => [u.table, u.values.status])).toEqual([
      ["shows", "completed"],
      ["shows", "upcoming"],
      ["rehearsals", "scheduled"],
    ]);
  });
});

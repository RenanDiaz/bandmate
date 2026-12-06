import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../bandMembersService", () => ({ getBandMemberNames: vi.fn() }));

import { supabase } from "../../lib/supabaseClient";
import { __resetSyncColumnsForTests, updateSongIndex } from "../performanceSessionService";

function mockUpdates(results: Array<{ error: unknown }>) {
  const payloads: unknown[] = [];
  (supabase as unknown as { from: unknown }).from = vi.fn(() => ({
    update: (payload: unknown) => {
      payloads.push(payload);
      return { eq: async () => results.shift() ?? { error: null } };
    },
  }));
  return payloads;
}

beforeEach(() => {
  __resetSyncColumnsForTests();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("updateSongIndex with the item position (perform-play-next §1 #9)", () => {
  it("writes the item key and setlist version next to the index", async () => {
    const payloads = mockUpdates([{ error: null }]);
    await updateSongIndex("p1", 3, { itemKey: "x", itemsUpdatedAt: "v2" });
    expect(payloads[0]).toMatchObject({ current_song_index: 3, current_item_key: "x", items_updated_at: "v2" });
  });

  it("before the migration (PGRST204) falls back to the index alone, and keeps doing so", async () => {
    const payloads = mockUpdates([{ error: { code: "PGRST204" } }, { error: null }, { error: null }]);
    await updateSongIndex("p1", 3, { itemKey: "x", itemsUpdatedAt: "v2" });
    await updateSongIndex("p1", 4, { itemKey: "y", itemsUpdatedAt: "v2" });
    expect(payloads).toHaveLength(3);
    expect(payloads[1]).not.toHaveProperty("current_item_key");
    expect(payloads[2]).toMatchObject({ current_song_index: 4 });
    expect(payloads[2]).not.toHaveProperty("current_item_key");
  });

  it("other errors are rethrown", async () => {
    mockUpdates([{ error: { code: "500" } }]);
    await expect(updateSongIndex("p1", 1, { itemKey: "a", itemsUpdatedAt: null })).rejects.toMatchObject({ code: "500" });
  });
});

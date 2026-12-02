import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SetlistItem } from "../setlistsService";

// Supabase stub for removeSongFromSetlists: `select().eq().contains()` returns
// `rows`; `update().eq()` records the write.
let rows: { id: string; songs: unknown[] }[] = [];
let containsArgs: unknown[] = [];
const updates: { id: string; songs: SetlistItem[] }[] = [];

vi.mock("../../lib/supabaseClient", () => ({
  supabase: {
    from: vi.fn(() => ({
      select: () => ({
        eq: () => ({
          contains: async (...args: unknown[]) => {
            containsArgs = args;
            return { data: rows, error: null };
          },
        }),
      }),
      update: (values: { songs: SetlistItem[] }) => ({
        eq: async (_column: string, id: string) => {
          updates.push({ id, songs: values.songs });
          return { error: null };
        },
      }),
    })),
  },
}));

const { withoutMissingSongs, removeSongFromSetlists } = await import("../setlistsService");

const song = (id: string, position: number, medley?: { id: string; label?: string }): SetlistItem =>
  medley ? { type: "song", song_id: id, position, medley } : { type: "song", song_id: id, position };
const note = (id: string, position: number): SetlistItem => ({ type: "note", id, label: "Drop D", position });

const summary = (items: SetlistItem[]) =>
  items.map((item) =>
    item.type === "song" ? `${item.position}:${item.song_id}${item.medley ? `@${item.medley.id}` : ""}` : `${item.position}:${item.type}`
  );

describe("withoutMissingSongs", () => {
  it("returns the same array when every song exists", () => {
    const items = [song("a", 0), note("n", 1), song("b", 2)];
    expect(withoutMissingSongs(items, () => true)).toBe(items);
  });

  it("drops songs that no longer exist, keeps special items, and renumbers in order", () => {
    const items = [song("c", 3), song("a", 0), song("gone", 1), note("n", 2)];
    const kept = withoutMissingSongs(items, (id) => id !== "gone");
    expect(summary(kept)).toEqual(["0:a", "1:note", "2:c"]);
  });

  it("dissolves a medley left with one member", () => {
    const items = [song("a", 0, { id: "m" }), song("gone", 1, { id: "m" }), song("b", 2)];
    expect(summary(withoutMissingSongs(items, (id) => id !== "gone"))).toEqual(["0:a", "1:b"]);
  });

  it("keeps a medley that still has two members", () => {
    const items = [song("a", 0, { id: "m" }), song("gone", 1, { id: "m" }), song("b", 2, { id: "m" })];
    expect(summary(withoutMissingSongs(items, (id) => id !== "gone"))).toEqual(["0:a@m", "1:b@m"]);
  });
});

describe("removeSongFromSetlists", () => {
  beforeEach(() => {
    rows = [];
    containsArgs = [];
    updates.length = 0;
  });

  it("asks only for setlists containing the song and rewrites them without it", async () => {
    rows = [
      { id: "s1", songs: [song("a", 0), song("gone", 1), note("n", 2)] },
      // Legacy item without `type` still counts as a song.
      { id: "s2", songs: [{ song_id: "gone", position: 0 }, { song_id: "b", position: 1 }] },
    ];

    expect(await removeSongFromSetlists(6, "gone")).toBe(2);
    expect(containsArgs).toEqual(["songs", [{ song_id: "gone" }]]);
    expect(updates.map((u) => [u.id, summary(u.songs)])).toEqual([
      ["s1", ["0:a", "1:note"]],
      ["s2", ["0:b"]],
    ]);
  });

  it("writes nothing when no setlist has the song", async () => {
    rows = [];
    expect(await removeSongFromSetlists(6, "gone")).toBe(0);
    expect(updates).toEqual([]);
  });
});

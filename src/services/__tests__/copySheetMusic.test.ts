import { beforeEach, describe, expect, it, vi } from "vitest";
import { PermissionError } from "../permissionError";
import { copySheetMusicToSong } from "../songSheetMusicService";

/**
 * Fake Supabase for the sheet music copy (docs/specs/copy-songs-between-bands.md
 * §2.14): song_sheet_music reads by song id, inserts, Storage copies and
 * removes, all logged in order.
 */
const state = vi.hoisted(() => ({
  canEdit: true,
  rows: {} as Record<string, Array<Record<string, unknown>>>,
  copyErrorFor: null as string | null,
  insertErrorFor: null as string | null,
  log: [] as string[],
  inserted: [] as Array<Record<string, unknown>>,
}));

vi.mock("../bandMembersService", () => ({
  canUserEditContent: vi.fn(async () => state.canEdit),
}));

vi.mock("../../lib/supabaseClient", () => {
  function from() {
    let songId = "";
    let insert: Record<string, unknown> | null = null;
    const result = () => {
      if (insert) {
        if (state.insertErrorFor && insert.name === state.insertErrorFor) {
          return { data: null, error: { message: "insert failed" } };
        }
        return { data: null, error: null };
      }
      return { data: state.rows[songId] ?? [], error: null };
    };
    const builder = {
      select: () => builder,
      eq: (_column: string, value: string) => {
        songId = value;
        return builder;
      },
      order: () => builder,
      insert: (row: Record<string, unknown>) => {
        insert = row;
        state.inserted.push(row);
        state.log.push(`insert:${row.name}`);
        return builder;
      },
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve(result()).then(resolve, reject),
    };
    return builder;
  }
  const bucket = {
    copy: async (fromPath: string, toPath: string) => {
      state.log.push(`copy:${fromPath}->${toPath}`);
      return { error: state.copyErrorFor === fromPath ? { message: "copy failed" } : null };
    },
    remove: async (paths: string[]) => {
      state.log.push(`remove:${paths.join(",")}`);
      return { error: null };
    },
  };
  return { supabase: { from, storage: { from: () => bucket } } };
});

const sm = (id: string, name: string, instrument: string | null, position: number, songId = "src-song") => ({
  id,
  song_id: songId,
  name,
  instrument,
  position,
  file_url: `8/${songId}/${id}.pdf`,
  page_timings: [{ page: 1, time: 3 }],
});

beforeEach(() => {
  state.canEdit = true;
  state.copyErrorFor = null;
  state.insertErrorFor = null;
  state.log = [];
  state.inserted = [];
  state.rows = {
    "src-song": [sm("g", "Guitarra", "guitar", 0), sm("b", "Bajo", "bass", 1), sm("v", "Voz", "vocals", 2)],
    "my-song": [sm("mine", "Bajo", "bass", 0, "my-song")],
  };
  let n = 0;
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => `new-${++n}` as `${string}-${string}-${string}-${string}-${string}`);
});

describe("copySheetMusicToSong (§2.14)", () => {
  it("copies each missing PDF in Storage, then inserts its row after the target's own, without page timings", async () => {
    const result = await copySheetMusicToSong("src-song", { songId: "my-song", bandId: 7 });
    expect(result).toEqual({ copied: 2, skipped: 1, failed: 0 });
    expect(state.log).toEqual([
      "copy:8/src-song/g.pdf->7/my-song/new-1.pdf",
      "insert:Guitarra",
      "copy:8/src-song/v.pdf->7/my-song/new-2.pdf",
      "insert:Voz",
    ]);
    expect(state.inserted).toEqual([
      {
        id: "new-1",
        song_id: "my-song",
        name: "Guitarra",
        instrument: "guitar",
        file_url: "7/my-song/new-1.pdf",
        position: 1,
        page_timings: [],
      },
      {
        id: "new-2",
        song_id: "my-song",
        name: "Voz",
        instrument: "vocals",
        file_url: "7/my-song/new-2.pdf",
        position: 2,
        page_timings: [],
      },
    ]);
  });

  it("a failed Storage copy is counted and the others go on", async () => {
    state.copyErrorFor = "8/src-song/g.pdf";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await copySheetMusicToSong("src-song", { songId: "my-song", bandId: 7 });
    expect(result).toEqual({ copied: 1, skipped: 1, failed: 1 });
    expect(state.inserted.map((r) => r.name)).toEqual(["Voz"]);
    expect(state.inserted[0].position).toBe(1);
  });

  it("a failed insert removes the copied object", async () => {
    state.insertErrorFor = "Guitarra";
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await copySheetMusicToSong("src-song", { songId: "my-song", bandId: 7 });
    expect(result).toEqual({ copied: 1, skipped: 1, failed: 1 });
    expect(state.log).toContain("remove:7/my-song/new-1.pdf");
  });

  it("nothing to copy when the target has them all", async () => {
    state.rows["my-song"] = state.rows["src-song"].map((r) => ({ ...r, song_id: "my-song" }));
    expect(await copySheetMusicToSong("src-song", { songId: "my-song", bandId: 7 })).toEqual({
      copied: 0,
      skipped: 3,
      failed: 0,
    });
    expect(state.log).toEqual([]);
  });

  it("refuses without an editing role in the target band, before touching anything", async () => {
    state.canEdit = false;
    await expect(copySheetMusicToSong("src-song", { songId: "my-song", bandId: 7 })).rejects.toBeInstanceOf(
      PermissionError
    );
    expect(state.log).toEqual([]);
  });
});

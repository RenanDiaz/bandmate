import { beforeEach, describe, expect, it, vi } from "vitest";
import { PermissionError } from "../permissionError";
import {
  addSheetMusic,
  replaceSheetMusicFile,
  updateSheetMusicDetails,
  type SheetMusic,
} from "../songSheetMusicService";
import { sheetMusicPath } from "../sheetMusicStorageService";

/**
 * Fake Supabase for the sheet music writes (docs/specs/sheet-music-management.md
 * §2.1–2.3). Storage uploads/removes and table writes are recorded in order so
 * a test can assert the file goes up before the row and what gets cleaned up.
 */
const state = vi.hoisted(() => ({
  canEdit: true,
  uploadError: null as { message: string } | null,
  writeError: null as { code?: string; message: string } | null,
  existing: [] as Array<{ id: string }>,
  log: [] as string[],
  uploads: [] as Array<{ path: string; upsert: unknown }>,
  removed: [] as string[],
  inserted: null as Record<string, unknown> | null,
  updated: null as Record<string, unknown> | null,
}));

vi.mock("../bandMembersService", () => ({
  canUserEditContent: vi.fn(async () => state.canEdit),
}));

vi.mock("../../lib/supabaseClient", () => {
  function from(table: string) {
    let op: "select" | "insert" | "update" = "select";
    let payload: Record<string, unknown> = {};
    const result = () => {
      if (op === "select") return { data: state.existing, error: null };
      if (state.writeError) return { data: null, error: state.writeError };
      return { data: { id: "sm-1", song_id: "song-1", page_timings: [], ...payload }, error: null };
    };
    const builder = {
      select: () => builder,
      eq: () => builder,
      order: () => builder,
      insert: (row: Record<string, unknown>) => {
        op = "insert";
        payload = row;
        state.inserted = row;
        state.log.push(`insert:${table}`);
        return builder;
      },
      update: (row: Record<string, unknown>) => {
        op = "update";
        payload = row;
        state.updated = row;
        state.log.push(`update:${table}`);
        return builder;
      },
      single: async () => result(),
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve(result()).then(resolve, reject),
    };
    return builder;
  }
  const bucket = {
    upload: async (path: string, _file: unknown, opts: { upsert?: unknown }) => {
      state.uploads.push({ path, upsert: opts?.upsert });
      state.log.push(`upload:${path}`);
      return { error: state.uploadError };
    },
    remove: async (paths: string[]) => {
      state.removed.push(...paths);
      state.log.push(`remove:${paths.join(",")}`);
      return { error: null };
    },
  };
  return { supabase: { from, storage: { from: () => bucket }, auth: {} } };
});

const pdf = (name = "new.pdf") => new File(["%PDF-1.4"], name, { type: "application/pdf" });

const current: SheetMusic = {
  id: "sm-1",
  song_id: "song-1",
  name: "Bass",
  instrument: "bass",
  file_url: "7/song-1/sm-1.pdf",
  page_timings: [
    { page: 1, startTime: 0 },
    { page: 3, startTime: 40 },
  ],
  position: 2,
  created_at: "",
  updated_at: "",
};

beforeEach(() => {
  state.canEdit = true;
  state.uploadError = null;
  state.writeError = null;
  state.existing = [{ id: "a" }, { id: "b" }];
  state.log = [];
  state.uploads = [];
  state.removed = [];
  state.inserted = null;
  state.updated = null;
});

describe("sheetMusicPath", () => {
  it("is the id in the song's folder, with a version for replacements", () => {
    expect(sheetMusicPath(7, "song-1", "sm-1")).toBe("7/song-1/sm-1.pdf");
    expect(sheetMusicPath(7, "song-1", "sm-1", "ab12cd34")).toBe("7/song-1/sm-1-ab12cd34.pdf");
  });
});

describe("addSheetMusic", () => {
  it("uploads the file first, then inserts the row with the same id and path", async () => {
    await addSheetMusic(pdf(), { bandId: 7, songId: "song-1", name: "Guitar", instrument: "guitar" });

    const row = state.inserted as Record<string, unknown>;
    expect(row.file_url).toBe(`7/song-1/${row.id}.pdf`);
    expect(row.position).toBe(2);
    expect(row.instrument).toBe("guitar");
    expect(state.log).toEqual([`upload:7/song-1/${row.id}.pdf`, "insert:song_sheet_music"]);
    expect(state.uploads[0].upsert).toBe(false);
  });

  it("creates no row when the upload fails", async () => {
    state.uploadError = { message: "network" };
    await expect(addSheetMusic(pdf(), { bandId: 7, songId: "song-1", name: "Guitar" })).rejects.toThrow();
    expect(state.inserted).toBeNull();
  });

  it("removes the uploaded file when the insert fails", async () => {
    state.writeError = { message: "insert failed" };
    await expect(addSheetMusic(pdf(), { bandId: 7, songId: "song-1", name: "Guitar" })).rejects.toBeTruthy();
    expect(state.removed).toEqual([state.uploads[0].path]);
  });

  it("refuses without an editing role, before uploading", async () => {
    state.canEdit = false;
    await expect(addSheetMusic(pdf(), { bandId: 7, songId: "song-1", name: "Guitar" })).rejects.toBeInstanceOf(
      PermissionError
    );
    expect(state.uploads).toEqual([]);
  });

  it("rejects a file that isn't a PDF", async () => {
    const txt = new File(["x"], "notes.txt", { type: "text/plain" });
    await expect(addSheetMusic(txt, { bandId: 7, songId: "song-1", name: "x" })).rejects.toThrow(/PDF/);
    expect(state.uploads).toEqual([]);
  });
});

describe("updateSheetMusicDetails", () => {
  it("saves the name and instrument, an empty instrument as null", async () => {
    await updateSheetMusicDetails("sm-1", { name: "Bajo", instrument: "" });
    expect(state.updated).toEqual({ name: "Bajo", instrument: null });
  });

  it("turns a filtered row into PermissionError", async () => {
    state.writeError = { code: "PGRST116", message: "0 rows" };
    await expect(updateSheetMusicDetails("sm-1", { name: "x" })).rejects.toBeInstanceOf(PermissionError);
  });
});

describe("replaceSheetMusicFile", () => {
  it("uploads to a new path, points the row at it, then removes the old file", async () => {
    const result = await replaceSheetMusicFile(current, pdf(), 7, 4);

    const newPath = state.uploads[0].path;
    expect(newPath).toMatch(/^7\/song-1\/sm-1-[0-9a-f]{8}\.pdf$/);
    expect(newPath).not.toBe(current.file_url);
    expect(state.updated).toEqual({ file_url: newPath });
    expect(state.log).toEqual([`upload:${newPath}`, "update:song_sheet_music", `remove:${current.file_url}`]);
    expect(result.droppedTimingPages).toEqual([]);
  });

  it("drops the timings past the new PDF's last page", async () => {
    const result = await replaceSheetMusicFile(current, pdf(), 7, 2);
    expect(state.updated?.page_timings).toEqual([{ page: 1, startTime: 0 }]);
    expect(result.droppedTimingPages).toEqual([3]);
  });

  it("keeps every timing when the page count is unknown", async () => {
    await replaceSheetMusicFile(current, pdf(), 7, null);
    expect(state.updated).not.toHaveProperty("page_timings");
  });

  it("keeps the old file and removes the new one when the row update fails", async () => {
    state.writeError = { message: "update failed" };
    await expect(replaceSheetMusicFile(current, pdf(), 7, 4)).rejects.toBeTruthy();
    expect(state.removed).toEqual([state.uploads[0].path]);
    expect(state.removed).not.toContain(current.file_url);
  });

  it("changes nothing when the upload fails", async () => {
    state.uploadError = { message: "network" };
    await expect(replaceSheetMusicFile(current, pdf(), 7, 4)).rejects.toThrow();
    expect(state.updated).toBeNull();
    expect(state.removed).toEqual([]);
  });

  it("turns a filtered row into PermissionError", async () => {
    state.writeError = { code: "PGRST116", message: "0 rows" };
    await expect(replaceSheetMusicFile(current, pdf(), 7, 4)).rejects.toBeInstanceOf(PermissionError);
  });
});

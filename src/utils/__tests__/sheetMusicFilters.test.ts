import { describe, expect, it } from "vitest";
import type { Song } from "../../services/songsService";
import { summarizeSheetMusic } from "../../services/songSheetMusicService";
import {
  DEFAULT_FILTERS,
  DEFAULT_SHEET_MUSIC_FILTER,
  activeSheetMusicFilterCount,
  filterBySheetMusic,
  processSongs,
  type SheetMusicFilter,
} from "../songFilters";

function song(id: string, title = id): Song {
  return { id, band_id: 1, user_id: "u1", title, created_at: "2026-01-01T00:00:00Z" };
}

// a: bass + guitar, b: guitar only, c: one untagged PDF, d: none
const songs = [song("a"), song("b"), song("c"), song("d")];
const summary = summarizeSheetMusic([
  { song_id: "a", instrument: "bass" },
  { song_id: "a", instrument: "guitar" },
  { song_id: "b", instrument: "guitar" },
  { song_id: "c", instrument: null },
]);

const ids = (list: Song[]) => list.map((s) => s.id);
const f = (patch: Partial<SheetMusicFilter>): SheetMusicFilter => ({ ...DEFAULT_SHEET_MUSIC_FILTER, ...patch });

describe("summarizeSheetMusic", () => {
  it("counts PDFs and collects tagged instruments per song", () => {
    expect(summary.get("a")).toEqual({ count: 2, instruments: new Set(["bass", "guitar"]), names: [] });
    expect(summary.get("c")).toEqual({ count: 1, instruments: new Set(), names: [] });
    expect(summary.has("d")).toBe(false);
  });
});

describe("filterBySheetMusic", () => {
  const ctx = { summary, instrument: "bass" };

  it("keeps everything by default", () => {
    expect(ids(filterBySheetMusic(songs, DEFAULT_SHEET_MUSIC_FILTER, ctx))).toEqual(["a", "b", "c", "d"]);
  });

  it("has / none split on any PDF", () => {
    expect(ids(filterBySheetMusic(songs, f({ sheetMusic: "has" }), ctx))).toEqual(["a", "b", "c"]);
    expect(ids(filterBySheetMusic(songs, f({ sheetMusic: "none" }), ctx))).toEqual(["d"]);
  });

  it("missing my instrument includes songs with no PDF at all", () => {
    expect(ids(filterBySheetMusic(songs, f({ missingInstrument: true }), ctx))).toEqual(["b", "c", "d"]);
  });

  it("combines has with missing my instrument", () => {
    expect(ids(filterBySheetMusic(songs, f({ sheetMusic: "has", missingInstrument: true }), ctx))).toEqual(["b", "c"]);
  });

  it("ignores missing my instrument without a preferred instrument", () => {
    const noInstrument = { summary, instrument: null };
    expect(ids(filterBySheetMusic(songs, f({ missingInstrument: true }), noInstrument))).toEqual(["a", "b", "c", "d"]);
  });

  it("filters nothing without a summary", () => {
    const noSummary = { summary: null, instrument: "bass" };
    expect(ids(filterBySheetMusic(songs, f({ sheetMusic: "none", missingInstrument: true }), noSummary))).toHaveLength(4);
  });
});

describe("activeSheetMusicFilterCount", () => {
  it("counts only the filters that apply", () => {
    const on = f({ sheetMusic: "has", missingInstrument: true });
    expect(activeSheetMusicFilterCount(on, { summary, instrument: "bass" })).toBe(2);
    expect(activeSheetMusicFilterCount(on, { summary, instrument: null })).toBe(1);
    expect(activeSheetMusicFilterCount(on, { summary: null, instrument: "bass" })).toBe(0);
  });
});

describe("processSongs with sheet music", () => {
  it("applies the sheet music filter after search and content filters", () => {
    const result = processSongs(songs, "", DEFAULT_FILTERS, "title_asc", {
      filter: f({ sheetMusic: "none" }),
      context: { summary, instrument: null },
    });
    expect(ids(result)).toEqual(["d"]);
  });
});

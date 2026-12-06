import { describe, expect, it, vi } from "vitest";
import type { Song } from "../../services/songsService";
import { copySongForPlayNext, type PlayNextCopyDeps } from "../playNextCopy";

const row = (id: string, bandId: number, title: string, extra: Partial<Song> = {}): Song =>
  ({ id, band_id: bandId, title, user_id: "u", created_at: "", ...extra }) as Song;

function deps(source: Song | undefined, created: Song[] = []): PlayNextCopyDeps {
  return {
    getSongsByIds: vi.fn(async () => (source ? [source] : [])),
    createSongs: vi.fn(async () => created),
  };
}

describe("copySongForPlayNext (perform-play-next §1 #5, AC12)", () => {
  const source = row("o1", 9, "Bésame mucho", {
    artist: "Velázquez",
    lyrics: "Bésame…",
    chords: "Am",
    key: "Am",
    tempo: 80,
    timing_data: { lines: [] } as never,
    has_backing_tracks: true,
  });

  it("copies the full row into the band (no timings, no backing-track flag) and reports the source", async () => {
    const created = row("n1", 7, "Bésame mucho");
    const d = deps(source, [created]);
    await expect(copySongForPlayNext("o1", 7, [row("b", 7, "Otra")], d)).resolves.toEqual({ song: created, copiedFrom: "o1" });
    const [[inputs]] = vi.mocked(d.createSongs).mock.calls;
    expect(inputs).toEqual([
      expect.objectContaining({ band_id: 7, title: "Bésame mucho", artist: "Velázquez", lyrics: "Bésame…", chords: "Am", key: "Am", tempo: 80 }),
    ]);
    expect(inputs[0]).not.toHaveProperty("timing_data");
    expect(inputs[0]).not.toHaveProperty("has_backing_tracks");
  });

  it("uses the band's own song when it already has it under another spelling", async () => {
    const mine = row("m1", 7, "Besame Mucho", { artist: "Velazquez" });
    const d = deps(source);
    await expect(copySongForPlayNext("o1", 7, [mine], d)).resolves.toEqual({ song: mine, copiedFrom: null });
    expect(d.createSongs).not.toHaveBeenCalled();
  });

  it("rejects before writing when the source can't be read or the insert fails", async () => {
    await expect(copySongForPlayNext("o1", 7, [], deps(undefined))).rejects.toThrow();
    const failing = deps(source);
    vi.mocked(failing.createSongs).mockRejectedValueOnce(new Error("offline"));
    await expect(copySongForPlayNext("o1", 7, [], failing)).rejects.toThrow("offline");
  });
});

// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { bandContext, renderApp, testBand } from "../../test/renderApp";
import type { Song } from "../../services/songsService";

vi.mock("../../services/songsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/songsService")>()),
  createSong: vi.fn(),
  getSongsForBands: vi.fn(),
  getSongsByIds: vi.fn(),
}));
vi.mock("../../services/songSheetMusicService", () => ({
  getSheetMusicForSongs: vi.fn(),
  copySheetMusicToSong: vi.fn(),
}));
vi.mock("../../services/metadataService", () => ({
  metadataService: { isAvailable: () => false, getSongMetadata: vi.fn() },
}));

const { createSong, getSongsForBands, getSongsByIds } = await import("../../services/songsService");
const { getSheetMusicForSongs, copySheetMusicToSong } = await import("../../services/songSheetMusicService");
const { NewSongForm } = await import("../NewSongForm");

const pdf = (id: string, name: string, instrument: string | null) =>
  ({ id, song_id: "src-1", name, instrument, position: 0, file_url: `8/src-1/${id}.pdf` }) as never;

const sourceSong: Song = {
  id: "src-1",
  user_id: "someone",
  band_id: 8,
  title: "Oye Como Va",
  artist: "Santana",
  lyrics: "Oye como va, mi ritmo",
  chords: "[Bm7] [E9]",
  key: "Bm",
  original_key: "Am",
  tempo: 120,
  duration: 260,
  tags: ["latin"],
  has_backing_tracks: true,
  timing_data: { sections: [] } as unknown as Song["timing_data"],
  created_at: "2026-01-01T00:00:00Z",
};

function renderForm({
  bands = [testBand(7, "Current"), testBand(8, "Los Lunes")],
  bandSongs = [] as Pick<Song, "id" | "title" | "artist">[],
} = {}) {
  const onSongCreated = vi.fn();
  renderApp(<NewSongForm bandId={7} bandSongs={bandSongs} onSongCreated={onSongCreated} />, {
    ctx: bandContext({ bands, selectedBand: bands[0] }),
    path: "/songs",
  });
  fireEvent.click(screen.getByRole("button", { name: /Add New Song/i }));
  return onSongCreated;
}

const typeTitle = (value: string) => fireEvent.change(screen.getByLabelText(/^Title/), { target: { value } });

beforeEach(() => {
  vi.mocked(createSong).mockReset().mockResolvedValue({ id: "new-song" });
  vi.mocked(getSheetMusicForSongs).mockReset().mockResolvedValue({});
  vi.mocked(copySheetMusicToSong).mockReset().mockResolvedValue({ copied: 0, skipped: 0, failed: 0 });
  vi.mocked(getSongsForBands)
    .mockReset()
    .mockResolvedValue([{ id: "src-1", band_id: 8, title: "Oye Como Va", artist: "Santana", key: "Bm", tempo: 120 }]);
  vi.mocked(getSongsByIds).mockReset().mockResolvedValue([sourceSong]);
});

describe("NewSongForm — copy from your other bands", () => {
  it("reads only the other bands' songs, once the form opens", async () => {
    renderForm();
    await waitFor(() => expect(getSongsForBands).toHaveBeenCalledWith([8]));
  });

  it("suggests the song, fills the form and saves the copy with the original key (AC1–AC4)", async () => {
    const onSongCreated = renderForm();
    await waitFor(() => expect(getSongsForBands).toHaveBeenCalled());

    typeTitle("oye como va");
    expect(await screen.findByText("In your other bands")).toBeTruthy();
    // The full row loads to show what it would add.
    await screen.findByText("Adds lyrics, chords, key, tempo, 2 more");
    expect(getSongsByIds).toHaveBeenCalledWith(["src-1"]);

    fireEvent.click(screen.getByRole("button", { name: "Fill the form with Oye Como Va from Los Lunes" }));
    expect(await screen.findByText("Copied")).toBeTruthy();
    expect(screen.getByText(/Filled from Los Lunes\./)).toBeTruthy();
    expect((screen.getByLabelText(/^Title/) as HTMLInputElement).value).toBe("Oye Como Va");
    expect((screen.getByLabelText(/^Lyrics/) as HTMLTextAreaElement).value).toBe("Oye como va, mi ritmo");

    fireEvent.click(screen.getByRole("button", { name: /Save Song/i }));
    await waitFor(() => expect(createSong).toHaveBeenCalled());
    const input = vi.mocked(createSong).mock.calls[0][0];
    expect(input).toMatchObject({
      band_id: 7,
      title: "Oye Como Va",
      artist: "Santana",
      lyrics: "Oye como va, mi ritmo",
      chords: "[Bm7] [E9]",
      key: "Bm",
      original_key: "Am",
      tempo: 120,
      duration: 260,
      tags: ["latin"],
      has_backing_tracks: false,
    });
    expect(input).not.toHaveProperty("timing_data");
    await waitFor(() => expect(onSongCreated).toHaveBeenCalled());
  });

  it("drops the original key when the key is changed by hand", async () => {
    renderForm();
    typeTitle("Oye como va");
    fireEvent.click(await screen.findByRole("button", { name: /Fill the form with Oye Como Va/ }));
    await screen.findByText("Copied");

    fireEvent.change(screen.getByLabelText(/^Key/), { target: { value: "C" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Song/i }));
    await waitFor(() => expect(createSong).toHaveBeenCalled());
    expect(vi.mocked(createSong).mock.calls[0][0]).toMatchObject({ key: "C", original_key: undefined });
  });

  it("doesn't suggest a song whose full row can't be loaded", async () => {
    vi.mocked(getSongsByIds).mockResolvedValue([]);
    renderForm();
    typeTitle("Oye como va");
    await waitFor(() => expect(getSongsByIds).toHaveBeenCalled());
    expect(screen.queryByText("In your other bands")).toBeNull();
  });

  it("doesn't suggest a song that has only a title and artist (§2.13)", async () => {
    vi.mocked(getSongsByIds).mockResolvedValue([
      { id: "src-1", user_id: "x", band_id: 8, title: "Oye Como Va", artist: "Santana", created_at: "2026-01-01T00:00:00Z" },
    ]);
    renderForm();
    typeTitle("Oye como va");
    await waitFor(() => expect(getSongsByIds).toHaveBeenCalled());
    expect(screen.queryByText("In your other bands")).toBeNull();
  });

  it("warns when this band already has the song, and still saves (AC5)", async () => {
    renderForm({ bandSongs: [{ id: "mine", title: "Persiana Americana", artist: "Soda Stereo" }] });
    typeTitle("persiana americana");
    expect(screen.getByText("Already in this band: Persiana Americana — Soda Stereo")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Save Song/i }));
    await waitFor(() => expect(createSong).toHaveBeenCalled());
  });

  it("with one band: no read, no suggestions (AC6)", async () => {
    renderForm({ bands: [testBand(7, "Current")] });
    typeTitle("Oye como va");
    expect(getSongsForBands).not.toHaveBeenCalled();
    expect(screen.queryByText("In your other bands")).toBeNull();
  });

  it("a failed read hides the suggestions without a toast (AC6)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(getSongsForBands).mockRejectedValue(new Error("offline"));
    renderForm();
    await waitFor(() => expect(warn).toHaveBeenCalled());
    typeTitle("Oye como va");
    expect(screen.queryByText("In your other bands")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    warn.mockRestore();
  });
});

describe("NewSongForm — also copy its sheet music (Phase 4, §2.16, AC23)", () => {
  const useCopy = async () => {
    typeTitle("Oye como va");
    await screen.findByText(/Adds lyrics, chords, .*2 PDFs/);
    fireEvent.click(screen.getByRole("button", { name: /Fill the form with Oye Como Va/ }));
    await screen.findByText("Copied");
  };

  beforeEach(() => {
    vi.mocked(getSheetMusicForSongs).mockResolvedValue({
      "src-1": [pdf("g", "Guitarra", "guitar"), pdf("b", "Bajo", "bass")],
    });
  });

  it("counts the PDFs, offers the option checked after Use, and copies them after the song is created", async () => {
    renderForm();
    await useCopy();
    expect(getSheetMusicForSongs).toHaveBeenCalledWith(["src-1"]);
    const option = screen.getByRole("checkbox", { name: /Also copy its sheet music \(2 PDFs\)/ }) as HTMLInputElement;
    expect(option.checked).toBe(true);
    expect(screen.getByText(/Line timings and the backing-track setting aren't copied/)).toBeTruthy();

    vi.mocked(copySheetMusicToSong).mockResolvedValue({ copied: 2, skipped: 0, failed: 0 });
    fireEvent.click(screen.getByRole("button", { name: /Save Song/i }));
    await waitFor(() => expect(copySheetMusicToSong).toHaveBeenCalledWith("src-1", { songId: "new-song", bandId: 7 }));
    expect(await screen.findByText("2 PDFs copied")).toBeTruthy();
  });

  it("unchecked: the song is created without its PDFs", async () => {
    const onSongCreated = renderForm();
    await useCopy();
    fireEvent.click(screen.getByRole("checkbox", { name: /Also copy its sheet music/ }));
    fireEvent.click(screen.getByRole("button", { name: /Save Song/i }));
    await waitFor(() => expect(onSongCreated).toHaveBeenCalled());
    expect(copySheetMusicToSong).not.toHaveBeenCalled();
  });

  it("a failed PDF copy keeps the song and says how to finish it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onSongCreated = renderForm();
    await useCopy();
    vi.mocked(copySheetMusicToSong).mockResolvedValue({ copied: 1, skipped: 0, failed: 1 });
    fireEvent.click(screen.getByRole("button", { name: /Save Song/i }));
    expect(
      await screen.findByText("The song was saved, but 1 of 2 PDFs couldn't be copied. Copy them from Edit Song.")
    ).toBeTruthy();
    expect(onSongCreated).toHaveBeenCalled();

    vi.mocked(copySheetMusicToSong).mockRejectedValue(new Error("boom"));
    fireEvent.click(screen.getByRole("button", { name: /Add New Song/i }));
    await useCopy();
    fireEvent.click(screen.getByRole("button", { name: /Save Song/i }));
    expect(
      await screen.findByText("The song was saved, but its sheet music couldn't be copied. Copy it from Edit Song.")
    ).toBeTruthy();
  });

  it("no PDFs: no option, and the hint says sheet music isn't copied", async () => {
    vi.mocked(getSheetMusicForSongs).mockResolvedValue({});
    renderForm();
    typeTitle("Oye como va");
    fireEvent.click(await screen.findByRole("button", { name: /Fill the form with Oye Como Va/ }));
    await screen.findByText("Copied");
    expect(screen.queryByRole("checkbox", { name: /Also copy its sheet music/ })).toBeNull();
    expect(screen.getByText(/Line timings, sheet music and the backing-track setting aren't copied/)).toBeTruthy();
  });
});

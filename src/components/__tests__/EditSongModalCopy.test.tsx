// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { bandContext, renderApp, testBand } from "../../test/renderApp";
import type { Song, UpdateSongInput } from "../../services/songsService";

vi.mock("../../services/songsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/songsService")>()),
  getSongsForBands: vi.fn(),
  getSongsByIds: vi.fn(),
}));
vi.mock("../../services/metadataService", () => ({
  metadataService: { isAvailable: () => false, getSongMetadata: vi.fn() },
}));
vi.mock("../SheetMusicUpload", () => ({ default: () => null }));
vi.mock("../../services/songSheetMusicService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/songSheetMusicService")>()),
  getSheetMusicForSongs: vi.fn(),
  copySheetMusicToSong: vi.fn(),
}));

const { getSongsForBands, getSongsByIds } = await import("../../services/songsService");
const { getSheetMusicForSongs, copySheetMusicToSong } = await import("../../services/songSheetMusicService");
const { EditSongModal } = await import("../EditSongModal");
type SheetMusicRow = Awaited<ReturnType<typeof getSheetMusicForSongs>>[string][number];
const pdf = (id: string, songId: string, name: string, instrument: string | null, position = 0) =>
  ({ id, song_id: songId, name, instrument: instrument ?? undefined, position, file_url: `${id}.pdf`, page_timings: [], created_at: "", updated_at: "" }) as SheetMusicRow;

/** Band B's song: in a setlist, with its own lyrics, key, timings and backing tracks; no chords. */
const bandSong: Song = {
  id: "mine",
  user_id: "me",
  band_id: 7,
  title: "Oye como va",
  artist: "Santana",
  lyrics: "my lyrics",
  key: "Am",
  original_key: "G",
  has_backing_tracks: true,
  timing_data: { lineTimings: [{ lineIndex: 0, startTime: 1 }] } as unknown as Song["timing_data"],
  created_at: "2026-01-01T00:00:00Z",
};

/** Band A's version: transposed to Bm from Am, with chords. */
const sourceSong: Song = {
  id: "src",
  user_id: "someone",
  band_id: 8,
  title: "Oye Como Va",
  artist: "Santana",
  lyrics: "their lyrics",
  chords: "[Bm7] [E9]",
  key: "Bm",
  original_key: "Am",
  tempo: 120,
  album: "Abraxas",
  spotify_url: "https://open.spotify.com/track/x",
  time_signature: 4,
  created_at: "2026-01-01T00:00:00Z",
};

function renderModal(song: Song = bandSong) {
  const onSave = vi.fn<(id: string, updates: UpdateSongInput) => Promise<void>>().mockResolvedValue();
  const onClose = vi.fn();
  renderApp(<EditSongModal song={song} isOpen onClose={onClose} onSave={onSave} />, {
    ctx: bandContext({ bands: [testBand(7, "Band B"), testBand(8, "Band A")], selectedBand: testBand(7, "Band B") }),
    path: "/songs",
  });
  return { onSave, onClose };
}

const field = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement | HTMLTextAreaElement;
const save = () => fireEvent.click(screen.getByRole("button", { name: /Save Changes/ }));

beforeEach(() => {
  vi.mocked(getSongsForBands)
    .mockReset()
    .mockResolvedValue([{ id: "src", band_id: 8, title: "Oye Como Va", artist: "Santana", key: "Bm", tempo: 120 }]);
  vi.mocked(getSongsByIds).mockReset().mockResolvedValue([sourceSong]);
  vi.mocked(getSheetMusicForSongs).mockReset().mockResolvedValue({ src: [], mine: [] });
  vi.mocked(copySheetMusicToSong).mockReset();
});

describe("EditSongModal — fill from your other bands (Phase 3)", () => {
  it("shows the song from the other band when it opens, never this band's (AC12)", async () => {
    renderModal();
    expect(await screen.findByText("In your other bands")).toBeTruthy();
    expect(getSongsForBands).toHaveBeenCalledWith([8]);
    await screen.findByText("Adds chords, tempo, time signature, album, 1 more");
    expect(screen.getByText("Changes lyrics, key")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Fill this song's empty fields from Band A" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Replace this song's fields with Band A's" })).toBeTruthy();
  });

  it("Fill empty fields fills only what the song lacks and keeps the rest (AC13, AC15)", async () => {
    const { onSave } = renderModal();
    fireEvent.click(await screen.findByRole("button", { name: /Fill this song's empty fields/ }));
    await waitFor(() => expect(field(/^Chords/).value).toBe("[Bm7] [E9]"));
    expect(field(/^Lyrics/).value).toBe("my lyrics");
    expect(screen.getByText(/Filled from Band A\. Nothing changes until you save/)).toBeTruthy();

    save();
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const [id, updates] = onSave.mock.calls[0];
    expect(id).toBe("mine");
    expect(updates).toMatchObject({
      title: "Oye como va",
      lyrics: "my lyrics",
      chords: "[Bm7] [E9]",
      key: "Am",
      tempo: 120,
      album: "Abraxas",
      spotify_url: "https://open.spotify.com/track/x",
      time_signature: 4,
      has_backing_tracks: true,
      timing_data: { lineTimings: [{ lineIndex: 0, startTime: 1 }] },
    });
    // The key didn't change: the song's own original key is left alone.
    expect(updates.original_key).toBeUndefined();
  });

  it("Replace all takes every field and the source's original key (AC14, AC16)", async () => {
    const { onSave } = renderModal();
    fireEvent.click(await screen.findByRole("button", { name: /Replace this song's fields/ }));
    await waitFor(() => expect(field(/^Lyrics/).value).toBe("their lyrics"));
    expect(field(/Song Title/).value).toBe("Oye Como Va");

    save();
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][1]).toMatchObject({ key: "Bm", original_key: "Am", chords: "[Bm7] [E9]" });
  });

  it("replacing from an untransposed source clears the original key", async () => {
    vi.mocked(getSongsByIds).mockResolvedValue([{ ...sourceSong, key: "Am", original_key: undefined }]);
    const { onSave } = renderModal({ ...bandSong, key: "C" });
    fireEvent.click(await screen.findByRole("button", { name: /Replace this song's fields/ }));
    await waitFor(() => expect(field(/^Lyrics/).value).toBe("their lyrics"));
    save();
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][1]).toMatchObject({ key: "Am", original_key: null });
  });

  it("a key changed by hand after the copy leaves the original key alone", async () => {
    const { onSave } = renderModal();
    fireEvent.click(await screen.findByRole("button", { name: /Replace this song's fields/ }));
    await waitFor(() => expect(field(/^Lyrics/).value).toBe("their lyrics"));
    fireEvent.change(screen.getByLabelText(/^Key/), { target: { value: "D" } });
    save();
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0][1]).toMatchObject({ key: "D" });
    expect(onSave.mock.calls[0][1].original_key).toBeUndefined();
  });

  it("Cancel saves nothing (AC15)", async () => {
    const { onSave, onClose } = renderModal();
    fireEvent.click(await screen.findByRole("button", { name: /Replace this song's fields/ }));
    await waitFor(() => expect(field(/^Lyrics/).value).toBe("their lyrics"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("a version with nothing to add or change isn't shown (First Date, §2.13)", async () => {
    vi.mocked(getSongsByIds).mockResolvedValue([
      { ...sourceSong, lyrics: undefined, chords: undefined, key: undefined, original_key: undefined, tempo: undefined, album: undefined, spotify_url: undefined, time_signature: undefined },
    ]);
    renderModal();
    await waitFor(() => expect(getSongsByIds).toHaveBeenCalled());
    expect(screen.queryByText("In your other bands")).toBeNull();
  });

  it("after Fill empty fields only the changes are left: Fill is disabled, Replace all stays", async () => {
    renderModal();
    fireEvent.click(await screen.findByRole("button", { name: /Fill this song's empty fields/ }));
    await waitFor(() => expect(field(/^Chords/).value).toBe("[Bm7] [E9]"));
    expect(screen.getByText("Changes lyrics, key")).toBeTruthy();
    expect(screen.queryByText(/^Adds/)).toBeNull();
    expect((screen.getByRole("button", { name: /Fill this song's empty fields/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Replace this song's fields/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("with one band: no read, no panel", async () => {
    renderApp(<EditSongModal song={bandSong} isOpen onClose={vi.fn()} onSave={vi.fn()} />, {
      ctx: bandContext({ bands: [testBand(7, "Band B")], selectedBand: testBand(7, "Band B") }),
      path: "/songs",
    });
    await screen.findByLabelText(/Song Title/);
    expect(getSongsForBands).not.toHaveBeenCalled();
    expect(screen.queryByText("In your other bands")).toBeNull();
  });
});

describe("EditSongModal — copy the sheet music (Phase 4, PR 4.1)", () => {
  const withPdfs = () =>
    vi.mocked(getSheetMusicForSongs).mockResolvedValue({
      src: [pdf("g", "src", "Guitarra", "guitar", 0), pdf("b", "src", "Bajo", "bass", 1), pdf("v", "src", "Voz", "vocals", 2)],
      mine: [pdf("mb", "mine", "bajo", "bass", 0)],
    });

  it("counts the PDFs the song lacks (duplicates out) and offers to copy them (AC18, AC20)", async () => {
    withPdfs();
    renderModal();
    expect(await screen.findByText("Adds chords, tempo, time signature, album, 1 more, 2 PDFs")).toBeTruthy();
    expect(getSheetMusicForSongs).toHaveBeenCalledWith(["src", "mine"]);
    expect(screen.getByRole("button", { name: "Copy 2 sheet music PDFs from Band A" })).toBeTruthy();
  });

  it("asks first, then copies, toasts and recounts (AC19)", async () => {
    withPdfs();
    vi.mocked(copySheetMusicToSong).mockResolvedValue({ copied: 2, skipped: 1, failed: 0 });
    const { onSave } = renderModal();
    fireEvent.click(await screen.findByRole("button", { name: "Copy 2 sheet music PDFs from Band A" }));
    expect(screen.getByText("Copy sheet music?")).toBeTruthy();
    expect(screen.getByText(/2 PDFs from Band A are copied to this song right away/)).toBeTruthy();
    expect(copySheetMusicToSong).not.toHaveBeenCalled();

    const calls = vi.mocked(getSheetMusicForSongs).mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Copy sheet music (2)" }));
    await waitFor(() => expect(copySheetMusicToSong).toHaveBeenCalledWith("src", { songId: "mine", bandId: 7 }));
    expect(await screen.findByText("2 PDFs copied")).toBeTruthy();
    await waitFor(() => expect(vi.mocked(getSheetMusicForSongs).mock.calls.length).toBeGreaterThan(calls));
    expect(onSave).not.toHaveBeenCalled();
  });

  it("Cancel in the confirmation copies nothing", async () => {
    withPdfs();
    renderModal();
    fireEvent.click(await screen.findByRole("button", { name: "Copy 2 sheet music PDFs from Band A" }));
    const dialogs = screen.getAllByRole("button", { name: "Cancel" });
    fireEvent.click(dialogs[dialogs.length - 1]);
    await waitFor(() => expect(screen.queryByText("Copy sheet music?")).toBeNull());
    expect(copySheetMusicToSong).not.toHaveBeenCalled();
  });

  it("a partial copy warns with the count", async () => {
    withPdfs();
    vi.mocked(copySheetMusicToSong).mockResolvedValue({ copied: 1, skipped: 1, failed: 1 });
    renderModal();
    fireEvent.click(await screen.findByRole("button", { name: "Copy 2 sheet music PDFs from Band A" }));
    fireEvent.click(screen.getByRole("button", { name: "Copy sheet music (2)" }));
    expect(await screen.findByText("Copied 1 of 2 PDFs. Try again for the rest.")).toBeTruthy();
  });

  it("a version that brings only PDFs is shown, with Fill and Replace disabled", async () => {
    vi.mocked(getSongsByIds).mockResolvedValue([{ ...bandSong, id: "src", band_id: 8 }]);
    withPdfs();
    renderModal();
    expect(await screen.findByText("Adds 2 PDFs")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Fill this song's empty fields/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: /Replace this song's fields/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("no button when the song already has every PDF", async () => {
    vi.mocked(getSheetMusicForSongs).mockResolvedValue({
      src: [pdf("b", "src", "Bajo", "bass")],
      mine: [pdf("mb", "mine", "Bajo", "bass")],
    });
    renderModal();
    await screen.findByText("Adds chords, tempo, time signature, album, 1 more");
    expect(screen.queryByRole("button", { name: /sheet music PDF/ })).toBeNull();
  });
});

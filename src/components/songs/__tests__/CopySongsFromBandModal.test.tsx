// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { bandContext, renderApp, testBand } from "../../../test/renderApp";
import type { Song, SongMatchRow } from "../../../services/songsService";
import { PermissionError } from "../../../services/permissionError";

vi.mock("../../../services/songsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../services/songsService")>()),
  createSongs: vi.fn(),
  getSongsForBands: vi.fn(),
  getSongsByIds: vi.fn(),
}));

vi.mock("../../../services/songSheetMusicService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../services/songSheetMusicService")>()),
  getSheetMusicSummary: vi.fn(),
  copySheetMusicToSong: vi.fn(),
}));

const { createSongs, getSongsForBands, getSongsByIds } = await import("../../../services/songsService");
const { getSheetMusicSummary, copySheetMusicToSong, summarizeSheetMusic } = await import(
  "../../../services/songSheetMusicService"
);
const { CopySongsFromBandModal } = await import("../CopySongsFromBandModal");

const light = (id: string, band_id: number, title: string, artist?: string, extra: Partial<SongMatchRow> = {}) =>
  ({ id, band_id, title, artist, ...extra }) as SongMatchRow;

const full = (id: string, title: string, extra: Partial<Song> = {}): Song => ({
  id,
  user_id: "someone",
  band_id: 8,
  title,
  created_at: "2026-01-01T00:00:00Z",
  ...extra,
});

const lunesSongs = [
  light("a", 8, "Persiana Americana", "Soda Stereo", { key: "Em", tempo: 120 }),
  light("b", 8, "Lamento boliviano", "Enanitos Verdes"),
  light("c", 8, "Oye como va", "Santana"),
  light("d", 8, "¿Dónde están los ladrones?", "Shakira"),
];
const otraSongs = [light("z", 9, "Zombie", "The Cranberries")];

function renderModal({ targetSongs = [{ id: "mine", title: "Oye Cómo Va", artist: "Santana" }] } = {}) {
  const onCopied = vi.fn();
  const onClose = vi.fn();
  renderApp(
    <CopySongsFromBandModal
      isOpen
      onClose={onClose}
      targetBand={{ id: 7, name: "Current" }}
      sourceBands={[testBand(9, "Otra"), testBand(8, "Los Lunes")]}
      targetSongs={targetSongs}
      onCopied={onCopied}
    />,
    { ctx: bandContext(), path: "/songs" }
  );
  return { onCopied, onClose };
}

const checkbox = (name: RegExp) => screen.getByRole("checkbox", { name });
const copyButton = () => screen.getByRole("button", { name: /^Copy/ });

beforeEach(() => {
  vi.mocked(getSheetMusicSummary).mockReset().mockResolvedValue(new Map());
  vi.mocked(copySheetMusicToSong).mockReset().mockResolvedValue({ copied: 0, skipped: 0, failed: 0 });
  vi.mocked(createSongs).mockReset().mockImplementation(async (inputs) => inputs.map((_, i) => full(`n${i}`, "x")));
  vi.mocked(getSongsForBands)
    .mockReset()
    .mockImplementation(async (ids) => (ids[0] === 8 ? lunesSongs : otraSongs));
  vi.mocked(getSongsByIds)
    .mockReset()
    .mockImplementation(async (ids) =>
      ids.map((id) =>
        full(id, lunesSongs.find((s) => s.id === id)?.title ?? id, {
          key: "Bm",
          original_key: "Am",
          lyrics: "la la",
          has_backing_tracks: true,
          timing_data: { sections: [] } as unknown as Song["timing_data"],
        })
      )
    );
});

describe("CopySongsFromBandModal (Phase 2)", () => {
  it("lists the first band by name, sorted by title, marking songs already here (AC9)", async () => {
    renderModal();
    await screen.findByText("Lamento boliviano — Enanitos Verdes");
    expect(getSongsForBands).toHaveBeenCalledWith([8]);
    expect((screen.getByLabelText("From") as HTMLSelectElement).value).toBe("8");

    const titles = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(titles[0]).toContain("¿Dónde están los ladrones?");
    expect(titles[1]).toContain("Lamento boliviano");
    expect(titles[2]).toContain("Oye como va");
    expect(titles[2]).toContain("Already here");
    expect(titles[3]).toContain("Persiana Americana");
    expect(titles[3]).toContain("Em · 120 BPM");
    expect((checkbox(/Oye como va/) as HTMLInputElement).checked).toBe(false);
    expect((copyButton() as HTMLButtonElement).disabled).toBe(true);
  });

  it("copies the checked songs in one insert with the copy fields, then toasts and closes (AC10)", async () => {
    const { onCopied, onClose } = renderModal();
    await screen.findByText(/Persiana Americana/);
    fireEvent.click(checkbox(/Persiana Americana/));
    fireEvent.click(checkbox(/Lamento boliviano/));
    expect(screen.getByText("2 selected")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Copy 2 songs" }));
    await waitFor(() => expect(createSongs).toHaveBeenCalledTimes(1));
    expect(getSongsByIds).toHaveBeenCalledWith(expect.arrayContaining(["a", "b"]));
    const inputs = vi.mocked(createSongs).mock.calls[0][0];
    expect(inputs.map((i) => i.title)).toEqual(["Lamento boliviano", "Persiana Americana"]);
    for (const input of inputs) {
      expect(input).toMatchObject({ band_id: 7, key: "Bm", original_key: "Am", lyrics: "la la" });
      expect(input).not.toHaveProperty("has_backing_tracks");
      expect(input).not.toHaveProperty("timing_data");
    }
    expect(await screen.findByText("2 songs copied")).toBeTruthy();
    expect(onCopied).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("Select all picks the visible songs not already here; search filters", async () => {
    renderModal();
    await screen.findByText(/Persiana Americana/);
    fireEvent.click(checkbox(/Select all/));
    expect(screen.getByText("3 selected")).toBeTruthy();
    expect((checkbox(/Oye como va/) as HTMLInputElement).checked).toBe(false);

    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "soda" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "nothing like this" } });
    expect(screen.getByText("No songs match your search.")).toBeTruthy();
  });

  it("an already-here song can still be checked", async () => {
    renderModal();
    await screen.findByText(/Oye como va/);
    fireEvent.click(checkbox(/Oye como va/));
    expect(screen.getByRole("button", { name: "Copy 1 song" })).toBeTruthy();
  });

  it("switching band loads it and clears the selection", async () => {
    renderModal();
    await screen.findByText(/Persiana Americana/);
    fireEvent.click(checkbox(/Persiana Americana/));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "9" } });
    await screen.findByText("Zombie — The Cranberries");
    expect(getSongsForBands).toHaveBeenLastCalledWith([9]);
    expect(screen.getByText("0 selected")).toBeTruthy();
  });

  it("a failed insert toasts, copies nothing and keeps the dialog (AC10)", async () => {
    vi.mocked(createSongs).mockRejectedValue(new Error("boom"));
    const { onCopied, onClose } = renderModal();
    await screen.findByText(/Persiana Americana/);
    fireEvent.click(checkbox(/Persiana Americana/));
    fireEvent.click(screen.getByRole("button", { name: "Copy 1 song" }));
    expect(await screen.findByText("Couldn't copy the songs. Nothing was copied.")).toBeTruthy();
    expect(onCopied).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText("Persiana Americana — Soda Stereo")).toBeTruthy();
  });

  it("an RLS refusal toasts the no-permission message", async () => {
    vi.mocked(createSongs).mockRejectedValue(new PermissionError("songs.insert"));
    renderModal();
    await screen.findByText(/Persiana Americana/);
    fireEvent.click(checkbox(/Persiana Americana/));
    fireEvent.click(screen.getByRole("button", { name: "Copy 1 song" }));
    expect(await screen.findByText("You don't have permission to do that in this band")).toBeTruthy();
  });

  it("a failed load shows Retry, which reads again", async () => {
    vi.mocked(getSongsForBands).mockRejectedValueOnce(new Error("offline"));
    renderModal();
    expect(await screen.findByText(/Couldn't load that band's songs\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByText(/Persiana Americana/);
    expect(getSongsForBands).toHaveBeenCalledTimes(2);
  });

  it("an empty band says so", async () => {
    vi.mocked(getSongsForBands).mockResolvedValue([]);
    renderModal();
    expect(await screen.findByText("This band has no songs.")).toBeTruthy();
  });
});

describe("CopySongsFromBandModal — also copy their sheet music (Phase 4, §2.16, AC23)", () => {
  beforeEach(() => {
    // Persiana has 2 PDFs, Lamento 1, the rest none.
    vi.mocked(getSheetMusicSummary).mockResolvedValue(
      summarizeSheetMusic([
        { song_id: "a", instrument: "guitar", name: "Guitarra" },
        { song_id: "a", instrument: "bass", name: "Bajo" },
        { song_id: "b", instrument: null, name: "Partitura" },
      ])
    );
    // The insert answers in order, with the titles it was given.
    vi.mocked(createSongs).mockImplementation(async (inputs) => inputs.map((input, i) => full(`n${i}`, input.title)));
  });

  it("shows each song's PDFs and, once selected, the option checked with their total", async () => {
    renderModal();
    expect(await screen.findByText("Em · 120 BPM · 2 PDFs")).toBeTruthy();
    expect(getSheetMusicSummary).toHaveBeenCalledWith(8);
    expect(screen.queryByRole("checkbox", { name: /Also copy their sheet music/ })).toBeNull();

    fireEvent.click(checkbox(/¿Dónde están/));
    expect(screen.queryByRole("checkbox", { name: /Also copy their sheet music/ })).toBeNull();
    fireEvent.click(checkbox(/Persiana Americana/));
    fireEvent.click(checkbox(/Lamento boliviano/));
    expect((checkbox(/Also copy their sheet music \(3 PDFs\)/) as HTMLInputElement).checked).toBe(true);
  });

  it("copies each new song's PDFs from its source, one song at a time, then one toast", async () => {
    vi.mocked(copySheetMusicToSong).mockImplementation(async (source) =>
      source === "a" ? { copied: 2, skipped: 0, failed: 0 } : { copied: 1, skipped: 0, failed: 0 }
    );
    const { onCopied } = renderModal();
    await screen.findByText(/Persiana Americana/);
    fireEvent.click(checkbox(/Persiana Americana/));
    fireEvent.click(checkbox(/Lamento boliviano/));
    fireEvent.click(checkbox(/¿Dónde están/));
    fireEvent.click(screen.getByRole("button", { name: "Copy 3 songs" }));

    expect(await screen.findByText("3 songs copied with 3 PDFs")).toBeTruthy();
    // Sorted: ¿Dónde (n0, no PDFs), Lamento (n1), Persiana (n2).
    expect(vi.mocked(copySheetMusicToSong).mock.calls).toEqual([
      ["b", { songId: "n1", bandId: 7 }],
      ["a", { songId: "n2", bandId: 7 }],
    ]);
    expect(onCopied).toHaveBeenCalled();
  });

  it("unchecked: only the songs", async () => {
    renderModal();
    await screen.findByText(/Persiana Americana/);
    fireEvent.click(checkbox(/Persiana Americana/));
    fireEvent.click(checkbox(/Also copy their sheet music/));
    fireEvent.click(screen.getByRole("button", { name: "Copy 1 song" }));
    expect(await screen.findByText("1 song copied")).toBeTruthy();
    expect(copySheetMusicToSong).not.toHaveBeenCalled();
  });

  it("PDF failures keep the songs and are counted in a warning", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(copySheetMusicToSong).mockImplementation(async (source) => {
      if (source === "b") throw new Error("boom");
      return { copied: 1, skipped: 0, failed: 1 };
    });
    renderModal();
    await screen.findByText(/Persiana Americana/);
    fireEvent.click(checkbox(/Persiana Americana/));
    fireEvent.click(checkbox(/Lamento boliviano/));
    fireEvent.click(screen.getByRole("button", { name: "Copy 2 songs" }));
    expect(
      await screen.findByText("2 songs copied, but 2 of 3 PDFs couldn't be copied. Copy them from Edit Song.")
    ).toBeTruthy();
  });

  it("a failed summary read only hides the option", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(getSheetMusicSummary).mockRejectedValue(new Error("offline"));
    renderModal();
    await screen.findByText(/Persiana Americana/);
    await waitFor(() => expect(warn).toHaveBeenCalled());
    fireEvent.click(checkbox(/Persiana Americana/));
    expect(screen.queryByRole("checkbox", { name: /Also copy their sheet music/ })).toBeNull();
    warn.mockRestore();
  });
});

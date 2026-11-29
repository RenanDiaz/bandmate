// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { bandContext, renderApp } from "../../test/renderApp";

/** Several PDFs in one go, uploaded one at a time (sheet music spec PR 2.1, AC11). */
const mocks = vi.hoisted(() => ({
  addSheetMusic: vi.fn(),
  getSheetMusicForSong: vi.fn(async () => []),
}));

vi.mock("../../services/songSheetMusicService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/songSheetMusicService")>()),
  addSheetMusic: mocks.addSheetMusic,
  getSheetMusicForSong: mocks.getSheetMusicForSong,
}));
vi.mock("../../lib/pdfPageCount", () => ({ countPdfPages: vi.fn(async () => null) }));
vi.mock("../PageTimingSyncModal", () => ({ default: () => null }));

import SheetMusicUpload from "../SheetMusicUpload";

const pdf = (name: string) => new File(["%PDF-1.4"], name, { type: "application/pdf" });

function pickFiles(files: File[]) {
  const input = document.body.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files } });
}

beforeEach(() => {
  mocks.addSheetMusic.mockReset();
  mocks.getSheetMusicForSong.mockClear();
});

describe("SheetMusicUpload with several files", () => {
  it("suggests a name and instrument per file, uploads them in order and closes", async () => {
    mocks.addSheetMusic.mockResolvedValue({});
    const onUpdate = vi.fn();
    renderApp(<SheetMusicUpload songId="song-1" bandId={7} songTitle="De música ligera" onUpdate={onUpdate} />, {
      ctx: bandContext(),
    });

    fireEvent.click(await screen.findByRole("button", { name: /Upload PDF/ }));
    pickFiles([pdf("De_musica_ligera - bajo.pdf"), pdf("Guitarra.pdf"), new File(["x"], "notes.txt", { type: "text/plain" })]);

    expect((screen.getAllByLabelText("Name") as HTMLInputElement[]).map((i) => i.value)).toEqual(["Bajo", "Guitarra"]);
    expect((screen.getAllByLabelText("Instrument") as HTMLSelectElement[]).map((s) => s.value)).toEqual([
      "bass",
      "guitar",
    ]);
    expect(screen.getByText(/Skipped \(not a PDF or over 50 MB\): notes\.txt/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Upload 2 PDFs" }));

    await waitFor(() => expect(mocks.addSheetMusic).toHaveBeenCalledTimes(2));
    expect(mocks.addSheetMusic.mock.calls.map((call) => call[1])).toEqual([
      { bandId: 7, songId: "song-1", name: "Bajo", instrument: "bass" },
      { bandId: 7, songId: "song-1", name: "Guitarra", instrument: "guitar" },
    ]);
    await waitFor(() => expect(screen.queryByLabelText("Name")).toBeNull());
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  it("keeps a failed file for Retry and doesn't upload the saved ones again", async () => {
    mocks.addSheetMusic.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("network")).mockResolvedValue({});
    renderApp(<SheetMusicUpload songId="song-1" bandId={7} />, { ctx: bandContext() });

    fireEvent.click(await screen.findByRole("button", { name: /Upload PDF/ }));
    pickFiles([pdf("Bass.pdf"), pdf("Drums.pdf")]);
    fireEvent.click(screen.getByRole("button", { name: "Upload 2 PDFs" }));

    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(screen.getByText(/1 file couldn't be uploaded/)).toBeTruthy();
    expect(screen.getByLabelText("Uploaded")).toBeTruthy();
    expect(screen.getByLabelText("Upload failed")).toBeTruthy();

    fireEvent.click(retry);
    await waitFor(() => expect(mocks.addSheetMusic).toHaveBeenCalledTimes(3));
    expect(mocks.addSheetMusic.mock.calls[2][1]).toMatchObject({ name: "Drums", instrument: "drums" });
    await waitFor(() => expect(screen.queryByLabelText("Name")).toBeNull());
  });
});

// @vitest-environment jsdom
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { bandContext, renderApp } from "../../../test/renderApp";
import type { Song } from "../../../services/songsService";
import { summarizeSheetMusic } from "../../../services/songSheetMusicService";

/** Band-wide import: pick → review → upload (sheet music spec PR 2.2, AC12–AC14). */
const mocks = vi.hoisted(() => {
  // jsdom has no folder picker; Chrome, Safari and Firefox do.
  if (!("webkitdirectory" in HTMLInputElement.prototype)) {
    Object.defineProperty(HTMLInputElement.prototype, "webkitdirectory", { value: false, writable: true });
  }
  return { addSheetMusic: vi.fn() };
});

vi.mock("../../../services/songSheetMusicService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../services/songSheetMusicService")>()),
  addSheetMusic: mocks.addSheetMusic,
}));

import { ImportSheetMusicModal } from "../ImportSheetMusicModal";

const songs = [
  { id: "ligera", band_id: 7, user_id: "u", title: "De Música Ligera", artist: "Soda Stereo" },
  { id: "persiana", band_id: 7, user_id: "u", title: "Persiana Americana", artist: "Soda Stereo" },
  { id: "lamento", band_id: 7, user_id: "u", title: "Lamento boliviano", artist: "Enanitos Verdes" },
] as Song[];

const pdf = (name: string) => new File(["%PDF-1.4"], name, { type: "application/pdf" });

function renderModal(onImported = vi.fn()) {
  const summary = summarizeSheetMusic([{ song_id: "ligera", instrument: "bass", name: "Bajo" }]);
  renderApp(
    <ImportSheetMusicModal
      isOpen
      onClose={vi.fn()}
      bandId={7}
      songs={songs}
      summary={summary}
      onImported={onImported}
    />,
    { ctx: bandContext() }
  );
  return onImported;
}

function pick(files: File[]) {
  const input = document.body.querySelector('input[type="file"][multiple]') as HTMLInputElement;
  fireEvent.change(input, { target: { files } });
}

beforeEach(() => mocks.addSheetMusic.mockReset());

describe("ImportSheetMusicModal", () => {
  it("makes the folder input a directory picker when the modal opens after mounting closed", async () => {
    // Like SongsView: mounted closed, opened later.
    let open: () => void = () => {};
    function Host() {
      const [isOpen, setIsOpen] = useState(false);
      open = () => setIsOpen(true);
      return (
        <ImportSheetMusicModal isOpen={isOpen} onClose={vi.fn()} bandId={7} songs={songs} summary={null} onImported={vi.fn()} />
      );
    }
    renderApp(<Host />, { ctx: bandContext() });
    await act(async () => open());

    await screen.findByText("Choose a folder");
    const folderInput = document.body.querySelector('input[type="file"]:not([multiple])');
    expect(folderInput?.hasAttribute("webkitdirectory")).toBe(true);
  });

  it("matches files to songs, skips duplicates and unmatched, and uploads the rest", async () => {
    mocks.addSheetMusic.mockResolvedValue({});
    const onImported = renderModal();

    pick([pdf("De musica ligera - bajo.pdf"), pdf("SODA_Persiana_Americana_GTR.pdf"), pdf("Ensayo.pdf")]);

    expect(await screen.findByText("3 files · 1 ready to upload")).toBeTruthy();
    expect(screen.getByText("Already uploaded")).toBeTruthy();
    expect(screen.getByText("No match")).toBeTruthy();

    // Give the unmatched file a song: it becomes included.
    const songSelects = screen.getAllByLabelText("Song") as HTMLSelectElement[];
    fireEvent.change(songSelects[2], { target: { value: "lamento" } });
    expect(screen.getByText("3 files · 2 ready to upload")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Upload 2 PDFs/ }));

    await waitFor(() => expect(mocks.addSheetMusic).toHaveBeenCalledTimes(2));
    expect(mocks.addSheetMusic.mock.calls.map((call) => call[1])).toEqual([
      { bandId: 7, songId: "persiana", name: "GTR", instrument: "guitar" },
      { bandId: 7, songId: "lamento", name: "Ensayo", instrument: undefined },
    ]);
    expect(await screen.findByText("2 PDFs uploaded")).toBeTruthy();
    expect(screen.getByText("1 skipped")).toBeTruthy();
    expect(onImported).toHaveBeenCalledTimes(1);
  });

  it("keeps failures for a retry that sends only the failed file", async () => {
    mocks.addSheetMusic.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("network")).mockResolvedValue({});
    renderModal();

    pick([pdf("Persiana americana - guitarra.pdf"), pdf("Lamento boliviano - bajo.pdf")]);
    fireEvent.click(await screen.findByRole("button", { name: /Upload 2 PDFs/ }));

    expect(await screen.findByText("1 PDF uploaded")).toBeTruthy();
    expect(screen.getByText("1 couldn't be uploaded")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Retry the failed one/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Upload PDF/ }));

    await waitFor(() => expect(mocks.addSheetMusic).toHaveBeenCalledTimes(3));
    expect(mocks.addSheetMusic.mock.calls[2][1]).toMatchObject({ songId: "lamento", name: "Bajo" });
    expect(await screen.findByText("2 PDFs uploaded")).toBeTruthy();
  });
});

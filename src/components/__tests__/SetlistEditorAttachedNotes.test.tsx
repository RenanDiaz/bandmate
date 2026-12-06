// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import type { Setlist, SetlistItem } from "../../services/setlistsService";
import type { Song } from "../../services/songsService";
import { bandContext, renderApp, testBand } from "../../test/renderApp";
import SetlistEditor from "../SetlistEditor";
import { getBandSetlists, getSetlist, updateSetlist } from "../../services/setlistsService";
import { getBandSongs } from "../../services/songsService";
import { getBandShows } from "../../services/showsService";

vi.mock("react-pdf", () => ({ Document: () => null, Page: () => null, pdfjs: { GlobalWorkerOptions: {} } }));
vi.mock("../../lib/pdfWorker", () => ({}));
vi.mock("../../services/setlistsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/setlistsService")>()),
  getSetlist: vi.fn(),
  getBandSetlists: vi.fn(),
  updateSetlist: vi.fn(),
}));
vi.mock("../../services/songsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/songsService")>()),
  getBandSongs: vi.fn(),
}));
vi.mock("../../services/showsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/showsService")>()),
  getBandShows: vi.fn(),
}));

const song = (id: string, title: string): Song => ({
  id,
  band_id: 7,
  user_id: "u",
  title,
  artist: "Band",
  duration: 180,
  created_at: "2026-01-01T00:00:00Z",
});

const SONGS = [song("a", "Alpha"), song("b", "Bravo"), song("c", "Charlie"), song("d", "Delta"), song("e", "Echo")];

function setlistWith(songs: SetlistItem[]): Setlist {
  return {
    id: "sl1",
    band_id: 7,
    user_id: "u",
    name: "Friday",
    songs,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };
}

const plain = (id: string, position: number): SetlistItem => ({ type: "song", song_id: id, position, notes: "" });
function renderEditor(setlist: Setlist) {
  vi.mocked(getSetlist).mockResolvedValue(setlist);
  vi.mocked(updateSetlist).mockResolvedValue(setlist);
  const ctx = bandContext({ selectedBand: { ...testBand(7), user_role: "member" } });
  renderApp(
    <Routes>
      <Route path="/setlists/:setlistId/edit" element={<SetlistEditor />} />
      <Route path="/setlists" element={<div>setlists page</div>} />
    </Routes>,
    { ctx, path: "/setlists/sl1/edit" }
  );
}

function openRowMenu(name: string | RegExp) {
  fireEvent.click(screen.getAllByRole("button", { name })[0]);
  return screen.getByRole("menu");
}

async function savedSongs() {
  fireEvent.click(screen.getByRole("button", { name: /Save Setlist/ }));
  await waitFor(() => expect(updateSetlist).toHaveBeenCalled());
  return vi.mocked(updateSetlist).mock.calls[0][1].songs ?? [];
}

const order = (items: SetlistItem[]) =>
  items.map((item) => {
    if (item.type === "song") return item.song_id;
    if (item.type === "note") return item.attached ? `${item.label}:${item.attached.side}:${item.attached.song_id}` : item.label;
    return item.type;
  });

const note = (label: string, position: number, attachedTo?: string, side: "before" | "after" = "before"): SetlistItem => ({
  type: "note",
  id: `note-${label}`,
  label,
  position,
  ...(attachedTo ? { attached: { song_id: attachedTo, side } } : {}),
});

beforeEach(() => {
  localStorage.clear();
  vi.mocked(getBandSongs).mockResolvedValue(SONGS);
  vi.mocked(getBandSetlists).mockResolvedValue([]);
  vi.mocked(getBandShows).mockResolvedValue([]);
});

afterEach(() => {
  vi.clearAllMocks();
});

async function addNote(songTitle: string, entry: "Add note before" | "Add note after", label: string) {
  const menu = openRowMenu(`More actions for ${songTitle}`);
  fireEvent.click(within(menu).getByRole("menuitem", { name: entry }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: label } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

describe("SetlistEditor attached notes (setlist-attached-notes.md)", () => {
  it("adds notes before and after a song, drawn in its block, and saves them attached (AC1)", async () => {
    renderEditor(setlistWith([plain("a", 0), plain("b", 1), plain("c", 2)]));
    await screen.findByText("Charlie");

    await addNote("Bravo", "Add note before", "Drop D");
    await addNote("Bravo", "Add note after", "Back to standard");

    const rows = screen.getAllByTestId("attached-note");
    expect(rows.map((row) => [row.getAttribute("data-side"), row.textContent])).toEqual([
      ["before", "Note before Bravo: Drop D"],
      ["after", "Note after Bravo: Back to standard"],
    ]);
    // Alpha, Bravo's block, Charlie: the notes are not sortables of their own.
    expect(document.querySelectorAll("[aria-roledescription='sortable']")).toHaveLength(3);

    expect(order(await savedSongs())).toEqual(["a", "Drop D:before:b", "b", "Back to standard:after:b", "c"]);
  });

  it("moves the song with its notes from the row menu (AC2)", async () => {
    renderEditor(setlistWith([plain("a", 0), note("Drop D", 1, "b"), plain("b", 2), note("Std", 3, "b", "after")]));
    await screen.findByText("Bravo");
    const menu = openRowMenu("More actions for Bravo");
    fireEvent.click(within(menu).getByRole("menuitem", { name: /Move to top/ }));
    expect(order(await savedSongs())).toEqual(["Drop D:before:b", "b", "Std:after:b", "a"]);
  });

  it("attaches a free note to the next song and detaches it (AC3)", async () => {
    renderEditor(setlistWith([plain("a", 0), note("Capo 2", 1), plain("b", 2), { type: "break", id: "brk", label: "Break", position: 3 }]));
    await screen.findByText("Bravo");

    let menu = openRowMenu("More actions for Capo 2");
    expect(within(menu).getByRole("menuitem", { name: "Attach to previous song" })).toBeTruthy();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Attach to next song" }));
    expect(screen.getByTestId("attached-note").getAttribute("data-side")).toBe("before");

    menu = openRowMenu("More actions for Capo 2");
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Detach from song" }));
    expect(screen.queryByTestId("attached-note")).toBeNull();
    expect(order(await savedSongs())).toEqual(["a", "Capo 2", "b", "break"]);
  });

  it("removing the song removes its notes; the entry says so (AC4)", async () => {
    renderEditor(setlistWith([note("Drop D", 0, "a"), plain("a", 1), note("Std", 2, "a", "after"), note("Free", 3), plain("b", 4)]));
    await screen.findByText("Bravo");
    const menu = openRowMenu("More actions for Alpha");
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Remove with 2 notes" }));
    expect(order(await savedSongs())).toEqual(["Free", "b"]);
  });

  it("keeps a note attached when its text is edited", async () => {
    renderEditor(setlistWith([note("Drop D", 0, "a"), plain("a", 1)]));
    await screen.findByText("Alpha");
    fireEvent.click(within(screen.getByTestId("attached-note")).getByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "Drop C" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(order(await savedSongs())).toEqual(["Drop C:before:a", "a"]);
  });
});

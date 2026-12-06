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
const member = (id: string, position: number, medleyId: string, label?: string): SetlistItem => ({
  type: "song",
  song_id: id,
  position,
  notes: "",
  medley: label ? { id: medleyId, label } : { id: medleyId },
});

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

const medleyOf = (items: SetlistItem[]) =>
  items.map((item) => (item.type === "song" ? `${item.song_id}${item.medley ? `@${item.medley.label ?? "-"}` : ""}` : item.type));

beforeEach(() => {
  localStorage.clear();
  vi.mocked(getBandSongs).mockResolvedValue(SONGS);
  vi.mocked(getBandSetlists).mockResolvedValue([]);
  vi.mocked(getBandShows).mockResolvedValue([]);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("SetlistEditor medleys", () => {
  it("Join with next song creates a medley, opens its name input and saves the label on every member", async () => {
    renderEditor(setlistWith([plain("a", 0), plain("b", 1), plain("c", 2)]));
    await screen.findByText("Charlie");

    const menu = openRowMenu("More actions for Alpha");
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Join with next song" }));

    const input = await screen.findByRole("textbox", { name: "Medley name" });
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: "Pair" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);

    const card = screen.getByTestId("medley-card");
    expect(within(card).getByText("Pair")).toBeTruthy();
    expect(within(card).getByText("2 songs · 6:00")).toBeTruthy();

    expect(medleyOf(await savedSongs())).toEqual(["a@Pair", "b@Pair", "c"]);
  });

  it("is not offered before a special item or on a member other than the last", async () => {
    renderEditor(
      setlistWith([member("a", 0, "m"), member("b", 1, "m"), { type: "break", id: "brk", label: "Break", position: 2 }, plain("c", 3)])
    );
    await screen.findByText("Charlie");
    let menu = openRowMenu("More actions for Alpha");
    expect(within(menu).queryByRole("menuitem", { name: "Join with next song" })).toBeNull();
    expect(within(menu).getByRole("menuitem", { name: "Leave medley" })).toBeTruthy();
    fireEvent.keyDown(menu, { key: "Escape" });
    menu = openRowMenu("More actions for Bravo");
    expect(within(menu).queryByRole("menuitem", { name: "Join with next song" })).toBeNull();
  });

  it("members have no drag handle: the medley is one sortable block", async () => {
    renderEditor(setlistWith([plain("a", 0), member("b", 1, "m"), member("c", 2, "m"), plain("d", 3)]));
    await screen.findByText("Delta");
    // Alpha, the medley block, Delta.
    expect(document.querySelectorAll("[aria-roledescription='sortable']")).toHaveLength(3);
  });

  it("leaving a two-song medley dissolves it with a toast", async () => {
    renderEditor(setlistWith([member("a", 0, "m", "Pair"), member("b", 1, "m", "Pair"), plain("c", 2)]));
    await screen.findByText("Charlie");
    const menu = openRowMenu("More actions for Bravo");
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Leave medley" }));
    expect(await screen.findByText(/a medley needs two songs/)).toBeTruthy();
    expect(screen.queryByTestId("medley-card")).toBeNull();
    expect(medleyOf(await savedSongs())).toEqual(["a", "b", "c"]);
  });

  it("moves a member inside its medley from its menu, and ungroups from the header menu", async () => {
    renderEditor(setlistWith([member("a", 0, "m"), member("b", 1, "m"), member("c", 2, "m"), plain("d", 3)]));
    await screen.findByText("Delta");
    let menu = openRowMenu("More actions for Charlie");
    expect(within(menu).queryByRole("menuitem", { name: "Move to top" })).toBeNull();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Move up in medley" }));

    menu = openRowMenu(/More actions for medley/);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Ungroup" }));
    expect(screen.queryByTestId("medley-card")).toBeNull();
    expect(medleyOf(await savedSongs())).toEqual(["a", "c", "b", "d"]);
  });

  it("Remove medley asks first, then removes the members", async () => {
    renderEditor(setlistWith([member("a", 0, "m"), member("b", 1, "m"), plain("c", 2)]));
    await screen.findByText("Charlie");
    const menu = openRowMenu(/More actions for medley/);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Remove medley" }));
    expect(screen.getByText(/Its 2 songs will be removed/)).toBeTruthy();
    const removeButtons = screen.getAllByRole("button", { name: "Remove medley" });
    fireEvent.click(removeButtons[removeButtons.length - 1]);
    expect(medleyOf(await savedSongs())).toEqual(["c"]);
  });

  it("the picker's Add as medley appends the selection as one medley, in selection order", async () => {
    renderEditor(setlistWith([plain("a", 0)]));
    await screen.findByText("Echo");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Echo" }));
    expect(screen.queryByRole("button", { name: "Add as medley" })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Charlie" }));
    fireEvent.click(screen.getByRole("button", { name: "Add as medley" }));

    const input = await screen.findByRole("textbox", { name: "Medley name" });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(medleyOf(await savedSongs())).toEqual(["a", "e@-", "c@-"]);
  });
});

describe("SetlistEditor: songs added on stage (perform-play-next AC14–AC15)", () => {
  it("badges a song added live; Keep as planned clears its mark on save", async () => {
    const live = { kind: "added" as const, added_at: "2026-12-06T22:00:00Z" };
    renderEditor(setlistWith([plain("a", 0), { ...plain("b", 1), live } as SetlistItem]));
    await screen.findByText("Bravo");
    expect(screen.getByTestId("live-mark-badge").textContent).toContain("Added live");
    const menu = openRowMenu("More actions for Bravo");
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Keep as planned" }));
    expect(screen.queryByTestId("live-mark-badge")).toBeNull();
    const saved = await savedSongs();
    expect(saved[1]).not.toHaveProperty("live");
    expect(saved.map((item) => (item.type === "song" ? item.song_id : item.type))).toEqual(["a", "b"]);
  });

  it("no Keep as planned on a planned song", async () => {
    renderEditor(setlistWith([plain("a", 0), plain("b", 1)]));
    await screen.findByText("Bravo");
    const menu = openRowMenu("More actions for Bravo");
    expect(within(menu).queryByRole("menuitem", { name: "Keep as planned" })).toBeNull();
  });
});

// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { serverRows } from "../../test/performFixtures";
import { bandContext, renderApp, testBand } from "../../test/renderApp";

vi.mock("../../services/setlistsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/setlistsService")>()),
  getSetlist: vi.fn(),
}));
vi.mock("../../services/songsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/songsService")>()),
  getBandSongs: vi.fn(),
}));
vi.mock("../../services/showsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/showsService")>()),
  getShowsBySetlistId: vi.fn(async () => []),
  getUpcomingShowsWithoutSetlist: vi.fn(async () => []),
}));
vi.mock("../../services/songSheetMusicService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/songSheetMusicService")>()),
  getSheetMusicSummary: vi.fn(),
}));
vi.mock("../../services/offlineSetlistService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/offlineSetlistService")>()),
  getSnapshotMeta: vi.fn(async () => null),
  listInterruptedDownloads: vi.fn(async () => []),
  checkForUpdates: vi.fn(async () => ({})),
  subscribe: vi.fn(() => () => {}),
}));
vi.mock("../../services/youtubeService", () => ({ youtubeService: { hasYouTubeAccess: vi.fn(async () => false) } }));
vi.mock("react-pdf", () => ({ Document: () => null, Page: () => null, pdfjs: { GlobalWorkerOptions: {} } }));
vi.mock("../../lib/pdfWorker", () => ({}));

import { getSetlist } from "../../services/setlistsService";
import { getBandSongs } from "../../services/songsService";
import { getSheetMusicSummary, summarizeSheetMusic } from "../../services/songSheetMusicService";
import SetlistDetailView from "../SetlistDetailView";

const rows = serverRows();

const renderDetail = () =>
  renderApp(
    <Routes>
      <Route path="/setlists/:setlistId" element={<SetlistDetailView />} />
    </Routes>,
    { ctx: bandContext({ selectedBand: testBand(rows.setlist.band_id, "The Band") }), path: `/setlists/${rows.setlist.id}` }
  );

const songCard = async (title: string) => {
  const heading = await screen.findByText(title);
  // The card is the nearest ancestor that also holds the row's actions
  let el: HTMLElement | null = heading;
  while (el && !within(el).queryByRole("button", { name: /Start performance here|performance/i })) el = el.parentElement;
  return el!;
};

beforeEach(() => {
  vi.mocked(getSetlist).mockResolvedValue(rows.setlist);
  vi.mocked(getBandSongs).mockResolvedValue(rows.songs);
});

describe("SetlistDetailView sheet music badge", () => {
  it("shows each song's PDF count, none for a song without PDFs", async () => {
    vi.mocked(getSheetMusicSummary).mockResolvedValue(summarizeSheetMusic([{ song_id: "a" }, { song_id: "a" }]));
    renderDetail();
    const [a, b] = rows.songs;
    expect(within(await songCard(a.title)).getByLabelText("2 sheet music PDFs")).toBeTruthy();
    expect(within(await songCard(b.title)).queryByLabelText(/sheet music PDF/)).toBeNull();
    expect(getSheetMusicSummary).toHaveBeenCalledWith(rows.setlist.band_id);
  });

  it("renders without badges when the summary fails to load", async () => {
    vi.mocked(getSheetMusicSummary).mockRejectedValue(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderDetail();
    const [a] = rows.songs;
    expect(within(await songCard(a.title)).queryByLabelText(/sheet music PDF/)).toBeNull();
  });
});

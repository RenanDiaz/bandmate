// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { serverRows, setlistRow } from "../../test/performFixtures";
import { bandContext, renderApp, testBand } from "../../test/renderApp";

vi.mock("../../services/setlistsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/setlistsService")>()),
  getSetlist: vi.fn(),
  updateSetlist: vi.fn(),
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

import { getSetlist, updateSetlist } from "../../services/setlistsService";
import { getBandSongs } from "../../services/songsService";
import { getSheetMusicSummary, summarizeSheetMusic } from "../../services/songSheetMusicService";
import SetlistDetailView from "../SetlistDetailView";

const rows = serverRows();
const [a, b] = rows.songs;
const LIVE = setlistRow([
  { type: "song", song_id: a.id, position: 0 },
  { type: "song", song_id: b.id, position: 1, live: { kind: "encore", added_at: "2026-12-06T23:00:00Z" } },
]);

const renderDetail = (role: "member" | "guest" = "member") =>
  renderApp(
    <Routes>
      <Route path="/setlists/:setlistId" element={<SetlistDetailView />} />
    </Routes>,
    {
      ctx: bandContext({ selectedBand: { ...testBand(LIVE.band_id, "The Band"), user_role: role } }),
      path: `/setlists/${LIVE.id}`,
    }
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSetlist).mockResolvedValue(LIVE);
  vi.mocked(getBandSongs).mockResolvedValue(rows.songs);
  vi.mocked(getSheetMusicSummary).mockResolvedValue(summarizeSheetMusic([]));
});

describe("SetlistDetailView: songs added on stage (perform-play-next Phase 3)", () => {
  it("AC14: badges the song added as an encore", async () => {
    renderDetail();
    await screen.findByText(b.title);
    const badges = screen.getAllByTestId("live-mark-badge");
    expect(badges).toHaveLength(1);
    expect(badges[0].textContent).toContain("Encore");
  });

  it("AC15: Remove songs added live asks first, then saves the setlist without them", async () => {
    vi.mocked(updateSetlist).mockResolvedValue({ ...LIVE, songs: [LIVE.songs[0]], updated_at: "v2" });
    const user = userEvent.setup();
    renderDetail();
    await screen.findByText(b.title);
    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(screen.getByTestId("remove-live-added"));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(b.title)).toBeTruthy();
    expect(updateSetlist).not.toHaveBeenCalled();
    await act(async () => {
      await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    });
    expect(updateSetlist).toHaveBeenCalledWith(LIVE.id, { songs: [{ type: "song", song_id: a.id, position: 0 }] });
    expect(screen.queryByText(b.title)).toBeNull();
    expect(screen.queryByTestId("live-mark-badge")).toBeNull();
  });

  it("a guest sees the badge but no Remove", async () => {
    renderDetail("guest");
    await screen.findByText(b.title);
    await userEvent.setup().click(screen.getByRole("button", { name: "More actions" }));
    expect(screen.queryByTestId("remove-live-added")).toBeNull();
  });
});

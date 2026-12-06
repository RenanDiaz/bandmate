// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import type { PerformanceData } from "../../hooks/useSetlistPerformanceData";
import type { SetlistItem } from "../../services/setlistsService";
import { setlistRow, sheet, song } from "../../test/performFixtures";
import { bandContext, renderApp, testBand } from "../../test/renderApp";
import { PREFERRED_CONTENT_VIEW_KEY } from "../../lib/performPosition";
import { PerformanceView } from "../SetlistPerformanceView";
import { useSetlistPerformanceData } from "../../hooks/useSetlistPerformanceData";

vi.mock("../../hooks/useSetlistPerformanceData", () => ({ useSetlistPerformanceData: vi.fn() }));
vi.mock("../../hooks/usePerformanceSync", () => ({
  usePerformanceSync: () => ({ role: null, isConnected: false, isLoading: false, error: null, playbackTimeMs: 0, isAudioPlaying: false }),
}));
vi.mock("../SyncControls", () => ({ SyncControls: () => <div data-testid="sync-controls" /> }));
vi.mock("../offline/OfflineDownloadAction", () => ({ OfflineDownloadAction: () => <div data-testid="offline-toolbar" /> }));
vi.mock("react-pdf", () => ({ Document: () => null, Page: () => null, pdfjs: { GlobalWorkerOptions: {} } }));
vi.mock("../../lib/pdfWorker", () => ({}));

const a = { ...song("a", "Song a"), lyrics: "la" };
const b = { ...song("b", "Song b"), lyrics: "la" };
const c = { ...song("c", "Song c"), lyrics: "la" };

/** a, then the medley "Pair" of b and c. */
const ITEMS: SetlistItem[] = [
  { type: "song", song_id: "a", position: 0 },
  { type: "song", song_id: "b", position: 1, medley: { id: "m1", label: "Pair" } },
  { type: "song", song_id: "c", position: 2, medley: { id: "m1", label: "Pair" } },
];

function data(overrides: Partial<PerformanceData> = {}): PerformanceData {
  const row = setlistRow(ITEMS);
  return {
    target: { kind: "setlist", setlistId: "s1" },
    status: "ready",
    error: null,
    unavailableOffline: false,
    setlist: row,
    items: row.songs,
    songsById: { a, b, c },
    sheetMusicBySongId: {},
    preferredSheetMusicIds: {},
    preferredInstrument: null,
    resolvePdfUrl: vi.fn(() => new Promise<never>(() => {})),
    selectSheetMusic: vi.fn(),
    saveOrder: vi.fn(),
    onSheetMusicUploaded: vi.fn(),
    retryStaleSheetMusic: vi.fn(),
    playNext: vi.fn(),
    playNextStatus: "idle",
    retryPlayNext: vi.fn(),
    refreshSetlist: vi.fn(async () => undefined),
    copyFromOtherBand: vi.fn(),
    source: "network",
    unavailableSheetMusicIds: new Set(),
    capabilities: { canReorder: true, canUpload: true, canSync: true, canEditNotes: true, canPlayNext: true },
    ...overrides,
  } as PerformanceData;
}

const BAND = { ...testBand(7), user_role: "member" as const };
const ctx = bandContext({ selectedBand: BAND, bands: [BAND] });
const render = () =>
  renderApp(<PerformanceView target={{ kind: "setlist", setlistId: "s1" }} />, { ctx, path: "/setlists/s1/perform" });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe("PerformanceView medleys (setlist-medleys §3.4)", () => {
  it("no badge outside a medley; Up next names the first member with its position", () => {
    vi.mocked(useSetlistPerformanceData).mockReturnValue(data());
    render();
    expect(screen.queryByTestId("medley-badge")).toBeNull();
    expect(screen.getByText("Song b · medley 1/2")).toBeTruthy();
  });

  it("shows the badge on each member and keeps the flat counter", () => {
    vi.mocked(useSetlistPerformanceData).mockReturnValue(data());
    render();
    fireEvent.click(screen.getByText("Next"));
    expect(screen.getByTestId("medley-badge").textContent).toBe("Medley · Pair · 1/2");
    expect(screen.getByText("2 / 3")).toBeTruthy();
    expect(screen.getByText("Song c · medley 2/2")).toBeTruthy();
    fireEvent.click(screen.getByText("Next"));
    expect(screen.getByTestId("medley-badge").textContent).toBe("Medley · Pair · 2/2");
  });

  it("keeps the badge in the sheet view, where Up next is hidden", () => {
    localStorage.setItem(PREFERRED_CONTENT_VIEW_KEY, "sheetMusic");
    vi.mocked(useSetlistPerformanceData).mockReturnValue(
      data({ sheetMusicBySongId: { b: [sheet("p1", "b", 0)] } })
    );
    render();
    fireEvent.click(screen.getByText("Next"));
    expect(screen.getByTestId("medley-badge").textContent).toBe("Medley · Pair · 1/2");
    expect(screen.queryByText(/Up next/)).toBeNull();
  });

  it("an unnamed medley reads 'Medley · 1/2'", () => {
    const unnamed = ITEMS.map((item) => (item.type === "song" && item.medley ? { ...item, medley: { id: "m1" } } : item));
    const row = setlistRow(unnamed);
    vi.mocked(useSetlistPerformanceData).mockReturnValue(data({ setlist: row, items: row.songs }));
    render();
    fireEvent.click(screen.getByText("Next"));
    expect(screen.getByTestId("medley-badge").textContent).toBe("Medley · 1/2");
  });
});

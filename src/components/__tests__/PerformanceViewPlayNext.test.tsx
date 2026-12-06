// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, within } from "@testing-library/react";
import type { PerformanceData } from "../../hooks/useSetlistPerformanceData";
import type { SetlistItem } from "../../services/setlistsService";
import { setlistRow, song } from "../../test/performFixtures";
import { bandContext, renderApp, testBand } from "../../test/renderApp";
import { PerformanceView } from "../SetlistPerformanceView";
import { useSetlistPerformanceData } from "../../hooks/useSetlistPerformanceData";

vi.mock("../../hooks/useSetlistPerformanceData", () => ({ useSetlistPerformanceData: vi.fn() }));
const sync = vi.hoisted(() => ({
  role: null as "host" | "viewer" | null,
  onSongIndexChange: undefined as undefined | ((index: number, position: { itemKey: string | null; itemsUpdatedAt: string | null }) => void),
  syncSongIndex: undefined as unknown as ReturnType<typeof import("vitest").vi.fn>,
}));
vi.mock("../../hooks/usePerformanceSync", () => ({
  usePerformanceSync: (opts: { onSongIndexChange: typeof sync.onSongIndexChange }) => {
    sync.onSongIndexChange = opts.onSongIndexChange;
    return {
      role: sync.role,
      isConnected: sync.role !== null,
      isLoading: false,
      error: null,
      playbackTimeMs: 0,
      isAudioPlaying: false,
      syncSongIndex: sync.syncSongIndex,
    };
  },
}));
vi.mock("../../hooks/usePlayNextLibrary", () => ({
  usePlayNextLibrary: () => ({ songs: [libraryX], status: "ready", retry: vi.fn(), sheetMusic: null }),
}));
vi.mock("../SyncControls", () => ({ SyncControls: () => <div data-testid="sync-controls" /> }));
vi.mock("../offline/OfflineDownloadAction", () => ({ OfflineDownloadAction: () => <div data-testid="offline-toolbar" /> }));
vi.mock("react-pdf", () => ({ Document: () => null, Page: () => null, pdfjs: { GlobalWorkerOptions: {} } }));
vi.mock("../../lib/pdfWorker", () => ({}));

const a = { ...song("a", "Song a"), lyrics: "la" };
const b = { ...song("b", "Song b"), lyrics: "la" };
const c = { ...song("c", "Song c"), lyrics: "la" };
const libraryX = { ...song("x", "Song x"), lyrics: "la" };

const ITEMS: SetlistItem[] = [
  { type: "song", song_id: "a", position: 0 },
  { type: "song", song_id: "b", position: 1 },
  { type: "song", song_id: "c", position: 2 },
];

function data(overrides: Partial<PerformanceData> = {}): PerformanceData {
  const items = overrides.items ?? ITEMS;
  const row = setlistRow(items);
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

const sheet = () => screen.queryByTestId("play-next-sheet");
const rowNamed = (name: string) =>
  within(screen.getByTestId("play-next-sheet"))
    .getAllByTestId("play-next-row")
    .find((row) => row.textContent?.includes(name)) as HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sync.role = null;
  sync.syncSongIndex = vi.fn(async () => undefined);
  // jsdom has no scrollIntoView (the song list scrolls its active row into view).
  Element.prototype.scrollIntoView = vi.fn();
});

describe("PerformanceView Play next (perform-play-next Phase 1)", () => {
  it("AC1–AC3: the button opens the sheet; a library song is inserted after the current one", () => {
    const perf = data();
    vi.mocked(useSetlistPerformanceData).mockReturnValue(perf);
    render();
    fireEvent.click(screen.getByTestId("play-next-button"));
    expect(sheet()).toBeTruthy();
    expect(within(sheet()!).getByText("This setlist")).toBeTruthy();
    fireEvent.click(rowNamed("Song x"));
    expect(perf.playNext).toHaveBeenCalledWith(
      expect.objectContaining({ type: "insert", songId: "x", afterKeys: ["a"], live: expect.objectContaining({ kind: "added" }) }),
      libraryX
    );
    expect(sheet()).toBeNull();
    // Queued, not jumped to: still on the first song.
    expect(screen.getByText("1 / 3")).toBeTruthy();
  });

  it("AC3: a later setlist song is moved, not inserted", () => {
    const perf = data();
    vi.mocked(useSetlistPerformanceData).mockReturnValue(perf);
    render();
    fireEvent.keyDown(window, { key: "n" });
    fireEvent.click(rowNamed("Song c"));
    expect(perf.playNext).toHaveBeenCalledWith({ type: "move", songId: "c", afterKeys: ["a"] }, undefined);
  });

  it("AC4: on the last item Next becomes Encore, and the pick plays at once", () => {
    const perf = data();
    vi.mocked(useSetlistPerformanceData).mockReturnValue(perf);
    const { setContext } = render();
    fireEvent.click(screen.getByTestId("perform-next"));
    fireEvent.click(screen.getByTestId("perform-next"));
    expect(screen.getByText("3 / 3")).toBeTruthy();
    expect(screen.getByTestId("perform-next").textContent).toContain("Encore");
    fireEvent.click(screen.getByTestId("perform-next"));
    expect(within(sheet()!).getByText("Encore: pick a song")).toBeTruthy();
    fireEvent.click(rowNamed("Song x"));
    expect(perf.playNext).toHaveBeenCalledWith(
      expect.objectContaining({ type: "insert", songId: "x", live: expect.objectContaining({ kind: "encore" }) }),
      libraryX
    );
    // The data layer applies the pick: performance mode moves onto it.
    vi.mocked(useSetlistPerformanceData).mockReturnValue(
      data({ items: [...ITEMS, { type: "song", song_id: "x", position: 3 }], songsById: { a, b, c, x: libraryX } })
    );
    // A new context value re-renders the view (the same element would bail out).
    setContext({ ...ctx });
    expect(screen.getByText("4 / 4")).toBeTruthy();
  });

  it("AC7: picking a song already played jumps back to it and saves nothing", () => {
    const perf = data();
    vi.mocked(useSetlistPerformanceData).mockReturnValue(perf);
    render();
    fireEvent.click(screen.getByTestId("perform-next"));
    fireEvent.click(screen.getByTestId("perform-next"));
    fireEvent.keyDown(window, { key: "n" });
    fireEvent.click(within(sheet()!).getByText("Already played (2)"));
    fireEvent.click(rowNamed("Song a"));
    expect(screen.getByText("1 / 3")).toBeTruthy();
    expect(perf.playNext).not.toHaveBeenCalled();
  });

  it("AC8: free order asks at the end of each song; Next again confirms the setlist's next item", () => {
    vi.mocked(useSetlistPerformanceData).mockReturnValue(data());
    render();
    fireEvent.keyDown(window, { key: "l" });
    fireEvent.click(screen.getByTestId("free-order-toggle"));
    expect(screen.getByTestId("free-order-toggle").getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(window, { key: "l" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(within(sheet()!).getByText("Pick the next song")).toBeTruthy();
    expect(within(sheet()!).getByTestId("play-next-continue").textContent).toContain("Song b");
    // The pinned song is not listed again under "This setlist".
    expect(within(sheet()!).queryAllByTestId("play-next-row").map((r) => r.textContent)).not.toContainEqual(
      expect.stringContaining("Song b")
    );
    // A page turner's second press: confirm the highlighted row (next in setlist).
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(sheet()).toBeNull();
    expect(screen.getByText("2 / 3")).toBeTruthy();
    // Saved with the position: it survives a reload.
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? "");
    const saved = keys.find((key) => key.startsWith("bandmate_perform_position_"));
    expect(JSON.parse(localStorage.getItem(saved!)!).freeOrder).toBe(true);
  });

  it("Escape closes the sheet without leaving performance mode", () => {
    vi.mocked(useSetlistPerformanceData).mockReturnValue(data());
    render();
    fireEvent.keyDown(window, { key: "n" });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(sheet()).toBeNull();
    expect(screen.getByTestId("location").textContent).toBe("/setlists/s1/perform");
  });

  it("AC5: a failed save shows Not saved with Retry", () => {
    const perf = data({ playNextStatus: "failed" });
    vi.mocked(useSetlistPerformanceData).mockReturnValue(perf);
    render();
    fireEvent.click(screen.getByTestId("play-next-not-saved"));
    expect(perf.retryPlayNext).toHaveBeenCalled();
  });

  it("AC10: without Play next (guest, offline) there is no button, no Encore and no free order", () => {
    vi.mocked(useSetlistPerformanceData).mockReturnValue(
      data({ capabilities: { canReorder: false, canUpload: false, canSync: true, canEditNotes: false, canPlayNext: false } })
    );
    render();
    expect(screen.queryByTestId("play-next-button")).toBeNull();
    fireEvent.click(screen.getByTestId("perform-next"));
    fireEvent.click(screen.getByTestId("perform-next"));
    expect((screen.getByTestId("perform-next") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(window, { key: "n" });
    expect(sheet()).toBeNull();
    fireEvent.keyDown(window, { key: "l" });
    expect(screen.queryByTestId("free-order-toggle")).toBeNull();
  });
});

describe("PerformanceView Play next with sync (§1 #9, AC9)", () => {
  it("a viewer follows the host by item key and re-reads a newer setlist", () => {
    sync.role = "viewer";
    const perf = data();
    vi.mocked(useSetlistPerformanceData).mockReturnValue(perf);
    render();
    expect(screen.queryByTestId("play-next-button")).toBeNull();
    // Stale index 0 from the host, but the key says c.
    act(() => sync.onSongIndexChange?.(0, { itemKey: "c", itemsUpdatedAt: "2026-12-06T22:00:00Z" }));
    expect(perf.refreshSetlist).toHaveBeenCalledTimes(1);
    expect(screen.getByText("3 / 3")).toBeTruthy();
    // The same version again: no second re-read.
    act(() => sync.onSongIndexChange?.(2, { itemKey: "c", itemsUpdatedAt: "2026-12-06T22:00:00Z" }));
    expect(perf.refreshSetlist).toHaveBeenCalledTimes(1);
  });

  it("a key the viewer doesn't have yet is followed once the re-read lands", () => {
    sync.role = "viewer";
    vi.mocked(useSetlistPerformanceData).mockReturnValue(data());
    const { setContext } = render();
    act(() => sync.onSongIndexChange?.(1, { itemKey: "x", itemsUpdatedAt: "v2" }));
    expect(screen.getByText("2 / 3")).toBeTruthy();
    const withX: SetlistItem[] = [ITEMS[0], { type: "song", song_id: "x", position: 1 }, ITEMS[1], ITEMS[2]];
    vi.mocked(useSetlistPerformanceData).mockReturnValue(data({ items: withX, songsById: { a, b, c, x: libraryX } }));
    setContext({ ...ctx });
    expect(screen.getByText("2 / 4")).toBeTruthy();
    expect(screen.getAllByText("Song x").length).toBeGreaterThan(0);
  });

  it("the host syncs its item key and the new setlist version once a pick is saved", () => {
    sync.role = "host";
    vi.mocked(useSetlistPerformanceData).mockReturnValue(data());
    const { setContext } = render();
    sync.syncSongIndex.mockClear();
    const saved = data();
    vi.mocked(useSetlistPerformanceData).mockReturnValue({ ...saved, setlist: { ...saved.setlist!, updated_at: "2026-12-06T22:30:00Z" } });
    setContext({ ...ctx });
    expect(sync.syncSongIndex).toHaveBeenCalledWith(0, { itemKey: "a", itemsUpdatedAt: "2026-12-06T22:30:00Z" });
  });
});

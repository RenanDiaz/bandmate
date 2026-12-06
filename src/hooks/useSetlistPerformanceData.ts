import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useBandContext } from "../context/useBandContext";
import { useToast } from "../context/useToast";
import {
  getSetlist,
  SetlistConflictError,
  updateSetlistItemsIfUnchanged,
  withoutMissingSongs,
  type Setlist,
  type SetlistItem,
} from "../services/setlistsService";
import type { Song } from "../services/songsService";
import { copySheetMusicToSong, getSheetMusicForSongs, type SheetMusic } from "../services/songSheetMusicService";
import { copySongForPlayNext } from "./playNextCopy";
import type { PlayNextWriteOp } from "../utils/playNext";
import { PlayNextController, type PlayNextWriteStatus } from "./playNextController";
import { networkPerformanceDataSource, type PerformanceLoadError } from "./performanceDataSource";
import { createSnapshotPerformanceDataSource } from "./snapshotPerformanceDataSource";
import { createSongPerformanceDataSource } from "./songPerformanceDataSource";
import type { PerformanceTarget } from "./performanceTarget";
import {
  PerformanceDataController,
  performanceCapabilities,
  type PerformanceCapabilities,
  type PerformanceDataState,
} from "./performanceDataController";

export interface PerformanceData {
  /** What is being performed; undefined until the route param is known. */
  target: PerformanceTarget | undefined;
  status: "loading" | "ready" | "error";
  error: PerformanceLoadError | null;
  /**
   * No offline copy of this setlist and no connection (§8.2 rule 3). The view
   * shows "Not available offline" with Back: no toast, no bounce (B8).
   */
  unavailableOffline: boolean;
  setlist: Setlist | null;
  /**
   * Sorted by position, without song items whose song is not in `songsById`
   * (deleted from the library). Referentially stable while the rows are unchanged.
   */
  items: SetlistItem[];
  /** Referenced songs only. */
  songsById: Record<string, Song>;
  /** All referenced songs, prefetched at load. */
  sheetMusicBySongId: Record<string, SheetMusic[]>;
  /** Server preferences, with offline choices not flushed yet on top (snapshot source). */
  preferredSheetMusicIds: Record<string, string>;
  preferredInstrument: string | null;
  /**
   * Resolves a PDF to something SheetMusicViewer can open: a signed URL
   * online, a blob URL from the device on the snapshot source. The previous
   * PDF's resources are released first (only the current PDF holds a blob
   * URL, §9.5). Starting a new resolution cancels the previous one, which
   * then rejects with an AbortError, so a slow stale result never replaces
   * the current PDF. Snapshot source: rejects with PdfUnavailableError when
   * the file is not on the device.
   */
  resolvePdfUrl: (sm: SheetMusic) => Promise<string>;
  /**
   * Remembers the choice as this user's default for the song. Network source:
   * a failed server write toasts `sheetMusic.preferenceError`. Snapshot
   * source: never toasts (offline it is kept on the device, §5.6).
   */
  selectSheetMusic: (sm: SheetMusic) => void;
  /** Reorder save. Rejects on server failure so the view keeps its error toast. */
  saveOrder: (items: SetlistItem[]) => Promise<void>;
  /** SheetMusicUpload's onUpdate: re-reads the sheet music rows (snapshot: a row refresh, A3). */
  onSheetMusicUploaded: () => void;
  /**
   * If the sheet music fetch failed, retries it (at most one in flight, no
   * toast). A no-op once it has succeeded. The view calls it on song change
   * and when entering the sheet music view.
   */
  retryStaleSheetMusic: () => void;
  source: "network" | "snapshot" | "song";
  /** Sheet music ids listed in the snapshot but not on the device; always empty for the network source. */
  unavailableSheetMusicIds: ReadonlySet<string>;
  /** §8.3: enforced by the view (offline and guest gating). */
  capabilities: PerformanceCapabilities;
  /**
   * Play next (docs/specs/perform-play-next.md): applies the pick at once
   * (`items` and `songsById` include it on the next render) and saves it in
   * the background. `song`: the library row of an inserted song.
   */
  playNext: (op: PlayNextWriteOp, song?: Song) => void;
  /** `saving` while picks are being written, `failed` when one could not be (kept on this device). */
  playNextStatus: PlayNextWriteStatus;
  /** Writes the picks a failed save left pending. */
  retryPlayNext: () => void;
  /** A sync viewer: re-read the setlist after the host changed it. Never rejects. */
  refreshSetlist: () => Promise<void>;
  /**
   * Play next from another band (Phase 2): copies the song into the setlist's
   * band, or finds the one it already has in `bandSongs`, and resolves with
   * this band's song; rejects with nothing changed. A copy's sheet music
   * follows in the background and shows when it lands (a failure only logs).
   */
  copyFromOtherBand: (sourceSongId: string, bandSongs: readonly Song[]) => Promise<Song>;
}

const LOADING: PerformanceDataState = {
  status: "loading",
  error: null,
  rows: null,
  source: "network",
  unavailableOffline: false,
};
const EMPTY_ITEMS: SetlistItem[] = [];
const EMPTY_SONGS: Record<string, Song> = {};
const EMPTY_SHEET_MUSIC: Record<string, SheetMusic[]> = {};
const EMPTY_PREFERENCES: Record<string, string> = {};
const NO_UNAVAILABLE: ReadonlySet<string> = new Set();

function abortError(): Error {
  const error = new Error("Aborted");
  error.name = "AbortError";
  return error;
}

export function useSetlistPerformanceData(targetInput: PerformanceTarget | undefined): PerformanceData {
  const { t } = useTranslation();
  const toast = useToast();
  const { selectedBand, isOnline, reportNetworkFailure, reportNetworkSuccess } = useBandContext();

  // Callers build the target inline: keep one object per kind + id so the
  // session is not reopened on every render.
  const targetKind = targetInput?.kind;
  const targetId = targetInput ? (targetInput.kind === "song" ? targetInput.songId : targetInput.setlistId) : undefined;
  const target = useMemo<PerformanceTarget | undefined>(() => {
    if (!targetKind || !targetId) return undefined;
    return targetKind === "song" ? { kind: "song", songId: targetId } : { kind: "setlist", setlistId: targetId };
  }, [targetKind, targetId]);

  const bandIdRef = useRef(selectedBand?.id);

  // Read at call time by the snapshot source and the controller.
  const isOnlineRef = useRef(isOnline);
  const reportNetworkFailureRef = useRef(reportNetworkFailure);
  const reportNetworkSuccessRef = useRef(reportNetworkSuccess);
  useEffect(() => {
    isOnlineRef.current = isOnline;
    bandIdRef.current = selectedBand?.id;
    reportNetworkFailureRef.current = reportNetworkFailure;
    reportNetworkSuccessRef.current = reportNetworkSuccess;
  }, [isOnline, reportNetworkFailure, reportNetworkSuccess, selectedBand?.id]);

  const [state, setState] = useState<PerformanceDataState>(LOADING);
  const controllerRef = useRef<PerformanceDataController | null>(null);
  const retryingSessionRef = useRef<unknown>(null);
  const pdfAbortRef = useRef<AbortController | null>(null);
  const pdfReleaseRef = useRef<(() => void) | null>(null);
  const playNextRef = useRef<PlayNextController | null>(null);
  const [playNextState, setPlayNextState] = useState<{ version: number; status: PlayNextWriteStatus }>({
    version: 0,
    status: "idle",
  });

  useEffect(() => {
    if (!target) return;
    const controller = new PerformanceDataController({
      target,
      isOnline: () => isOnlineRef.current,
      network: networkPerformanceDataSource,
      snapshot: createSnapshotPerformanceDataSource({
        isOnline: () => isOnlineRef.current,
        reportNetworkFailure: () => reportNetworkFailureRef.current(),
        reportNetworkSuccess: () => reportNetworkSuccessRef.current(),
      }),
      song: createSongPerformanceDataSource({ getBandId: () => bandIdRef.current }),
    });
    controllerRef.current = controller;
    setState(controller.getState());
    const unsubscribe = controller.subscribe(() => setState(controller.getState()));

    const playNext = new PlayNextController({
      getBaseSetlist: () => controller.getState().rows?.setlist ?? null,
      write: updateSetlistItemsIfUnchanged,
      isConflict: (error) => error instanceof SetlistConflictError,
      reread: getSetlist,
      commit: async (saved) => {
        await controller.getSession()?.commitSetlist(saved);
      },
      loadSheetMusic: async (songId) => (await getSheetMusicForSongs([songId]))[songId] ?? [],
    });
    playNextRef.current = playNext;
    setPlayNextState({ version: playNext.getVersion(), status: playNext.getStatus() });
    const unsubscribePlayNext = playNext.subscribe(() =>
      setPlayNextState({ version: playNext.getVersion(), status: playNext.getStatus() })
    );

    return () => {
      unsubscribe();
      unsubscribePlayNext();
      playNext.dispose();
      if (playNextRef.current === playNext) playNextRef.current = null;
      controller.dispose();
      if (controllerRef.current === controller) controllerRef.current = null;
      pdfAbortRef.current?.abort();
      pdfAbortRef.current = null;
      pdfReleaseRef.current?.();
      pdfReleaseRef.current = null;
    };
  }, [target]);

  // Back online: the snapshot source refreshes its rows (A3).
  const wasOnlineRef = useRef(isOnline);
  useEffect(() => {
    if (isOnline && !wasOnlineRef.current) controllerRef.current?.onOnline();
    wasOnlineRef.current = isOnline;
  }, [isOnline]);

  // Picks not saved yet are applied on top of the session's rows.
  const playNextVersion = playNextState.version;
  const rows = useMemo(
    () => (state.rows && playNextRef.current ? playNextRef.current.overlay(state.rows) : state.rows),
    // playNextVersion: the overlay changes without the rows changing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.rows, playNextVersion]
  );
  const setlist = rows?.setlist ?? null;
  const source = state.source;

  // A song deleted from the library may still be referenced by the row: it is
  // not in songsById, so it is left out rather than shown as an empty item.
  const songsById = rows?.songsById ?? EMPTY_SONGS;
  const items = useMemo(
    () =>
      setlist
        ? withoutMissingSongs(
            [...(setlist.songs || [])].sort((a, b) => a.position - b.position),
            (songId) => songId in songsById
          )
        : EMPTY_ITEMS,
    [setlist, songsById]
  );

  const resolvePdfUrl = useCallback(async (sm: SheetMusic): Promise<string> => {
    pdfAbortRef.current?.abort();
    const controller = new AbortController();
    pdfAbortRef.current = controller;
    // §9.5: revoke the previous blob URL before creating the next.
    pdfReleaseRef.current?.();
    pdfReleaseRef.current = null;

    const session = controllerRef.current?.getSession();
    if (!session) throw abortError();

    const resolved = await session.resolvePdfUrl(sm, controller.signal);
    if (controller.signal.aborted) {
      resolved.release?.();
      throw abortError();
    }
    // Released above, before resolving: only this PDF holds a blob URL now.
    pdfReleaseRef.current = resolved.release ?? null;
    return resolved.url;
  }, []);

  const selectSheetMusic = useCallback(
    (sm: SheetMusic) => {
      const session = controllerRef.current?.getSession();
      if (!session) return;
      const fromSnapshot = controllerRef.current?.getState().source === "snapshot";
      session.savePreference(sm).catch((err) => {
        console.error("Failed to save sheet music preference:", err);
        if (!fromSnapshot) toast.error(t("sheetMusic.preferenceError"));
      });
    },
    [toast, t]
  );

  const saveOrder = useCallback(async (nextItems: SetlistItem[]) => {
    const session = controllerRef.current?.getSession();
    if (!session) throw new Error("Performance data not loaded");
    await session.saveOrder(nextItems);
  }, []);

  const onSheetMusicUploaded = useCallback(() => {
    controllerRef.current
      ?.getSession()
      ?.refresh()
      .catch((err) => {
        console.error("Failed to load sheet music list:", err);
      });
  }, []);

  const retryStaleSheetMusic = useCallback(() => {
    const session = controllerRef.current?.getSession();
    if (!session || !session.isSheetMusicStale() || retryingSessionRef.current === session) return;
    retryingSessionRef.current = session;
    session
      .refresh()
      .catch((err) => {
        console.error("Failed to load sheet music list:", err);
      })
      .finally(() => {
        if (retryingSessionRef.current === session) retryingSessionRef.current = null;
      });
  }, []);

  const playNext = useCallback((op: PlayNextWriteOp, song?: Song) => {
    playNextRef.current?.pick(op, song);
  }, []);

  const retryPlayNext = useCallback(() => {
    playNextRef.current?.retry();
  }, []);

  const bandIdOfSetlist = rows?.setlist.band_id;
  const copyFromOtherBand = useCallback(
    async (sourceSongId: string, bandSongs: readonly Song[]): Promise<Song> => {
      if (bandIdOfSetlist === undefined) throw new Error("Performance data not loaded");
      const bandId = bandIdOfSetlist;
      const { song, copiedFrom } = await copySongForPlayNext(sourceSongId, bandId, bandSongs);
      if (copiedFrom) {
        const controller = playNextRef.current;
        copySheetMusicToSong(copiedFrom, { songId: song.id, bandId })
          .then((result) => {
            if (result.failed > 0) console.warn(`Play next: ${result.failed} sheet music file(s) not copied`);
            if (result.copied > 0) controller?.reloadSheetMusic(song.id);
          })
          .catch((error) => console.warn("Play next: sheet music not copied:", error));
      }
      return song;
    },
    [bandIdOfSetlist]
  );

  const refreshSetlist = useCallback(async () => {
    try {
      await controllerRef.current?.getSession()?.refreshSetlist();
    } catch (err) {
      console.warn("Setlist not refreshed:", err);
    }
  }, []);

  const role = selectedBand?.user_role;
  const capabilities = useMemo(
    () => performanceCapabilities({ role, isOnline, target: target ?? { kind: "setlist", setlistId: "" } }),
    [role, isOnline, target]
  );

  return {
    target,
    status: state.status,
    error: state.error,
    unavailableOffline: state.unavailableOffline,
    setlist,
    items,
    songsById,
    sheetMusicBySongId: rows?.sheetMusicBySongId ?? EMPTY_SHEET_MUSIC,
    preferredSheetMusicIds: rows?.preferredSheetMusicIds ?? EMPTY_PREFERENCES,
    preferredInstrument: rows?.preferredInstrument ?? null,
    resolvePdfUrl,
    selectSheetMusic,
    saveOrder,
    onSheetMusicUploaded,
    retryStaleSheetMusic,
    source,
    unavailableSheetMusicIds: rows?.unavailableSheetMusicIds ?? NO_UNAVAILABLE,
    capabilities,
    playNext,
    playNextStatus: playNextState.status,
    retryPlayNext,
    refreshSetlist,
    copyFromOtherBand,
  };
}

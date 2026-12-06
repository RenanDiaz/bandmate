import { useCallback, useEffect, useRef, useState } from "react";
import { getBandSongs, type Song } from "../services/songsService";
import { getSheetMusicSummary, type SheetMusicSummary } from "../services/songSheetMusicService";

export type PlayNextLibraryStatus = "idle" | "loading" | "ready" | "error";

/**
 * The band's songs for Play next's "Band library" group
 * (docs/specs/perform-play-next.md AC2). Loaded once per band while
 * `enabled` (performance mode with Play next allowed), right after the
 * performance data, so the sheet opens on stage without waiting. A failure
 * shows inline in the sheet with Retry: no toast, no reportNetworkFailure()
 * (the library is not what performance mode needs to work). The sheet music
 * summary (PDF badges) loads next to it; its failure only hides the badges.
 */
export function usePlayNextLibrary(bandId: number | undefined, enabled: boolean) {
  const [songs, setSongs] = useState<Song[]>([]);
  const [status, setStatus] = useState<PlayNextLibraryStatus>("idle");
  const [attempt, setAttempt] = useState(0);
  const loadedBandIdRef = useRef<number | null>(null);
  const [sheetMusic, setSheetMusic] = useState<SheetMusicSummary | null>(null);

  useEffect(() => {
    if (!enabled || bandId === undefined || bandId === loadedBandIdRef.current) return;
    let cancelled = false;
    setStatus("loading");
    getSheetMusicSummary(bandId)
      .then((summary) => {
        if (!cancelled) setSheetMusic(summary);
      })
      .catch(() => undefined);
    getBandSongs(bandId)
      .then((rows) => {
        if (cancelled) return;
        setSongs(rows);
        loadedBandIdRef.current = bandId;
        setStatus("ready");
      })
      .catch((error) => {
        if (cancelled) return;
        console.warn("Band library not loaded for Play next:", error);
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [bandId, enabled, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  /** A song copied into the band on stage (Phase 2): listed from now on, never twice. */
  const add = useCallback((song: Song) => {
    setSongs((prev) => (prev.some((row) => row.id === song.id) ? prev : [...prev, song]));
  }, []);

  return { songs, status, retry, sheetMusic, add };
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBandContext } from "../context/useBandContext";
import { getSongsForBands, type Song, type SongMatchRow } from "../services/songsService";
import { bandColorMap } from "../utils/bandColors";
import { createDuplicateFinder } from "../utils/songMatch";
import type { PlayNextBand } from "../utils/playNext";

/** `none`: the user is in no other band (the group is not shown). */
export type PlayNextOtherBandsStatus = "none" | "loading" | "ready" | "error";

/**
 * The user's other bands' songs for Play next's "Other bands" group
 * (docs/specs/perform-play-next.md AC11). One light read
 * (`getSongsForBands`: id, band, title, artist, key, tempo) per set of
 * bands while `enabled`; users with one band never make it. A song this band
 * already has (`createDuplicateFinder` over `library`, the same rule as the
 * copy everywhere else) is left out: it is under Band library. Until the
 * library has loaded (`library` null) nothing is listed, since nothing could
 * be checked. A failure shows inline with Retry: no toast.
 */
export function usePlayNextOtherBands(bandId: number | undefined, enabled: boolean, library: readonly Song[] | null) {
  const { bands } = useBandContext();
  const bandList: PlayNextBand[] = useMemo(() => {
    const colors = bandColorMap(bands.map((band) => band.id));
    return bands
      .filter((band) => band.id !== bandId)
      .map((band) => ({ id: band.id, name: band.name, color: colors.get(band.id)?.background ?? "" }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [bands, bandId]);
  const bandKey = useMemo(
    () =>
      bandList
        .map((band) => band.id)
        .sort((a, b) => a - b)
        .join(","),
    [bandList]
  );

  // Keyed by the band ids they were read for, so a band switch never shows stale rows.
  const [read, setRead] = useState<{ key: string; rows: SongMatchRow[] } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // A ref, not `read`: a finished read must not re-run the effect.
  const loadedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || bandKey === "" || loadedKeyRef.current === bandKey) return;
    let cancelled = false;
    setFailedKey(null);
    getSongsForBands(bandKey.split(",").map(Number))
      .then((rows) => {
        if (cancelled) return;
        loadedKeyRef.current = bandKey;
        setRead({ key: bandKey, rows });
      })
      .catch((error) => {
        if (cancelled) return;
        console.warn("Other bands' songs not loaded for Play next:", error);
        setFailedKey(bandKey);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, bandKey, attempt]);

  const rows = read?.key === bandKey ? read.rows : null;
  const songs = useMemo(() => {
    if (!rows || !library) return [];
    const duplicateOf = createDuplicateFinder(library);
    return rows.filter((song) => !duplicateOf(song.title, song.artist));
  }, [rows, library]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const status: PlayNextOtherBandsStatus =
    bandKey === "" ? "none" : failedKey === bandKey ? "error" : rows && library ? "ready" : "loading";

  return { bands: bandList, songs, status, retry };
}

import { useCallback, useEffect, useMemo, useState } from "react";
import { useBandContext } from "../context/useBandContext";
import { getSongsByIds, getSongsForBands, type Song, type SongMatchRow } from "../services/songsService";
import { findSongMatches } from "../utils/songMatch";
import type { CopySuggestion } from "../components/songs/SongCopySuggestions";
import { useLatest } from "./useLatest";

/**
 * The same song in the user's other bands (docs/specs/copy-songs-between-bands.md
 * §2.7, §2.9, §2.11), for the new-song form and the edit modal.
 *
 * - One light read of the other bands' songs each time `enabled` turns on
 *   (the form opens); users with one band never make it. A failure only
 *   hides the suggestions.
 * - Matching runs in memory on every change of `title` / `artist`.
 * - The full rows of the shown suggestions load in the background (what
 *   they carry); `loadSource(id)` returns one, fetching it if needed.
 */
export function useOtherBandsSongMatches({
  bandId,
  title,
  artist,
  enabled,
}: {
  /** The band the song belongs to: its songs are never suggested. */
  bandId: number;
  title: string;
  artist: string;
  enabled: boolean;
}) {
  const { bands } = useBandContext();
  const otherBandKey = useMemo(
    () =>
      bands
        .filter((band) => band.id !== bandId)
        .map((band) => band.id)
        .sort((a, b) => a - b)
        .join(","),
    [bands, bandId]
  );
  const bandNameById = useMemo(() => new Map(bands.map((band) => [band.id, band.name])), [bands]);

  // Keyed by the band ids they were read for, so a band switch never shows stale rows.
  const [read, setRead] = useState<{ key: string; rows: SongMatchRow[] } | null>(null);
  const otherSongs = useMemo(() => (read?.key === otherBandKey ? read.rows : []), [read, otherBandKey]);
  const [fullRows, setFullRows] = useState<Record<string, Song>>({});
  const fullRowsRef = useLatest(fullRows);
  const [loadingId, setLoadingId] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || otherBandKey === "") return;
    let cancelled = false;
    getSongsForBands(otherBandKey.split(",").map(Number))
      .then((rows) => {
        if (!cancelled) setRead({ key: otherBandKey, rows });
      })
      .catch((error) => {
        console.warn("Could not load your other bands' songs:", error);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, otherBandKey]);

  const matches = useMemo(
    () => (enabled ? findSongMatches(title, artist, otherSongs) : []),
    [enabled, title, artist, otherSongs]
  );
  const matchKey = matches.map((match) => match.song.id).join(",");

  useEffect(() => {
    const missing = matchKey ? matchKey.split(",").filter((id) => !fullRowsRef.current[id]) : [];
    if (missing.length === 0) return;
    getSongsByIds(missing)
      .then((rows) => setFullRows((prev) => ({ ...prev, ...Object.fromEntries(rows.map((row) => [row.id, row])) })))
      .catch(() => {
        // Quiet: the suggestion shows without what it carries; loadSource retries.
      });
  }, [matchKey, fullRowsRef]);

  const suggestions: CopySuggestion[] = matches.map(({ song }) => {
    const full = fullRows[song.id];
    return {
      id: song.id,
      bandName: bandNameById.get(song.band_id) ?? "",
      title: song.title,
      artist: song.artist,
      key: song.key,
      tempo: song.tempo,
      carries: full ? { lyrics: Boolean(full.lyrics?.trim()), chords: Boolean(full.chords?.trim()) } : null,
    };
  });

  /** The full row of a suggestion and its band's name; null when it can't be loaded. */
  const loadSource = useCallback(
    async (id: string): Promise<{ song: Song; bandName: string } | null> => {
      let row: Song | undefined = fullRowsRef.current[id];
      if (!row) {
        setLoadingId(id);
        try {
          row = (await getSongsByIds([id]))[0];
        } catch {
          row = undefined;
        } finally {
          setLoadingId(null);
        }
        if (!row) return null;
        const loaded = row;
        setFullRows((prev) => ({ ...prev, [id]: loaded }));
      }
      return { song: row, bandName: bandNameById.get(row.band_id) ?? "" };
    },
    [fullRowsRef, bandNameById]
  );

  return { suggestions, loadingId, loadSource };
}

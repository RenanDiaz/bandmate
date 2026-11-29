import { useCallback, useEffect, useMemo, useState } from "react";
import { useBandContext } from "../context/useBandContext";
import { getSongsByIds, getSongsForBands, type Song, type SongMatchRow } from "../services/songsService";
import { findSongMatches } from "../utils/songMatch";
import { copyGain, type SongFormFields } from "../utils/songCopy";
import { getSheetMusicForSongs, type SheetMusic } from "../services/songSheetMusicService";
import { sheetMusicToCopy } from "../utils/sheetMusicCopy";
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
 * - The full rows of the matches load in the background; each suggestion
 *   then says what it would add to or change in `form` (`gain`, §2.13).
 *   `loadSource(id)` returns one, fetching it if needed.
 * - With `sheetMusicFor` (the edit modal's song id), the matches' and that
 *   song's PDFs load in one read and each suggestion says how many PDFs it
 *   would copy (`pdfs`, §2.15). Bump `sheetMusicVersion` after the song's
 *   PDFs change to recount. `countSheetMusic` (the new-song form, §2.16)
 *   counts the matches' PDFs against a song that has none yet.
 */
export function useOtherBandsSongMatches({
  bandId,
  form,
  enabled,
  sheetMusicFor = null,
  sheetMusicVersion = 0,
  countSheetMusic = false,
}: {
  /** The band the song belongs to: its songs are never suggested. */
  bandId: number;
  /** The form being filled: matched on its title and artist, compared for `gain`. */
  form: SongFormFields;
  enabled: boolean;
  /** The existing song being edited: count the PDFs each suggestion would copy into it. */
  sheetMusicFor?: string | null;
  sheetMusicVersion?: number;
  /** Count each suggestion's PDFs for a song not created yet. */
  countSheetMusic?: boolean;
}) {
  const { title, artist } = form;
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
        // Quiet: those suggestions stay hidden (no gain to show); loadSource retries.
      });
  }, [matchKey, fullRowsRef]);

  // PDFs of the matches and of the edited song, keyed by what they were read for.
  const countPdfs = countSheetMusic || sheetMusicFor !== null;
  const sheetMusicKey = countPdfs && matchKey ? `${matchKey}|${sheetMusicFor ?? ""}|${sheetMusicVersion}` : "";
  const [sheetMusicRead, setSheetMusicRead] = useState<{ key: string; bySong: Record<string, SheetMusic[]> } | null>(
    null
  );
  useEffect(() => {
    if (!sheetMusicKey) return;
    let cancelled = false;
    const ids = matchKey.split(",");
    getSheetMusicForSongs(sheetMusicFor ? [...ids, sheetMusicFor] : ids)
      .then((bySong) => {
        if (!cancelled) setSheetMusicRead({ key: sheetMusicKey, bySong });
      })
      .catch(() => {
        // Quiet: the suggestions show without a PDF count.
      });
    return () => {
      cancelled = true;
    };
  }, [sheetMusicKey, matchKey, sheetMusicFor]);
  const pdfsBySong = sheetMusicKey && sheetMusicRead?.key === sheetMusicKey ? sheetMusicRead.bySong : null;
  const targetPdfs = (sheetMusicFor && pdfsBySong?.[sheetMusicFor]) || [];

  const suggestions: CopySuggestion[] = matches.map(({ song }) => {
    const full = fullRows[song.id];
    return {
      id: song.id,
      bandName: bandNameById.get(song.band_id) ?? "",
      title: song.title,
      artist: song.artist,
      key: song.key,
      tempo: song.tempo,
      gain: full ? copyGain(form, full) : null,
      pdfs: pdfsBySong ? sheetMusicToCopy(pdfsBySong[song.id] ?? [], targetPdfs).length : null,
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

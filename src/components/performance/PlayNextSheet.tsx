import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { theme } from "../../theme";
import type { SetlistItem } from "../../services/setlistsService";
import type { Song, SongMatchRow } from "../../services/songsService";
import type { SheetMusic, SheetMusicSummary } from "../../services/songSheetMusicService";
import type { PlayNextLibraryStatus } from "../../hooks/usePlayNextLibrary";
import type { PlayNextOtherBandsStatus } from "../../hooks/usePlayNextOtherBands";
import { useLatest } from "../../hooks/useLatest";
import {
  otherBandGroups,
  playNextGroups,
  type PlayNextBand,
  type PlayNextCandidate,
  type PlayNextOtherBandGroup,
} from "../../utils/playNext";
import { PlayNextSheetBody, type PlayNextCopyState } from "./PlayNextSheetBody";
import { CONTINUE_ROW, otherRowId, playNextRowIds, songRowId, type PlayNextContinueItem } from "./playNextRows";

export interface PlayNextSheetProps {
  mode: "queue" | "advance" | "encore";
  items: SetlistItem[];
  currentIndex: number;
  songsById: Record<string, Song>;
  library: Song[];
  libraryStatus: PlayNextLibraryStatus;
  onRetryLibrary: () => void;
  sheetMusicSummary: SheetMusicSummary | null;
  sheetMusicBySongId: Record<string, SheetMusic[]>;
  continueItem: PlayNextContinueItem | null;
  onPickContinue: () => void;
  onPickSong: (candidate: PlayNextCandidate<Song>) => void;
  /** Phase 2: the other bands' songs this band lacks (`usePlayNextOtherBands`). */
  otherBands?: {
    bands: PlayNextBand[];
    songs: SongMatchRow[];
    status: PlayNextOtherBandsStatus;
    retry: () => void;
  };
  onPickOtherSong?: (candidate: PlayNextCandidate<SongMatchRow>) => void;
  copy?: PlayNextCopyState | null;
  onClose: () => void;
}

const NO_OTHER_SONGS: SongMatchRow[] = [];
const NO_BANDS: PlayNextBand[] = [];
const NO_GROUPS: PlayNextOtherBandGroup<SongMatchRow>[] = [];

function hasFinePointer(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(hover: hover) and (pointer: fine)").matches
    : false;
}

/**
 * Play next over performance mode (docs/specs/perform-play-next.md §3.5): a
 * full-screen layer on a phone, a right-side panel from md. The song, the
 * backing track and the show clock keep going behind it.
 *
 * Keys (window, capture phase, so performance mode's shortcuts never see
 * them): ↑ / ↓ move, Enter, → or Page Down pick the highlighted row (a page
 * turner in left/right or page mode confirms "next in setlist" with a second
 * press), Escape, ← or Page Up close. ← / → stay in the search field while it
 * has text.
 */
export function PlayNextSheet(props: PlayNextSheetProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [playedOpen, setPlayedOpen] = useState(false);
  const [otherToggled, setOtherToggled] = useState(false);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [autoFocusSearch] = useState(hasFinePointer);
  const inputRef = useRef<HTMLInputElement>(null);

  const pinnedSongId = props.continueItem?.songId;
  const groups = useMemo(() => {
    const all = playNextGroups(props.items, props.currentIndex, props.songsById, props.library, query);
    // The pinned "next in setlist" song is not listed twice.
    return pinnedSongId ? { ...all, remaining: all.remaining.filter(
            (c) => c.song.id !== pinnedSongId && !c.medley?.songs.some((song) => song.id === pinnedSongId)
          ) } : all;
  }, [props.items, props.currentIndex, props.songsById, props.library, query, pinnedSongId]);
  const otherSongs = props.otherBands?.songs ?? NO_OTHER_SONGS;
  const otherBandList = props.otherBands?.bands ?? NO_BANDS;
  const otherGroups = useMemo(() => otherBandGroups(otherSongs, otherBandList, query), [otherSongs, otherBandList, query]);
  // A search opens the group; otherwise it stays collapsed unless toggled.
  const otherOpen = query.trim() !== "" || otherToggled;
  // Nothing to check duplicates against while the library failed: its Retry comes first.
  const otherStatus: PlayNextOtherBandsStatus =
    !props.otherBands || props.libraryStatus === "error" ? "none" : props.otherBands.status;
  const visibleOtherGroups = otherStatus === "ready" ? otherGroups : NO_GROUPS;

  const rowIds = useMemo(
    () => playNextRowIds(props.continueItem, groups, playedOpen, visibleOtherGroups, otherOpen),
    [props.continueItem, groups, playedOpen, visibleOtherGroups, otherOpen]
  );

  // The first row is highlighted when the sheet opens and whenever the list
  // no longer has the highlighted row (a new search).
  const current = highlighted !== null && rowIds.includes(highlighted) ? highlighted : rowIds[0] ?? null;

  useEffect(() => {
    if (!current) return;
    document.getElementById(`play-next-${current}`)?.scrollIntoView?.({ block: "nearest" });
  }, [current]);

  const candidatesById = useMemo(() => {
    const map = new Map<string, PlayNextCandidate<Song>>();
    for (const candidate of [...groups.remaining, ...groups.library, ...groups.played]) {
      map.set(songRowId(candidate.song.id), candidate);
    }
    return map;
  }, [groups]);

  const otherById = useMemo(() => {
    const map = new Map<string, PlayNextCandidate<SongMatchRow>>();
    for (const group of otherGroups) for (const candidate of group.songs) map.set(otherRowId(candidate.song.id), candidate);
    return map;
  }, [otherGroups]);

  const pick = (rowId: string | null) => {
    if (!rowId) return;
    if (rowId === CONTINUE_ROW) props.onPickContinue();
    else if (otherById.has(rowId)) props.onPickOtherSong?.(otherById.get(rowId)!);
    else {
      const candidate = candidatesById.get(rowId);
      if (candidate) props.onPickSong(candidate);
    }
  };

  const latest = useLatest({ pick, current, rowIds, onClose: props.onClose, query });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { current: row, rowIds: ids } = latest.current;
      const typing = event.target === inputRef.current && latest.current.query !== "";
      const handled = () => {
        event.preventDefault();
        event.stopPropagation();
      };
      switch (event.key) {
        case "Escape":
          handled();
          latest.current.onClose();
          return;
        case "ArrowDown":
        case "ArrowUp": {
          handled();
          if (ids.length === 0) return;
          const at = row ? ids.indexOf(row) : -1;
          const next = event.key === "ArrowDown" ? Math.min(at + 1, ids.length - 1) : Math.max(at - 1, 0);
          setHighlighted(ids[next]);
          return;
        }
        case "Enter":
          handled();
          latest.current.pick(row);
          return;
        case "ArrowRight":
        case "PageDown":
          if (typing && event.key === "ArrowRight") return;
          handled();
          latest.current.pick(row);
          return;
        case "ArrowLeft":
        case "PageUp":
          if (typing && event.key === "ArrowLeft") return;
          handled();
          latest.current.onClose();
          return;
        default:
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [latest]);

  const pdfCount = (songId: string): number | undefined => {
    const fromSummary = props.sheetMusicSummary?.get(songId)?.count;
    if (fromSummary !== undefined) return fromSummary;
    if (props.sheetMusicSummary) return 0;
    return props.sheetMusicBySongId[songId]?.length;
  };

  return (
    <>
      <Backdrop onClick={props.onClose} data-testid="play-next-backdrop" />
      <Panel role="dialog" aria-modal="true" aria-label={t("performance.playNext.title")} data-testid="play-next-sheet">
        <PlayNextSheetBody
          mode={props.mode}
          query={query}
          onQueryChange={setQuery}
          inputRef={inputRef}
          autoFocusSearch={autoFocusSearch}
          continueItem={props.continueItem}
          groups={groups}
          playedOpen={playedOpen}
          onTogglePlayed={() => setPlayedOpen((open) => !open)}
          highlighted={current}
          onHighlight={setHighlighted}
          onPickContinue={props.onPickContinue}
          onPickSong={props.onPickSong}
          pdfCount={pdfCount}
          libraryStatus={props.libraryStatus}
          onRetryLibrary={props.onRetryLibrary}
          otherGroups={visibleOtherGroups}
          otherStatus={otherStatus}
          otherOpen={otherOpen}
          onToggleOther={() => setOtherToggled((open) => !open)}
          onRetryOther={props.otherBands?.retry}
          onPickOther={props.onPickOtherSong}
          copy={props.copy}
          onClose={props.onClose}
        />
      </Panel>
    </>
  );
}

const Backdrop = styled.div`
  position: fixed;
  inset: 0;
  z-index: 1044;
  background: rgba(0, 0, 0, 0.5);
`;

const Panel = styled.div`
  position: fixed;
  z-index: 1045;
  top: 0;
  right: 0;
  bottom: 0;
  width: min(440px, 100%);
  background: var(--color-bg-secondary);
  border-left: 1px solid var(--color-border);
  box-shadow: ${theme.shadows.lg};
  padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) 0 0;
  display: flex;
  flex-direction: column;

  @media (max-width: ${theme.breakpoints.mdDown}) {
    left: 0;
    width: 100%;
    border-left: none;
    padding-left: env(safe-area-inset-left, 0px);
  }
`;

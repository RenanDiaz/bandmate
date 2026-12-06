import type { PlayNextGroups, PlayNextOtherBandGroup, PlayNextSong } from "../../utils/playNext";

/** Row ids for the keyboard highlight: the pinned "next in setlist" row, or a song. */
export const CONTINUE_ROW = "continue";
export const songRowId = (songId: string) => `song:${songId}`;
/** Another band's song (Phase 2): picking it copies it into this band. */
export const otherRowId = (songId: string) => `other:${songId}`;

/** The setlist's next item, pinned first in free order. */
export interface PlayNextContinueItem {
  type: "song" | "break" | "section" | "note";
  label: string;
  /** The song's id when the next item is a song: it is not listed again under "This setlist". */
  songId?: string;
}

/** The ids the keyboard moves through, in display order. */
export function playNextRowIds<S extends PlayNextSong, O extends PlayNextSong>(
  continueItem: PlayNextContinueItem | null,
  groups: PlayNextGroups<S>,
  playedOpen: boolean,
  otherGroups: readonly PlayNextOtherBandGroup<O>[] = [],
  otherOpen = false
): string[] {
  return [
    ...(continueItem ? [CONTINUE_ROW] : []),
    ...groups.remaining.map((c) => songRowId(c.song.id)),
    ...groups.library.map((c) => songRowId(c.song.id)),
    ...(otherOpen ? otherGroups.flatMap((group) => group.songs.map((c) => otherRowId(c.song.id))) : []),
    ...(playedOpen ? groups.played.map((c) => songRowId(c.song.id)) : []),
  ];
}

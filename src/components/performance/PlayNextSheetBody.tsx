import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { theme } from "../../theme";
import { noIosZoom } from "../ui/fields";
import type { PlayNextCandidate, PlayNextGroups, PlayNextOtherBandGroup, PlayNextSong } from "../../utils/playNext";
import type { PlayNextLibraryStatus } from "../../hooks/usePlayNextLibrary";
import type { PlayNextOtherBandsStatus } from "../../hooks/usePlayNextOtherBands";

import { CONTINUE_ROW, otherRowId, songRowId, type PlayNextContinueItem } from "./playNextRows";

/** Another band's song being copied into this band, or whose copy failed (AC13). */
export interface PlayNextCopyState {
  songId: string;
  status: "copying" | "failed";
}

export interface PlayNextSheetBodyProps<S extends PlayNextSong = PlayNextSong, O extends PlayNextSong = PlayNextSong> {
  /** "encore": opened from Next on the last item; "advance": free order at the end of a song; "queue": the button / N. */
  mode: "queue" | "advance" | "encore";
  query: string;
  onQueryChange: (query: string) => void;
  inputRef?: Ref<HTMLInputElement>;
  autoFocusSearch?: boolean;
  /** The setlist's next item, pinned first in free order (Next / Enter confirms it). */
  continueItem: PlayNextContinueItem | null;
  groups: PlayNextGroups<S>;
  playedOpen: boolean;
  onTogglePlayed: () => void;
  highlighted: string | null;
  onHighlight: (rowId: string) => void;
  onPickContinue: () => void;
  onPickSong: (candidate: PlayNextCandidate<S>) => void;
  /** PDF count per song; undefined hides the badge. */
  pdfCount: (songId: string) => number | undefined;
  libraryStatus: PlayNextLibraryStatus;
  onRetryLibrary: () => void;
  /** The other bands' songs this band lacks, by band (Phase 2); `none` hides the group. */
  otherGroups?: readonly PlayNextOtherBandGroup<O>[];
  otherStatus?: PlayNextOtherBandsStatus;
  /** Collapsed while nothing is searched; a search opens it. */
  otherOpen?: boolean;
  onToggleOther?: () => void;
  onRetryOther?: () => void;
  onPickOther?: (candidate: PlayNextCandidate<O>) => void;
  copy?: PlayNextCopyState | null;
  onClose: () => void;
}

const CONTINUE_ICONS: Record<PlayNextContinueItem["type"], string> = {
  song: "bi-music-note-beamed",
  break: "bi-pause-circle",
  section: "bi-bookmark",
  note: "bi-sticky",
};

/**
 * Play next's content (docs/specs/perform-play-next.md §3.5): search, the
 * pinned next item in free order, this setlist's remaining songs, the band
 * library, and the songs already played (collapsed). Presentational: no
 * portal, no service call, static render tests.
 */
export function PlayNextSheetBody<S extends PlayNextSong, O extends PlayNextSong = PlayNextSong>(
  props: PlayNextSheetBodyProps<S, O>
) {
  const { t } = useTranslation();
  const { groups, highlighted, query } = props;
  const otherGroups = props.otherGroups ?? [];
  const otherStatus = props.otherStatus ?? "none";
  const searching = query.trim() !== "";
  const otherCount = otherGroups.reduce((sum, group) => sum + group.songs.length, 0);
  const nothingMatches =
    searching &&
    groups.remaining.length === 0 &&
    groups.library.length === 0 &&
    groups.played.length === 0 &&
    otherCount === 0;

  const title =
    props.mode === "encore"
      ? t("performance.playNext.encoreTitle")
      : props.mode === "advance"
      ? t("performance.playNext.advanceTitle")
      : t("performance.playNext.title");

  const row = <T extends PlayNextSong>(
    candidate: PlayNextCandidate<T>,
    opts: { id: string; onPick: () => void; action?: string; pdfs?: boolean }
  ) => {
    const { id } = opts;
    const { medley } = candidate;
    const meta = [candidate.song.key, candidate.song.tempo ? t("performance.playNext.bpm", { tempo: candidate.song.tempo }) : null]
      .filter(Boolean)
      .join(" · ");
    const pdfs = opts.pdfs === false ? undefined : pdfTotal(medley ? medley.songs : [candidate.song]);
    // A medley is one row, like the setlist detail: "Medley: label" over its
    // members, or the members' titles over "Medley · 3 songs".
    const memberTitles = medley?.songs.map((song) => song.title).join(" → ");
    const title = medley
      ? medley.label
        ? t("setlists.medley.named", { label: medley.label })
        : memberTitles
      : candidate.song.title;
    const subtitle = medley
      ? medley.label
        ? memberTitles
        : `${t("setlists.medley.medley")} · ${t("setlists.medley.memberCount", { count: medley.songs.length })}`
      : [candidate.song.artist, meta].filter(Boolean).join(" · ");
    return (
      <Row
        key={id}
        type="button"
        id={`play-next-${id}`}
        role="option"
        aria-selected={highlighted === id}
        $highlighted={highlighted === id}
        onMouseEnter={() => props.onHighlight(id)}
        onClick={opts.onPick}
        data-testid={medley ? "play-next-medley-row" : "play-next-row"}
      >
        {medley && <MedleyIcon className="bi bi-collection-play" aria-hidden="true"></MedleyIcon>}
        <RowMain>
          <RowTitle>{title}</RowTitle>
          {subtitle && <RowMeta>{subtitle}</RowMeta>}
        </RowMain>
        {pdfs !== undefined && pdfs > 0 && (
          <PdfBadge title={t("performance.playNext.pdfCount", { count: pdfs })}>
            <i className="bi bi-file-earmark-music" aria-hidden="true"></i>
            {pdfs}
          </PdfBadge>
        )}
        {opts.action && <RowAction>{opts.action}</RowAction>}
      </Row>
    );
  };

  /** The PDF count of one song or a medley's members; undefined when no song has a count. */
  const pdfTotal = (songs: readonly PlayNextSong[]) => {
    const counts = songs.map((song) => props.pdfCount(song.id)).filter((count): count is number => count !== undefined);
    return counts.length === 0 ? undefined : counts.reduce((sum, count) => sum + count, 0);
  };

  const songRow = (candidate: PlayNextCandidate<S>, back = false) =>
    row(candidate, {
      id: songRowId(candidate.song.id),
      onPick: () => props.onPickSong(candidate),
      action: back ? t("performance.playNext.goBack") : undefined,
    });

  const otherRow = (candidate: PlayNextCandidate<O>) => {
    const copy = props.copy?.songId === candidate.song.id ? props.copy : null;
    return (
      <div key={otherRowId(candidate.song.id)}>
        {row(candidate, {
          id: otherRowId(candidate.song.id),
          onPick: () => props.onPickOther?.(candidate),
          action: copy?.status === "copying" ? t("performance.playNext.copying") : undefined,
          pdfs: false,
        })}
        {copy?.status === "failed" && (
          <Hint role="alert" data-testid="play-next-copy-failed">
            {t("performance.playNext.copyFailed")}{" "}
            <LinkButton type="button" onClick={() => props.onPickOther?.(candidate)}>
              {t("common.retry")}
            </LinkButton>
          </Hint>
        )}
      </div>
    );
  };

  const otherBands = () => {
    if (otherStatus === "none") return null;
    if (searching && otherStatus === "ready" && otherCount === 0) return null;
    const body = (
      <>
        {otherStatus === "loading" && <Hint>{t("performance.playNext.otherBandsLoading")}</Hint>}
        {otherStatus === "error" && (
          <Hint>
            {t("performance.playNext.otherBandsError")}{" "}
            <LinkButton type="button" onClick={props.onRetryOther}>
              {t("common.retry")}
            </LinkButton>
          </Hint>
        )}
        {otherGroups.map((group) => (
          <div key={group.band.id} data-testid="play-next-other-band">
            <BandHeader>
              <BandDot style={{ background: group.band.color }} aria-hidden="true" />
              {group.band.name}
            </BandHeader>
            {group.songs.map(otherRow)}
          </div>
        ))}
      </>
    );
    return (
      <Section data-testid="play-next-other-bands">
        {searching ? (
          <SectionTitle>{t("performance.playNext.otherBands")}</SectionTitle>
        ) : (
          <PlayedToggle type="button" onClick={props.onToggleOther} aria-expanded={!!props.otherOpen}>
            <i className={`bi bi-chevron-${props.otherOpen ? "down" : "right"}`} aria-hidden="true"></i>
            {otherStatus === "ready"
              ? t("performance.playNext.otherBandsCount", { count: otherCount })
              : t("performance.playNext.otherBands")}
          </PlayedToggle>
        )}
        {(searching || props.otherOpen || otherStatus !== "ready") && body}
      </Section>
    );
  };

  return (
    <Body>
      <Header>
        <Title>{title}</Title>
        <CloseButton type="button" onClick={props.onClose} aria-label={t("common.close")}>
          <i className="bi bi-x-lg"></i>
        </CloseButton>
      </Header>
      <SearchWrap>
        <i className="bi bi-search" aria-hidden="true"></i>
        <SearchInput
          ref={props.inputRef}
          type="search"
          value={query}
          autoFocus={props.autoFocusSearch}
          placeholder={t("performance.playNext.searchPlaceholder")}
          aria-label={t("performance.playNext.searchPlaceholder")}
          aria-controls="play-next-list"
          aria-activedescendant={highlighted ? `play-next-${highlighted}` : undefined}
          onChange={(e) => props.onQueryChange(e.target.value)}
        />
      </SearchWrap>
      <List id="play-next-list" role="listbox" aria-label={title}>
        {props.continueItem && (
          <Section>
            <SectionTitle>{t("performance.playNext.nextInSetlist")}</SectionTitle>
            <Row
              type="button"
              id={`play-next-${CONTINUE_ROW}`}
              role="option"
              aria-selected={highlighted === CONTINUE_ROW}
              $highlighted={highlighted === CONTINUE_ROW}
              onMouseEnter={() => props.onHighlight(CONTINUE_ROW)}
              onClick={props.onPickContinue}
              data-testid="play-next-continue"
            >
              <i className={`bi ${CONTINUE_ICONS[props.continueItem.type]}`} aria-hidden="true"></i>
              <RowMain>
                <RowTitle>{props.continueItem.label}</RowTitle>
              </RowMain>
              <RowAction>{t("performance.playNext.continueHint")}</RowAction>
            </Row>
          </Section>
        )}

        {groups.remaining.length > 0 && (
          <Section>
            <SectionTitle>{t("performance.playNext.thisSetlist")}</SectionTitle>
            {groups.remaining.map((candidate) => songRow(candidate))}
          </Section>
        )}

        {/* A search that matches none of the library hides it (its "all in this setlist" hint would be wrong). */}
        {!(searching && props.libraryStatus === "ready" && groups.library.length === 0) && (
          <Section>
            <SectionTitle>{t("performance.playNext.bandLibrary")}</SectionTitle>
            {props.libraryStatus === "loading" && <Hint>{t("performance.playNext.libraryLoading")}</Hint>}
            {props.libraryStatus === "error" && (
              <Hint>
                {t("performance.playNext.libraryError")}{" "}
                <LinkButton type="button" onClick={props.onRetryLibrary}>
                  {t("common.retry")}
                </LinkButton>
              </Hint>
            )}
            {props.libraryStatus === "ready" && groups.library.length === 0 && (
              <Hint>{t("performance.playNext.libraryEmpty")}</Hint>
            )}
            {groups.library.map((candidate) => songRow(candidate))}
          </Section>
        )}

        {otherBands()}

        {groups.played.length > 0 && (
          <Section>
            <PlayedToggle type="button" onClick={props.onTogglePlayed} aria-expanded={props.playedOpen}>
              <i className={`bi bi-chevron-${props.playedOpen ? "down" : "right"}`} aria-hidden="true"></i>
              {t("performance.playNext.alreadyPlayed", { count: groups.played.length })}
            </PlayedToggle>
            {props.playedOpen && groups.played.map((candidate) => songRow(candidate, true))}
          </Section>
        )}

        {nothingMatches && <Hint>{t("performance.playNext.noMatches")}</Hint>}
      </List>
      <Footer>{t("performance.playNext.keyboardHint")}</Footer>
    </Body>
  );
}

const Body = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
`;

const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${theme.space[3]};
  padding: ${theme.space[4]} ${theme.space[5]} ${theme.space[3]};
`;

const Title = styled.h2`
  margin: 0;
  font-size: ${theme.fontSizes.h4};
  font-weight: ${theme.fontWeights.semibold};
  color: var(--color-text-primary);
`;

const CloseButton = styled.button`
  width: 44px;
  height: 44px;
  border-radius: ${theme.radius.base};
  border: 1px solid var(--color-border);
  background: transparent;
  color: var(--color-text-secondary);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;

  &:hover {
    color: var(--color-text-primary);
    border-color: ${theme.colors.brand.primary};
  }
`;

const SearchWrap = styled.label`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  margin: 0 ${theme.space[5]} ${theme.space[3]};
  padding: 0 ${theme.space[3]};
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.base};
  background: var(--color-bg-primary);
  color: var(--color-text-secondary);

  &:focus-within {
    border-color: ${theme.colors.brand.primary};
  }
`;

const SearchInput = styled.input`
  flex: 1;
  min-width: 0;
  height: 44px;
  border: none;
  outline: none;
  background: transparent;
  color: var(--color-text-primary);
  font-size: ${theme.fontSizes.body};
  ${noIosZoom}
`;

const List = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 ${theme.space[5]} ${theme.space[4]};
`;

const Section = styled.div`
  & + & {
    margin-top: ${theme.space[4]};
  }
`;

const SectionTitle = styled.div`
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.semibold};
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-secondary);
  margin-bottom: ${theme.space[2]};
`;

const Row = styled.button<{ $highlighted: boolean }>`
  width: 100%;
  min-height: 52px;
  display: flex;
  align-items: center;
  gap: ${theme.space[3]};
  padding: ${theme.space[2]} ${theme.space[3]};
  margin-bottom: ${theme.space[1]};
  border-radius: ${theme.radius.base};
  border: 1px solid ${(p) => (p.$highlighted ? theme.colors.brand.primary : "var(--color-border)")};
  background: ${(p) => (p.$highlighted ? "var(--color-bg-elevated)" : "transparent")};
  color: var(--color-text-primary);
  text-align: left;
  cursor: pointer;

  > i {
    color: ${theme.colors.brand.primary};
    font-size: ${theme.fontSizes.bodyLg};
  }
`;

const MedleyIcon = styled.i`
  color: ${theme.colors.brand.primary};
  flex-shrink: 0;
`;

const RowMain = styled.span`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
`;

const RowTitle = styled.span`
  font-weight: ${theme.fontWeights.semibold};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const RowMeta = styled.span`
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const PdfBadge = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-secondary);
  flex-shrink: 0;
`;

const RowAction = styled.span`
  font-size: ${theme.fontSizes.bodySm};
  color: ${theme.colors.brand.primary};
  flex-shrink: 0;
`;

const PlayedToggle = styled.button`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  min-height: 44px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--color-text-secondary);
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.semibold};
  text-transform: uppercase;
  letter-spacing: 0.04em;
  cursor: pointer;
`;

const BandHeader = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  margin: ${theme.space[2]} 0 ${theme.space[1]};
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.semibold};
  color: var(--color-text-primary);
`;

const BandDot = styled.span`
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex-shrink: 0;
`;

const Hint = styled.p`
  margin: ${theme.space[2]} 0;
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-secondary);
`;

const LinkButton = styled.button`
  border: none;
  background: none;
  padding: 0;
  color: ${theme.colors.brand.primary};
  text-decoration: underline;
  cursor: pointer;
`;

const Footer = styled.div`
  padding: ${theme.space[2]} ${theme.space[5]} calc(${theme.space[3]} + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--color-border);
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-secondary);

  @media (pointer: coarse) {
    display: none;
  }
`;


import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { theme } from "../../theme";
import { noIosZoom } from "../ui/fields";
import type { PlayNextCandidate, PlayNextGroups, PlayNextSong } from "../../utils/playNext";
import type { PlayNextLibraryStatus } from "../../hooks/usePlayNextLibrary";

import { CONTINUE_ROW, songRowId, type PlayNextContinueItem } from "./playNextRows";

export interface PlayNextSheetBodyProps<S extends PlayNextSong = PlayNextSong> {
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
export function PlayNextSheetBody<S extends PlayNextSong>(props: PlayNextSheetBodyProps<S>) {
  const { t } = useTranslation();
  const { groups, highlighted, query } = props;
  const nothingMatches =
    query.trim() !== "" && groups.remaining.length === 0 && groups.library.length === 0 && groups.played.length === 0;

  const title =
    props.mode === "encore"
      ? t("performance.playNext.encoreTitle")
      : props.mode === "advance"
      ? t("performance.playNext.advanceTitle")
      : t("performance.playNext.title");

  const row = (candidate: PlayNextCandidate<S>, action: "next" | "back") => {
    const id = songRowId(candidate.song.id);
    const meta = [candidate.song.key, candidate.song.tempo ? t("performance.playNext.bpm", { tempo: candidate.song.tempo }) : null]
      .filter(Boolean)
      .join(" · ");
    const pdfs = props.pdfCount(candidate.song.id);
    return (
      <Row
        key={id}
        type="button"
        id={`play-next-${id}`}
        role="option"
        aria-selected={highlighted === id}
        $highlighted={highlighted === id}
        onMouseEnter={() => props.onHighlight(id)}
        onClick={() => props.onPickSong(candidate)}
        data-testid="play-next-row"
      >
        <RowMain>
          <RowTitle>{candidate.song.title}</RowTitle>
          {(candidate.song.artist || meta) && (
            <RowMeta>{[candidate.song.artist, meta].filter(Boolean).join(" · ")}</RowMeta>
          )}
        </RowMain>
        {pdfs !== undefined && pdfs > 0 && (
          <PdfBadge title={t("performance.playNext.pdfCount", { count: pdfs })}>
            <i className="bi bi-file-earmark-music" aria-hidden="true"></i>
            {pdfs}
          </PdfBadge>
        )}
        {action === "back" && <RowAction>{t("performance.playNext.goBack")}</RowAction>}
      </Row>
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
            {groups.remaining.map((candidate) => row(candidate, "next"))}
          </Section>
        )}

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
          {props.libraryStatus === "ready" && groups.library.length === 0 && !nothingMatches && (
            <Hint>{t("performance.playNext.libraryEmpty")}</Hint>
          )}
          {groups.library.map((candidate) => row(candidate, "next"))}
        </Section>

        {groups.played.length > 0 && (
          <Section>
            <PlayedToggle type="button" onClick={props.onTogglePlayed} aria-expanded={props.playedOpen}>
              <i className={`bi bi-chevron-${props.playedOpen ? "down" : "right"}`} aria-hidden="true"></i>
              {t("performance.playNext.alreadyPlayed", { count: groups.played.length })}
            </PlayedToggle>
            {props.playedOpen && groups.played.map((candidate) => row(candidate, "back"))}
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


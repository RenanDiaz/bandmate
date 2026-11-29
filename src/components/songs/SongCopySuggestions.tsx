import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { theme } from "../../theme";
import type { CopyField } from "../../utils/songCopy";

/**
 * Under the new-song form's title: the same song in the user's other bands,
 * with a Use button, and a warning when this band already has it
 * (docs/specs/copy-songs-between-bands.md §2.6–§2.8). In the edit modal
 * (`mode="edit"`, §2.11) each suggestion has Fill empty fields and Replace
 * all instead. Presentational: the form owns the reads and the copy.
 */

/** How a suggestion fills the form: every field it has, or only blank ones. */
export type CopyHow = "replace" | "fillEmpty";

export interface CopySuggestion {
  id: string;
  bandName: string;
  title: string;
  artist?: string | null;
  key?: string | null;
  tempo?: number | null;
  /**
   * What copying it would add to (blank fields) or change in (different
   * values) the form; null until its full row has loaded. A suggestion with
   * nothing to add or change isn't shown (§2.13).
   */
  gain: { adds: CopyField[]; changes: CopyField[] } | null;
  /** How many of its PDFs this song lacks (§2.15, §2.16); null = not counted. */
  pdfs?: number | null;
}

/** Most useful first: what a musician copies a song for. */
const FIELD_ORDER: CopyField[] = [
  "lyrics",
  "chords",
  "key",
  "tempo",
  "duration",
  "timeSignature",
  "tags",
  "language",
  "country",
  "album",
  "albumArt",
  "releaseDate",
  "spotifyUrl",
  "popularity",
  "energy",
  "danceability",
];
const MAX_FIELDS_SHOWN = 4;

const hasGain = (s: CopySuggestion) =>
  s.gain !== null && s.gain.adds.length + s.gain.changes.length + (s.pdfs ?? 0) > 0;

interface Props {
  /** `add`: the new-song form (Use). `edit`: the edit modal (Fill empty / Replace all). */
  mode?: "add" | "edit";
  suggestions: CopySuggestion[];
  /** The suggestion last used, shown as copied. */
  copiedId: string | null;
  /** The band the form was filled from, for the hint (stays after edits). */
  copiedBandName: string | null;
  /** A song of this band with the same title, if any. */
  duplicate: { title: string; artist?: string | null } | null;
  /** The suggestion whose full row is loading after a tap on Use. */
  loadingId: string | null;
  disabled: boolean;
  onUse: (id: string, how: CopyHow) => void;
  /** Edit modal: copy the suggestion's PDFs into the song (asks first). */
  onCopySheetMusic?: (id: string) => void;
  /**
   * Add form, after Use (§2.16): "Also copy its sheet music (N PDFs)", run
   * after the song is created. Omitted when the used song has no PDFs.
   */
  sheetMusicOption?: { count: number; checked: boolean; onChange: (checked: boolean) => void };
}

const songLabel = (title: string, artist?: string | null) => (artist ? `${title} — ${artist}` : title);

export function SongCopySuggestions({
  mode = "add",
  suggestions,
  copiedId,
  copiedBandName,
  duplicate,
  loadingId,
  disabled,
  onUse,
  onCopySheetMusic,
  sheetMusicOption,
}: Props) {
  const { t } = useTranslation();
  // Hidden until loaded and when they bring nothing; the add form keeps the
  // one it just used (shown as copied).
  const visible = suggestions.filter((s) => hasGain(s) || (mode === "add" && s.id === copiedId));
  if (!duplicate && visible.length === 0 && !copiedBandName) return null;

  const fieldList = (fields: CopyField[]) => {
    const sorted = [...fields].sort((a, b) => FIELD_ORDER.indexOf(a) - FIELD_ORDER.indexOf(b));
    const names = sorted.slice(0, MAX_FIELDS_SHOWN).map((field) => t(`songs.copy.fields.${field}`));
    const rest = sorted.length - MAX_FIELDS_SHOWN;
    if (rest > 0) names.push(t("songs.copy.more", { count: rest }));
    return names.join(", ");
  };

  return (
    <Wrapper>
      {duplicate && (
        <Duplicate role="status">
          <i className="bi bi-exclamation-triangle" aria-hidden="true"></i>
          {t("songs.copy.duplicate", { song: songLabel(duplicate.title, duplicate.artist) })}
        </Duplicate>
      )}

      {visible.length > 0 && (
        <Panel aria-label={t("songs.copy.suggestionsTitle")}>
          <PanelTitle>
            <i className="bi bi-collection" aria-hidden="true"></i>
            {t("songs.copy.suggestionsTitle")}
          </PanelTitle>
          <List>
            {visible.map((s) => {
              const meta = [s.key, s.tempo ? t("songs.copy.bpm", { tempo: s.tempo }) : null].filter(Boolean);
              const adds = s.gain?.adds ?? [];
              const changes = s.gain?.changes ?? [];
              const pdfs = s.pdfs ?? 0;
              const addsText = [
                adds.length > 0 ? fieldList(adds) : null,
                pdfs > 0 ? t("songs.copy.pdfCount", { count: pdfs }) : null,
              ]
                .filter(Boolean)
                .join(", ");
              const copied = s.id === copiedId;
              // The add form's used suggestion: the checkbox below says what's left (its PDFs).
              const showGain = !(mode === "add" && copied) && (addsText || changes.length > 0);
              const busy = disabled || loadingId !== null;
              const fillDisabled = busy || (s.gain?.adds.length ?? 0) === 0;
              const spinner = loadingId === s.id && <i className="bi bi-arrow-repeat" aria-hidden="true"></i>;
              return (
                <Row key={s.id}>
                  <RowText>
                    <RowTitle>{songLabel(s.title, s.artist)}</RowTitle>
                    <RowMeta>
                      <BandName>{s.bandName}</BandName>
                      {meta.map((part) => (
                        <span key={part}> · {part}</span>
                      ))}
                    </RowMeta>
                    {showGain && (
                      <Gain>
                        {addsText && <Adds>{t("songs.copy.adds", { fields: addsText })}</Adds>}
                        {addsText && changes.length > 0 && " · "}
                        {changes.length > 0 && <span>{t("songs.copy.changes", { fields: fieldList(changes) })}</span>}
                      </Gain>
                    )}
                  </RowText>
                  {mode === "edit" ? (
                    <Actions>
                      <UseButton
                        type="button"
                        onClick={() => onUse(s.id, "fillEmpty")}
                        disabled={fillDisabled}
                        aria-label={t("songs.copy.fillEmptyAria", { band: s.bandName })}
                      >
                        {spinner}
                        {t("songs.copy.fillEmpty")}
                      </UseButton>
                      <UseButton
                        type="button"
                        $quiet
                        onClick={() => onUse(s.id, "replace")}
                        disabled={busy || adds.length + changes.length === 0}
                        aria-label={t("songs.copy.replaceAllAria", { band: s.bandName })}
                      >
                        {t("songs.copy.replaceAll")}
                      </UseButton>
                      {pdfs > 0 && onCopySheetMusic && (
                        <UseButton
                          type="button"
                          $quiet
                          onClick={() => onCopySheetMusic(s.id)}
                          disabled={busy}
                          aria-label={t("songs.copy.copySheetMusicAria", { count: pdfs, band: s.bandName })}
                        >
                          <i className="bi bi-file-earmark-music" aria-hidden="true"></i>
                          {t("songs.copy.copySheetMusic", { count: pdfs })}
                        </UseButton>
                      )}
                    </Actions>
                  ) : copied ? (
                    <Copied>
                      <i className="bi bi-check-circle-fill" aria-hidden="true"></i>
                      {t("songs.copy.used")}
                    </Copied>
                  ) : (
                    <UseButton
                      type="button"
                      onClick={() => onUse(s.id, "replace")}
                      disabled={busy}
                      aria-label={t("songs.copy.useAria", { song: s.title, band: s.bandName })}
                    >
                      {spinner}
                      {t("songs.copy.use")}
                    </UseButton>
                  )}
                </Row>
              );
            })}
          </List>
        </Panel>
      )}

      {copiedBandName && (
        <Hint>
          <i className="bi bi-info-circle" aria-hidden="true"></i>
          {t(
            mode === "edit"
              ? "songs.copy.editHint"
              : sheetMusicOption
                ? "songs.copy.copiedHintPdfs"
                : "songs.copy.copiedHint",
            { band: copiedBandName }
          )}
        </Hint>
      )}

      {mode === "add" && copiedBandName && sheetMusicOption && (
        <PdfOption>
          <input
            type="checkbox"
            checked={sheetMusicOption.checked}
            disabled={disabled}
            onChange={(e) => sheetMusicOption.onChange(e.target.checked)}
          />
          <i className="bi bi-file-earmark-music" aria-hidden="true"></i>
          {t("songs.copy.alsoCopySheetMusic", { count: sheetMusicOption.count })}
        </PdfOption>
      )}
    </Wrapper>
  );
}

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[2]};
`;

const PdfOption = styled.label`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  margin: 0;
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-primary);
  cursor: pointer;

  input {
    flex-shrink: 0;
    width: 18px;
    height: 18px;
    accent-color: ${theme.colors.brand.primary};
  }
`;

const Duplicate = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  color: ${theme.colors.semantic.warning};
  font-size: ${theme.fontSizes.bodySm};
`;

const Panel = styled.section`
  padding: ${theme.space[3]} ${theme.space[4]};
  background: var(--color-bg-primary);
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.base};
`;

const PanelTitle = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.semibold};
  color: var(--color-text-secondary);
  margin-bottom: ${theme.space[2]};

  i {
    color: ${theme.colors.brand.primary};
  }
`;

const List = styled.ul`
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
`;

const Row = styled.li`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: ${theme.space[3]};
  padding: ${theme.space[2]} 0;

  & + & {
    border-top: 1px solid var(--color-border);
  }
`;

const RowText = styled.div`
  min-width: 0;
`;

const RowTitle = styled.div`
  color: var(--color-text-primary);
  font-weight: ${theme.fontWeights.medium};
  overflow-wrap: anywhere;
`;

const RowMeta = styled.div`
  color: var(--color-text-tertiary);
  font-size: ${theme.fontSizes.bodySm};
`;

const Gain = styled.div`
  color: var(--color-text-tertiary);
  font-size: ${theme.fontSizes.bodySm};
`;

const Adds = styled.span`
  color: ${theme.colors.semantic.success};
`;

const BandName = styled.span`
  color: var(--color-text-secondary);
`;

const Actions = styled.div`
  /* Both buttons stay on one line; the pair moves under the title when narrow. */
  flex: 0 0 auto;
  max-width: 100%;
  display: flex;
  flex-wrap: wrap;
  gap: ${theme.space[2]};
  margin-left: auto;
`;

const UseButton = styled.button<{ $quiet?: boolean }>`
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: ${theme.space[1]};
  min-height: 36px;
  padding: ${theme.space[1]} ${theme.space[3]};
  background: transparent;
  border: 1px solid ${({ $quiet }) => ($quiet ? "var(--color-border)" : theme.colors.brand.primary)};
  border-radius: ${theme.radius.base};
  color: ${({ $quiet }) => ($quiet ? "var(--color-text-secondary)" : theme.colors.brand.primary)};
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.semibold};
  cursor: pointer;
  transition: all ${theme.transitions.fast} ease;

  &:hover:not(:disabled) {
    background: ${theme.colors.brand.primary};
    color: white;
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
`;

const Copied = styled.span`
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: ${theme.space[1]};
  color: ${theme.colors.semantic.success};
  font-size: ${theme.fontSizes.bodySm};
`;

const Hint = styled.div`
  display: flex;
  align-items: flex-start;
  gap: ${theme.space[2]};
  color: var(--color-text-tertiary);
  font-size: ${theme.fontSizes.bodySm};

  i {
    margin-top: 2px;
  }
`;

import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { theme } from "../../theme";
import { INSTRUMENT_OPTIONS } from "../../services/songSheetMusicService";
import { importRowChip, type ImportRow } from "../../utils/sheetMusicImport";

/**
 * Presentational parts of the band-wide sheet music import
 * (docs/specs/sheet-music-management.md, PR 2.2). No portals, no service calls.
 */

export interface ImportSongOption {
  id: string;
  label: string;
}

interface RowsProps {
  rows: ImportRow[];
  songs: ImportSongOption[];
  busy: boolean;
  onSongChange: (key: string, songId: string | null) => void;
  onNameChange: (key: string, name: string) => void;
  onInstrumentChange: (key: string, instrument: string) => void;
  onIncludeChange: (key: string, include: boolean) => void;
}

export function ImportReviewRows({
  rows,
  songs,
  busy,
  onSongChange,
  onNameChange,
  onInstrumentChange,
  onIncludeChange,
}: RowsProps) {
  const { t } = useTranslation();

  return (
    <List>
      {rows.map((row) => {
        const chip = importRowChip(row);
        const locked = busy || row.status === "done" || row.status === "uploading";
        return (
          <Row key={row.key} data-chip={chip} $muted={!row.include && row.status !== "done"}>
            <RowTop>
              <IncludeBox
                type="checkbox"
                checked={row.include}
                disabled={locked || row.songId === null}
                onChange={(e) => onIncludeChange(row.key, e.target.checked)}
                aria-label={t("sheetMusic.import.includeFile", { name: row.file.name })}
              />
              <FileLabel title={row.file.name}>{row.file.name}</FileLabel>
              <Chip data-chip={chip}>{t(`sheetMusic.import.chip.${chip}`)}</Chip>
            </RowTop>
            <Fields>
              <Field
                as="select"
                value={row.songId ?? ""}
                disabled={locked}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => onSongChange(row.key, e.target.value || null)}
                aria-label={t("sheetMusic.import.song")}
              >
                <option value="">{t("sheetMusic.import.pickSong")}</option>
                {songs.map((song) => (
                  <option key={song.id} value={song.id}>
                    {song.label}
                  </option>
                ))}
              </Field>
              <Field
                type="text"
                value={row.name}
                disabled={locked}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => onNameChange(row.key, e.target.value)}
                aria-label={t("sheetMusic.name")}
                placeholder={t("sheetMusic.namePlaceholder")}
                $invalid={row.include && !row.name.trim()}
              />
              <Field
                as="select"
                value={row.instrument}
                disabled={locked}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => onInstrumentChange(row.key, e.target.value)}
                aria-label={t("sheetMusic.instrument")}
              >
                <option value="">{t("sheetMusic.noInstrument")}</option>
                {INSTRUMENT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Field>
            </Fields>
          </Row>
        );
      })}
    </List>
  );
}

interface SummaryProps {
  uploaded: number;
  failed: number;
  skipped: number;
}

export function ImportSummary({ uploaded, failed, skipped }: SummaryProps) {
  const { t } = useTranslation();
  return (
    <SummaryList>
      <SummaryItem data-kind="uploaded">
        <i className="bi bi-check-circle-fill" />
        {t("sheetMusic.import.summaryUploaded", { count: uploaded })}
      </SummaryItem>
      {failed > 0 && (
        <SummaryItem data-kind="failed">
          <i className="bi bi-exclamation-circle-fill" />
          {t("sheetMusic.import.summaryFailed", { count: failed })}
        </SummaryItem>
      )}
      {skipped > 0 && (
        <SummaryItem data-kind="skipped">
          <i className="bi bi-dash-circle" />
          {t("sheetMusic.import.summarySkipped", { count: skipped })}
        </SummaryItem>
      )}
    </SummaryList>
  );
}

const List = styled.ul`
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: ${theme.space[2]};
`;

const Row = styled.li<{ $muted: boolean }>`
  background: var(--color-bg-tertiary);
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.base};
  padding: ${theme.space[2]} ${theme.space[3]};
  display: flex;
  flex-direction: column;
  gap: ${theme.space[2]};
  opacity: ${({ $muted }) => ($muted ? 0.65 : 1)};

  &[data-chip="failed"] {
    border-color: ${theme.colors.semantic.error};
  }
`;

const RowTop = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  min-width: 0;
`;

const IncludeBox = styled.input`
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  accent-color: ${theme.colors.brand.primary};
`;

const FileLabel = styled.span`
  flex: 1;
  min-width: 0;
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Chip = styled.span`
  flex-shrink: 0;
  font-size: ${theme.fontSizes.bodyXs};
  font-weight: ${theme.fontWeights.medium};
  padding: 2px ${theme.space[2]};
  border-radius: ${theme.radius.sm};
  background: var(--color-bg-secondary);
  color: var(--color-text-secondary);

  &[data-chip="matched"],
  &[data-chip="done"] {
    color: ${theme.colors.semantic.success};
  }
  &[data-chip="ambiguous"],
  &[data-chip="duplicate"] {
    color: ${theme.colors.semantic.warning};
  }
  &[data-chip="failed"] {
    color: ${theme.colors.semantic.error};
  }
`;

const Fields = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) 9rem;
  gap: ${theme.space[2]};

  @media (max-width: ${theme.breakpoints.md}) {
    grid-template-columns: 1fr;
  }
`;

const Field = styled.input<{ $invalid?: boolean }>`
  width: 100%;
  min-width: 0;
  padding: ${theme.space[2]};
  background: var(--color-bg-primary);
  border: 1px solid ${({ $invalid }) => ($invalid ? theme.colors.semantic.error : "var(--color-border)")};
  border-radius: ${theme.radius.base};
  color: var(--color-text-primary);
  font-size: ${theme.fontSizes.body};

  &:focus {
    outline: none;
    border-color: ${theme.colors.brand.primary};
  }
  &:disabled {
    opacity: 0.6;
  }
`;

const SummaryList = styled.ul`
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: ${theme.space[2]};
`;

const SummaryItem = styled.li`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  font-size: ${theme.fontSizes.body};

  &[data-kind="uploaded"] i {
    color: ${theme.colors.semantic.success};
  }
  &[data-kind="failed"] i {
    color: ${theme.colors.semantic.error};
  }
  &[data-kind="skipped"] i {
    color: var(--color-text-secondary);
  }
`;

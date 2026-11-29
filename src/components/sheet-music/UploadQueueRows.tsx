import { useTranslation } from "react-i18next";
import styled from "styled-components";
import { theme } from "../../theme";
import { INSTRUMENT_OPTIONS } from "../../services/songSheetMusicService";
import { Select } from "../ui/Select";

export type UploadQueueStatus = "pending" | "uploading" | "done" | "failed";

/** One picked PDF waiting to be uploaded (docs/specs/sheet-music-management.md, PR 2.1). */
export interface UploadQueueItem {
  key: string;
  file: File;
  name: string;
  instrument: string;
  status: UploadQueueStatus;
}

interface Props {
  items: UploadQueueItem[];
  /** True while an upload runs: fields and Remove are disabled. */
  busy: boolean;
  onChange: (key: string, patch: Partial<Pick<UploadQueueItem, "name" | "instrument">>) => void;
  onRemove: (key: string) => void;
}

const STATUS_ICON: Record<UploadQueueStatus, string> = {
  pending: "bi-file-earmark-pdf",
  uploading: "bi-arrow-repeat",
  done: "bi-check-circle-fill",
  failed: "bi-exclamation-circle-fill",
};

/**
 * One row per picked PDF: name and instrument (both editable), status and
 * Remove. Presentational: no portals, no service calls.
 */
export function UploadQueueRows({ items, busy, onChange, onRemove }: Props) {
  const { t } = useTranslation();

  return (
    <List>
      {items.map((item) => {
        const locked = busy || item.status === "done" || item.status === "uploading";
        return (
          <Row key={item.key} data-status={item.status}>
            <RowHeader>
              <StatusIcon $status={item.status} aria-label={t(`sheetMusic.queueStatus.${item.status}`)}>
                <i className={`bi ${STATUS_ICON[item.status]}`} />
              </StatusIcon>
              <FileLabel title={item.file.name}>{item.file.name}</FileLabel>
              {!locked && (
                <RemoveButton
                  type="button"
                  onClick={() => onRemove(item.key)}
                  aria-label={t("sheetMusic.removeFromList", { name: item.file.name })}
                  title={t("sheetMusic.removeFromList", { name: item.file.name })}
                >
                  <i className="bi bi-x" />
                </RemoveButton>
              )}
            </RowHeader>
            <Fields>
              <Field
                type="text"
                value={item.name}
                disabled={locked}
                onChange={(e) => onChange(item.key, { name: e.target.value })}
                aria-label={t("sheetMusic.name")}
                placeholder={t("sheetMusic.namePlaceholder")}
                $invalid={!item.name.trim()}
              />
              <SelectField
                value={item.instrument}
                disabled={locked}
                onChange={(e) => onChange(item.key, { instrument: e.target.value })}
                aria-label={t("sheetMusic.instrument")}
              >
                <option value="">{t("sheetMusic.noInstrument")}</option>
                {INSTRUMENT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </SelectField>
            </Fields>
          </Row>
        );
      })}
    </List>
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

const Row = styled.li`
  background: ${theme.colors.dark.bg.primary};
  border: 1px solid ${theme.colors.dark.border.default};
  border-radius: ${theme.radius.base};
  padding: ${theme.space[2]} ${theme.space[3]};
  display: flex;
  flex-direction: column;
  gap: ${theme.space[2]};

  &[data-status="failed"] {
    border-color: ${theme.colors.semantic.error};
  }
  &[data-status="done"] {
    opacity: 0.7;
  }
`;

const RowHeader = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  min-width: 0;
`;

const StatusIcon = styled.span<{ $status: UploadQueueStatus }>`
  flex-shrink: 0;
  color: ${({ $status }) =>
    $status === "done"
      ? theme.colors.semantic.success
      : $status === "failed"
        ? theme.colors.semantic.error
        : theme.colors.brand.primary};

  ${({ $status }) =>
    $status === "uploading" &&
    `
    i { display: inline-block; animation: queue-spin 1s linear infinite; }
    @keyframes queue-spin { to { transform: rotate(360deg); } }
  `}
`;

const FileLabel = styled.span`
  flex: 1;
  min-width: 0;
  font-size: ${theme.fontSizes.bodyXs};
  color: ${theme.colors.dark.text.secondary};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const RemoveButton = styled.button`
  flex-shrink: 0;
  background: none;
  border: none;
  color: ${theme.colors.dark.text.secondary};
  font-size: ${theme.fontSizes.h5};
  line-height: 1;
  padding: 0 ${theme.space[1]};
  cursor: pointer;

  &:hover {
    color: ${theme.colors.dark.text.primary};
  }
`;

const Fields = styled.div`
  display: grid;
  grid-template-columns: 1fr 9.5rem;
  gap: ${theme.space[2]};

  @media (max-width: ${theme.breakpoints.sm}) {
    grid-template-columns: 1fr;
  }
`;

const fieldCss = `
  width: 100%;
  min-width: 0;
  padding: ${theme.space[2]};
  background: ${theme.colors.dark.bg.secondary};
  border: 1px solid ${theme.colors.dark.border.default};
  border-radius: ${theme.radius.base};
  color: ${theme.colors.dark.text.primary};
  font-size: ${theme.fontSizes.body};

  &:focus {
    outline: none;
    border-color: ${theme.colors.brand.primary};
  }
  &:disabled {
    opacity: 0.6;
  }
`;

const Field = styled.input<{ $invalid: boolean }>`
  ${fieldCss}
  ${({ $invalid }) => ($invalid ? `border-color: ${theme.colors.semantic.error};` : "")}
`;

const SelectField = styled(Select).attrs({ $size: "sm" as const, $surface: "secondary" as const })`
  width: 100%;
  font-size: ${theme.fontSizes.body};
`;

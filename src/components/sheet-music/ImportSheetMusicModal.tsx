import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, ModalBody, ModalFooter, ModalHeader, Spinner } from "reactstrap";
import styled from "styled-components";
import { theme } from "../../theme";
import { PrimaryButton, SecondaryButton } from "../ui/buttons";
import type { Song } from "../../services/songsService";
import { addSheetMusic, type SheetMusicSummary } from "../../services/songSheetMusicService";
import { isPermissionDenied } from "../../services/permissionError";
import {
  MAX_IMPORT_FILES,
  buildImportRows,
  canUpload,
  needsAttention,
  rowsToUpload,
  withName,
  withSong,
  type ExistingSheetMusicNames,
  type ImportRow,
} from "../../utils/sheetMusicImport";
import { ImportReviewRows, ImportSummary, type ImportSongOption } from "./ImportSheetMusicBodies";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  bandId: number;
  songs: Song[];
  /** Existing PDFs per song, for the duplicate check; null skips it. */
  summary: SheetMusicSummary | null;
  /** Called after an upload run that saved at least one PDF. */
  onImported: () => void;
}

type Step = "pick" | "review" | "done";

const supportsFolders = typeof HTMLInputElement !== "undefined" && "webkitdirectory" in HTMLInputElement.prototype;

/**
 * Band-wide sheet music import (docs/specs/sheet-music-management.md, PR 2.2):
 * pick many PDFs (or a folder), review the file → song matches, upload the
 * included rows one at a time.
 */
export function ImportSheetMusicModal({ isOpen, onClose, bandId, songs, summary, onImported }: Props) {
  const { t } = useTranslation();
  const [step, setStep] = useState<Step>("pick");
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [notices, setNotices] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [onlyAttention, setOnlyAttention] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const keyRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const matchSongs = useMemo(
    () => songs.map((song) => ({ id: song.id, title: song.title, artist: song.artist })),
    [songs]
  );
  const songOptions = useMemo<ImportSongOption[]>(
    () =>
      [...songs]
        .sort((a, b) => a.title.localeCompare(b.title))
        .map((song) => ({ id: song.id, label: song.artist ? `${song.title} — ${song.artist}` : song.title })),
    [songs]
  );
  const existing = useMemo<ExistingSheetMusicNames | null>(
    () => (summary ? new Map([...summary].map(([songId, entry]) => [songId, entry.names])) : null),
    [summary]
  );

  // The folder input needs a non-standard attribute React doesn't type. Set it
  // whenever the element mounts: reactstrap's Modal renders its body a render
  // after `isOpen` flips, so an effect keyed on `isOpen` ran while the input
  // didn't exist yet and the picker opened as a plain file picker.
  const setFolderInput = useCallback((input: HTMLInputElement | null) => {
    input?.setAttribute("webkitdirectory", "");
    folderInputRef.current = input;
  }, []);

  // Closing or reloading the tab mid-upload asks first.
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  const reset = () => {
    setStep("pick");
    setRows([]);
    setNotices([]);
    setError(null);
    setProgress({ done: 0, total: 0 });
    setOnlyAttention(false);
  };

  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const addFiles = (files: File[]) => {
    if (files.length === 0) return;
    const built = buildImportRows(files, matchSongs, existing, {
      firstKey: keyRef.current,
      alreadyQueued: rows.length,
    });
    keyRef.current += built.rows.length;
    const next: string[] = [];
    if (built.rejected.length > 0) next.push(t("sheetMusic.filesSkipped", { names: built.rejected.join(", ") }));
    if (built.truncated > 0) next.push(t("sheetMusic.import.truncated", { count: built.truncated, max: MAX_IMPORT_FILES }));
    setNotices(next);
    if (built.rows.length > 0) {
      setRows((previous) => [...previous, ...built.rows]);
      setStep("review");
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (folderInputRef.current) folderInputRef.current.value = "";
  };

  const updateRow = (key: string, change: (row: ImportRow) => ImportRow) =>
    setRows((previous) => previous.map((row) => (row.key === key ? change(row) : row)));

  const upload = async () => {
    const pending = rowsToUpload(rows);
    if (pending.length === 0) return;
    setBusy(true);
    setError(null);
    setProgress({ done: 0, total: pending.length });

    let uploaded = 0;
    let denied = false;
    for (const row of pending) {
      updateRow(row.key, (r) => ({ ...r, status: "uploading" }));
      try {
        await addSheetMusic(row.file, {
          bandId,
          songId: row.songId as string,
          name: row.name.trim(),
          instrument: row.instrument || undefined,
        });
        updateRow(row.key, (r) => ({ ...r, status: "done" }));
        uploaded += 1;
        setProgress((p) => ({ ...p, done: p.done + 1 }));
      } catch (err) {
        console.error("Import upload failed:", row.file.name, err);
        updateRow(row.key, (r) => ({ ...r, status: "failed" }));
        if (isPermissionDenied(err)) {
          denied = true;
          break;
        }
      }
    }

    setBusy(false);
    if (uploaded > 0) onImported();
    if (denied) {
      setError(t("common.noPermission"));
      // Rows after the refusal were never tried: back to idle.
      setRows((previous) => previous.map((r) => (r.status === "uploading" ? { ...r, status: "idle" } : r)));
    }
    setStep("done");
  };

  const pendingCount = rowsToUpload(rows).length;
  const attentionCount = rows.filter(needsAttention).length;
  const visibleRows = onlyAttention ? rows.filter(needsAttention) : rows;
  const counts = {
    uploaded: rows.filter((r) => r.status === "done").length,
    failed: rows.filter((r) => r.status === "failed").length,
    skipped: rows.filter((r) => !r.include && r.status !== "done").length,
  };

  const pickZone = (
    <DropZone
      $isDragging={isDragging}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        addFiles(Array.from(e.dataTransfer.files ?? []));
      }}
    >
      <i className="bi bi-cloud-arrow-up" />
      <strong>{rows.length > 0 ? t("sheetMusic.dropMore") : t("sheetMusic.import.dropHere")}</strong>
      <PickButtons>
        <SecondaryButton type="button" onClick={() => fileInputRef.current?.click()}>
          <i className="bi bi-file-earmark-pdf" /> {t("sheetMusic.import.pickFiles")}
        </SecondaryButton>
        {supportsFolders && (
          <SecondaryButton type="button" onClick={() => folderInputRef.current?.click()}>
            <i className="bi bi-folder2-open" /> {t("sheetMusic.import.pickFolder")}
          </SecondaryButton>
        )}
      </PickButtons>
      <Hint>{t("sheetMusic.import.limits", { max: MAX_IMPORT_FILES })}</Hint>
      <HiddenInput
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        onChange={(e) => addFiles(Array.from(e.target.files ?? []))}
      />
      {supportsFolders && (
        <HiddenInput ref={setFolderInput} type="file" onChange={(e) => addFiles(Array.from(e.target.files ?? []))} />
      )}
    </DropZone>
  );

  return (
    <Modal isOpen={isOpen} toggle={close} size="lg" backdrop={busy ? "static" : true} keyboard={!busy}>
      <ModalHeader toggle={busy ? undefined : close}>{t("sheetMusic.import.title")}</ModalHeader>
      <ModalBody>
        {step === "pick" && (
          <>
            <Intro>{t("sheetMusic.import.intro")}</Intro>
            {pickZone}
          </>
        )}

        {step === "review" && (
          <>
            <ReviewHeader>
              <span>{t("sheetMusic.import.reviewCounts", { files: rows.length, ready: pendingCount })}</span>
              {attentionCount > 0 && (
                <FilterLabel>
                  <input
                    type="checkbox"
                    checked={onlyAttention}
                    onChange={(e) => setOnlyAttention(e.target.checked)}
                  />
                  {t("sheetMusic.import.needsAttention", { count: attentionCount })}
                </FilterLabel>
              )}
            </ReviewHeader>
            <ImportReviewRows
              rows={visibleRows}
              songs={songOptions}
              busy={busy}
              onSongChange={(key, songId) => updateRow(key, (row) => withSong(row, songId, matchSongs, existing))}
              onNameChange={(key, name) => updateRow(key, (row) => withName(row, name, existing))}
              onInstrumentChange={(key, instrument) => updateRow(key, (row) => ({ ...row, instrument }))}
              onIncludeChange={(key, include) => updateRow(key, (row) => ({ ...row, include }))}
            />
            {!busy && <AddMore>{pickZone}</AddMore>}
          </>
        )}

        {step === "done" && (
          <>
            <ImportSummary {...counts} />
            {counts.failed > 0 && (
              <ImportReviewRows
                rows={rows.filter((r) => r.status === "failed")}
                songs={songOptions}
                busy={busy}
                onSongChange={(key, songId) => updateRow(key, (row) => withSong(row, songId, matchSongs, existing))}
                onNameChange={(key, name) => updateRow(key, (row) => withName(row, name, existing))}
                onInstrumentChange={(key, instrument) => updateRow(key, (row) => ({ ...row, instrument }))}
                onIncludeChange={(key, include) => updateRow(key, (row) => ({ ...row, include }))}
              />
            )}
          </>
        )}

        {notices.map((notice) => (
          <Notice key={notice} role="status">
            <i className="bi bi-info-circle" /> {notice}
          </Notice>
        ))}
        {error && (
          <ErrorLine role="alert">
            <i className="bi bi-exclamation-triangle" /> {error}
          </ErrorLine>
        )}
      </ModalBody>
      <ModalFooter>
        <SecondaryButton type="button" onClick={close} disabled={busy}>
          {step === "done" ? t("common.close") : t("common.cancel")}
        </SecondaryButton>
        {step === "review" && (
          <PrimaryButton type="button" onClick={upload} disabled={busy || !canUpload(rows)}>
            {busy ? (
              <>
                <Spinner size="sm" /> {t("sheetMusic.uploadingProgress", progress)}
              </>
            ) : (
              <>
                <i className="bi bi-cloud-arrow-up" /> {t("sheetMusic.uploadCount", { count: Math.max(pendingCount, 1) })}
              </>
            )}
          </PrimaryButton>
        )}
        {step === "done" && counts.failed > 0 && (
          <PrimaryButton
            type="button"
            onClick={() => {
              setStep("review");
              setOnlyAttention(true);
            }}
            disabled={busy}
          >
            <i className="bi bi-arrow-clockwise" /> {t("sheetMusic.import.reviewFailed", { count: counts.failed })}
          </PrimaryButton>
        )}
      </ModalFooter>
    </Modal>
  );
}

const Intro = styled.p`
  color: var(--color-text-secondary);
  font-size: ${theme.fontSizes.bodySm};
  margin-bottom: ${theme.space[3]};
`;

const DropZone = styled.div<{ $isDragging: boolean }>`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${theme.space[2]};
  padding: ${theme.space[5]} ${theme.space[3]};
  border: 2px dashed ${({ $isDragging }) => ($isDragging ? theme.colors.brand.primary : "var(--color-border)")};
  border-radius: ${theme.radius.base};
  background: ${({ $isDragging }) => ($isDragging ? "rgba(139, 92, 246, 0.08)" : "transparent")};
  text-align: center;

  > i {
    font-size: 2rem;
    color: ${theme.colors.brand.primary};
  }
`;

const PickButtons = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: ${theme.space[2]};
`;

const Hint = styled.div`
  font-size: ${theme.fontSizes.bodyXs};
  color: var(--color-text-secondary);
`;

const HiddenInput = styled.input`
  display: none;
`;

const ReviewHeader = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: ${theme.space[2]};
  margin-bottom: ${theme.space[3]};
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-secondary);
`;

const FilterLabel = styled.label`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  cursor: pointer;
  color: ${theme.colors.semantic.warning};

  input {
    width: 16px;
    height: 16px;
    accent-color: ${theme.colors.brand.primary};
  }
`;

const AddMore = styled.div`
  margin-top: ${theme.space[3]};
`;

const Notice = styled.div`
  margin-top: ${theme.space[3]};
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-secondary);
`;

const ErrorLine = styled.div`
  margin-top: ${theme.space[3]};
  font-size: ${theme.fontSizes.bodySm};
  color: ${theme.colors.semantic.error};
`;

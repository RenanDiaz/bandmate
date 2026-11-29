import { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import styled from "styled-components";
import { useTranslation } from "react-i18next";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { theme } from "../theme";
import { deleteSheetMusicFile, getSheetMusicUrl } from "../services/sheetMusicStorageService";
import {
  getSheetMusicForSong,
  addSheetMusic,
  updateSheetMusicDetails,
  replaceSheetMusicFile,
  updateSheetMusicPageTimings,
  deleteSheetMusic,
  reorderSheetMusic,
  getInstrumentIcon,
  INSTRUMENT_OPTIONS,
  type SheetMusic,
} from "../services/songSheetMusicService";
import PageTimingSyncModal from "./PageTimingSyncModal";
import { ConfirmModal } from "./ConfirmModal";
import type { PageTiming } from "../services/songsService";
import { isPermissionDenied } from "../services/permissionError";
import { countPdfPages } from "../lib/pdfPageCount";
import { trimPageTimings } from "../utils/pageTimings";
import { guessInstrument, suggestSheetMusicName } from "../utils/sheetMusicNames";
import { UploadQueueRows, type UploadQueueItem } from "./sheet-music/UploadQueueRows";

interface SheetMusicUploadProps {
  songId: string;
  bandId: number;
  /** Removed from the start of picked file names for the suggested PDF name. */
  songTitle?: string;
  backingTrackUrl?: string;
  onUpdate?: () => void;
}

type ConfirmState = {
  title: string;
  message: string;
  confirmLabel: string;
  tone?: "danger" | "primary";
  action: () => Promise<void>;
};

const Container = styled.div`
  background: ${theme.colors.dark.bg.secondary};
  border: 1px solid ${theme.colors.dark.border.default};
  border-radius: ${theme.radius.base};
  padding: ${theme.space[4]};
`;

const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: ${theme.space[3]};
`;

const Title = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  color: ${theme.colors.dark.text.primary};
  font-weight: ${theme.fontWeights.semibold};

  i {
    color: ${theme.colors.brand.primary};
  }
`;

const AddButton = styled.button`
  background: ${theme.colors.brand.primary};
  border: none;
  color: white;
  padding: ${theme.space[2]} ${theme.space[3]};
  border-radius: ${theme.radius.base};
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.medium};
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  transition: all ${theme.transitions.fast} ease;

  &:hover {
    background: ${theme.colors.brand.primaryHover};
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

const SheetMusicList = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[2]};
`;

const SheetMusicItem = styled.div<{ $isDragging?: boolean }>`
  display: flex;
  align-items: center;
  gap: ${theme.space[3]};
  padding: ${theme.space[3]};
  background: ${({ $isDragging }) =>
    $isDragging ? theme.colors.dark.bg.elevated : theme.colors.dark.bg.tertiary};
  border: 1px solid
    ${({ $isDragging }) =>
      $isDragging ? theme.colors.brand.primary : theme.colors.dark.border.default};
  border-radius: ${theme.radius.base};
  box-shadow: ${({ $isDragging }) => ($isDragging ? theme.shadows.lg : "none")};
  opacity: ${({ $isDragging }) => ($isDragging ? 0.9 : 1)};
  position: relative;
  z-index: ${({ $isDragging }) => ($isDragging ? 1 : "auto")};
  transition: border-color ${theme.transitions.fast} ease,
    background ${theme.transitions.fast} ease;

  &:hover {
    border-color: ${theme.colors.dark.border.strong};
  }
`;

const DragHandle = styled.button`
  background: transparent;
  border: none;
  color: ${theme.colors.dark.text.tertiary};
  padding: ${theme.space[1]};
  margin-left: -${theme.space[2]};
  border-radius: ${theme.radius.sm};
  cursor: grab;
  display: flex;
  align-items: center;
  font-size: ${theme.fontSizes.h5};
  touch-action: none;

  &:hover {
    color: ${theme.colors.dark.text.primary};
    background: ${theme.colors.dark.bg.elevated};
  }

  &:focus-visible {
    outline: 2px solid ${theme.colors.brand.primary};
    outline-offset: 1px;
  }

  &:active {
    cursor: grabbing;
  }
`;

const ReorderHint = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  margin-top: ${theme.space[2]};
  font-size: ${theme.fontSizes.bodyXs};
  color: ${theme.colors.dark.text.tertiary};
`;

const ItemIcon = styled.div<{ $color?: string }>`
  width: 40px;
  height: 40px;
  background: ${({ $color }) => $color || theme.colors.brand.primary}20;
  color: ${({ $color }) => $color || theme.colors.brand.primary};
  border-radius: ${theme.radius.base};
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: ${theme.fontSizes.h4};
  flex-shrink: 0;
`;

const ItemInfo = styled.div`
  flex: 1;
  min-width: 0;
`;

const ItemName = styled.div`
  font-weight: ${theme.fontWeights.medium};
  color: ${theme.colors.dark.text.primary};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const ItemMeta = styled.div`
  font-size: ${theme.fontSizes.bodySm};
  color: ${theme.colors.dark.text.tertiary};
`;

const ItemActions = styled.div`
  display: flex;
  gap: ${theme.space[1]};
`;

const IconButton = styled.button<{ $variant?: "danger" }>`
  background: transparent;
  border: 1px solid ${theme.colors.dark.border.default};
  color: ${({ $variant }) =>
    $variant === "danger" ? theme.colors.semantic.error : theme.colors.dark.text.secondary};
  width: 32px;
  height: 32px;
  border-radius: ${theme.radius.sm};
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all ${theme.transitions.fast} ease;

  &:hover {
    background: ${({ $variant }) =>
      $variant === "danger" ? `${theme.colors.semantic.error}20` : theme.colors.dark.bg.elevated};
    border-color: ${({ $variant }) =>
      $variant === "danger" ? theme.colors.semantic.error : theme.colors.brand.primary};
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

const EmptyState = styled.div`
  text-align: center;
  padding: ${theme.space[6]};
  color: ${theme.colors.dark.text.tertiary};

  i {
    font-size: 32px;
    margin-bottom: ${theme.space[2]};
    display: block;
  }
`;

const UploadModal = styled.div`
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.7);
  display: flex;
  align-items: center;
  justify-content: center;
  /* Portaled to body: must stack above a parent modal's container, which
     sits at modal + 10 (see EditSongModal's ModalContainer). */
  z-index: ${theme.zIndex.modal + 10};
  padding: ${theme.space[4]};
`;

const ModalContent = styled.div`
  background: ${theme.colors.dark.bg.secondary};
  border: 1px solid ${theme.colors.dark.border.default};
  border-radius: ${theme.radius.lg};
  width: 100%;
  max-width: 480px;
  max-height: 90vh;
  overflow-y: auto;
`;

const ModalHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: ${theme.space[4]};
  border-bottom: 1px solid ${theme.colors.dark.border.default};
`;

const ModalTitle = styled.h3`
  margin: 0;
  font-size: ${theme.fontSizes.h4};
  color: ${theme.colors.dark.text.primary};
`;

const CloseButton = styled.button`
  background: transparent;
  border: none;
  color: ${theme.colors.dark.text.secondary};
  font-size: ${theme.fontSizes.h3};
  cursor: pointer;
  padding: ${theme.space[1]};
  line-height: 1;

  &:hover {
    color: ${theme.colors.dark.text.primary};
  }
`;

const ModalBody = styled.div`
  padding: ${theme.space[4]};
`;

const FormGroup = styled.div`
  margin-bottom: ${theme.space[4]};
`;

const Label = styled.label`
  display: block;
  margin-bottom: ${theme.space[2]};
  font-weight: ${theme.fontWeights.medium};
  color: ${theme.colors.dark.text.primary};
`;

const Input = styled.input`
  width: 100%;
  padding: ${theme.space[3]};
  background: ${theme.colors.dark.bg.tertiary};
  border: 1px solid ${theme.colors.dark.border.default};
  border-radius: ${theme.radius.base};
  color: ${theme.colors.dark.text.primary};
  font-size: ${theme.fontSizes.body};

  &:focus {
    outline: none;
    border-color: ${theme.colors.brand.primary};
  }

  &::placeholder {
    color: ${theme.colors.dark.text.disabled};
  }
`;

const Select = styled.select`
  width: 100%;
  padding: ${theme.space[3]};
  background: ${theme.colors.dark.bg.tertiary};
  border: 1px solid ${theme.colors.dark.border.default};
  border-radius: ${theme.radius.base};
  color: ${theme.colors.dark.text.primary};
  font-size: ${theme.fontSizes.body};
  cursor: pointer;

  &:focus {
    outline: none;
    border-color: ${theme.colors.brand.primary};
  }
`;

const UploadZone = styled.label<{ $isDragging: boolean; $hasFile: boolean }>`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: ${theme.space[2]};
  padding: ${theme.space[6]};
  border: 2px dashed
    ${({ $isDragging, $hasFile }) =>
      $hasFile
        ? theme.colors.semantic.success
        : $isDragging
        ? theme.colors.brand.primary
        : theme.colors.dark.border.default};
  border-radius: ${theme.radius.base};
  background: ${({ $isDragging, $hasFile }) =>
    $hasFile
      ? `${theme.colors.semantic.success}10`
      : $isDragging
      ? `${theme.colors.brand.primary}10`
      : theme.colors.dark.bg.tertiary};
  cursor: pointer;
  transition: all ${theme.transitions.fast} ease;

  &:hover {
    border-color: ${theme.colors.brand.primary};
    background: ${theme.colors.brand.primary}10;
  }

  input {
    display: none;
  }
`;

const UploadIcon = styled.div<{ $hasFile: boolean }>`
  font-size: 32px;
  color: ${({ $hasFile }) =>
    $hasFile ? theme.colors.semantic.success : theme.colors.dark.text.tertiary};
`;

const UploadText = styled.div`
  color: ${theme.colors.dark.text.secondary};
  text-align: center;
`;

const FileName = styled.div`
  font-weight: ${theme.fontWeights.medium};
  color: ${theme.colors.semantic.success};
`;

const UploadHint = styled.div`
  font-size: ${theme.fontSizes.bodyXs};
  color: ${theme.colors.dark.text.tertiary};
`;

const ModalFooter = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: ${theme.space[2]};
  padding: ${theme.space[4]};
  border-top: 1px solid ${theme.colors.dark.border.default};
`;

const Button = styled.button<{ $variant?: "primary" | "secondary" }>`
  padding: ${theme.space[2]} ${theme.space[4]};
  border-radius: ${theme.radius.base};
  font-size: ${theme.fontSizes.body};
  font-weight: ${theme.fontWeights.medium};
  cursor: pointer;
  transition: all ${theme.transitions.fast} ease;
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};

  ${({ $variant }) =>
    $variant === "primary"
      ? `
    background: ${theme.colors.brand.primary};
    border: none;
    color: white;
    &:hover:not(:disabled) {
      background: ${theme.colors.brand.primaryHover};
    }
  `
      : `
    background: transparent;
    border: 1px solid ${theme.colors.dark.border.default};
    color: ${theme.colors.dark.text.primary};
    &:hover:not(:disabled) {
      background: ${theme.colors.dark.bg.elevated};
    }
  `}

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

const Spinner = styled.div`
  width: 16px;
  height: 16px;
  border: 2px solid currentColor;
  border-top-color: transparent;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
`;

const ErrorMessage = styled.div`
  color: ${theme.colors.semantic.error};
  font-size: ${theme.fontSizes.bodySm};
  margin-top: ${theme.space[2]};
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
`;

const NoticeMessage = styled.div`
  color: ${theme.colors.dark.text.secondary};
  font-size: ${theme.fontSizes.bodySm};
  margin-top: ${theme.space[2]};
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};

  i {
    color: ${theme.colors.semantic.warning};
  }
`;

const ReplaceHint = styled.div`
  display: flex;
  align-items: flex-start;
  gap: ${theme.space[2]};
  font-size: ${theme.fontSizes.bodySm};
  color: ${theme.colors.dark.text.secondary};

  i {
    margin-top: 2px;
  }
`;

interface SortableSheetMusicRowProps {
  item: SheetMusic;
  canReorder: boolean;
  deleting: boolean;
  color: string;
  onSyncTimings: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

function SortableSheetMusicRow({
  item,
  canReorder,
  deleting,
  color,
  onSyncTimings,
  onEdit,
  onDelete,
}: SortableSheetMusicRowProps) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.id, disabled: !canReorder });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <SheetMusicItem ref={setNodeRef} style={style} $isDragging={isDragging}>
      {canReorder && (
        <DragHandle
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          title={t("sheetMusic.dragToReorder")}
          aria-label={t("sheetMusic.dragToReorder")}
        >
          <i className="bi bi-grip-vertical" />
        </DragHandle>
      )}
      <ItemIcon $color={color}>
        <i className={getInstrumentIcon(item.instrument)} />
      </ItemIcon>
      <ItemInfo>
        <ItemName>{item.name}</ItemName>
        <ItemMeta>
          {item.instrument &&
            INSTRUMENT_OPTIONS.find((o) => o.value === item.instrument)?.label}
          {item.page_timings.length > 0 && (
            <> • {item.page_timings.length} {t("sheetMusic.pageTimings").toLowerCase()}</>
          )}
        </ItemMeta>
      </ItemInfo>
      <ItemActions>
        <IconButton
          type="button"
          onClick={onSyncTimings}
          title={t("sheetMusic.syncTimings", "Sync page timings")}
        >
          <i className="bi bi-clock-history" />
        </IconButton>
        <IconButton
          type="button"
          onClick={onEdit}
          title={t("sheetMusic.edit")}
          aria-label={t("sheetMusic.edit")}
        >
          <i className="bi bi-pencil" />
        </IconButton>
        <IconButton
          type="button"
          onClick={onDelete}
          $variant="danger"
          disabled={deleting}
          title={t("sheetMusic.remove")}
        >
          {deleting ? <Spinner /> : <i className="bi bi-trash" />}
        </IconButton>
      </ItemActions>
    </SheetMusicItem>
  );
}

export default function SheetMusicUpload({
  songId,
  bandId,
  songTitle,
  backingTrackUrl,
  onUpdate,
}: SheetMusicUploadProps) {
  const { t } = useTranslation();
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [sheetMusicList, setSheetMusicList] = useState<SheetMusic[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Modal form state
  const [name, setName] = useState("");
  const [instrument, setInstrument] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  // Add mode: the picked PDFs, uploaded one at a time
  const [queue, setQueue] = useState<UploadQueueItem[]>([]);
  const queueKey = useRef(0);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  // The row being edited; null = adding a new PDF
  const [editing, setEditing] = useState<SheetMusic | null>(null);
  // Edit mode: pages whose timings the picked replacement file can't keep
  const [droppedPages, setDroppedPages] = useState<number[]>([]);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [countingPages, setCountingPages] = useState(false);
  const pickToken = useRef(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [reordering, setReordering] = useState(false);

  // Drag-and-drop reorder (band-wide default order, saved to `position`)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = sheetMusicList.findIndex((sm) => sm.id === active.id);
    const newIndex = sheetMusicList.findIndex((sm) => sm.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;

    const previous = sheetMusicList;
    const reordered = arrayMove(previous, oldIndex, newIndex).map((sm, position) => ({
      ...sm,
      position,
    }));

    // Optimistic update, roll back on failure
    setSheetMusicList(reordered);
    setReordering(true);
    setError(null);
    try {
      await reorderSheetMusic(songId, reordered.map((sm) => sm.id));
      onUpdate?.();
    } catch (err) {
      console.error("Reorder failed:", err);
      setSheetMusicList(previous);
      setError(t("sheetMusic.reorderError"));
    } finally {
      setReordering(false);
    }
  };

  // Timing sync modal state
  const [showTimingModal, setShowTimingModal] = useState(false);
  const [timingSheetMusic, setTimingSheetMusic] = useState<SheetMusic | null>(null);
  const [timingPdfUrl, setTimingPdfUrl] = useState<string | null>(null);

  // Load sheet music list
  const loadSheetMusic = useCallback(async () => {
    try {
      setLoading(true);
      const list = await getSheetMusicForSong(songId);
      setSheetMusicList(list);
    } catch (err) {
      console.error("Failed to load sheet music:", err);
    } finally {
      setLoading(false);
    }
  }, [songId]);

  useEffect(() => {
    loadSheetMusic();
  }, [songId, loadSheetMusic]);

  const resetModal = () => {
    setName("");
    setInstrument("");
    setSelectedFile(null);
    setQueue([]);
    setEditing(null);
    setDroppedPages([]);
    setPageCount(null);
    setCountingPages(false);
    pickToken.current += 1;
    setError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const openModal = () => {
    resetModal();
    setNotice(null);
    setShowModal(true);
  };

  const openEditModal = (item: SheetMusic) => {
    resetModal();
    setNotice(null);
    setEditing(item);
    setName(item.name);
    setInstrument(item.instrument ?? "");
    setShowModal(true);
  };

  const closeModal = () => {
    if (uploading) return;
    setShowModal(false);
    resetModal();
  };

  /** Add mode: queue every picked PDF with a suggested name and instrument. */
  const handleFilesPicked = (files: File[]) => {
    const rejected: string[] = [];
    const added: UploadQueueItem[] = [];
    for (const file of files) {
      if (file.type !== "application/pdf" || file.size > 50 * 1024 * 1024) {
        rejected.push(file.name);
        continue;
      }
      queueKey.current += 1;
      added.push({
        key: `q${queueKey.current}`,
        file,
        name: suggestSheetMusicName(file.name, songTitle),
        instrument: guessInstrument(file.name),
        status: "pending",
      });
    }
    setQueue((previous) => [...previous, ...added]);
    setError(rejected.length > 0 ? t("sheetMusic.filesSkipped", { names: rejected.join(", ") }) : null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  /** Edit mode: the replacement file. */
  const handleFileSelect = (file: File) => {
    if (file.type !== "application/pdf") {
      setError(t("sheetMusic.pdfOnly"));
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setError(t("sheetMusic.maxSize"));
      return;
    }
    setError(null);
    setSelectedFile(file);

    if (editing) {
      // Replacing: find out which page timings the new PDF can keep
      setDroppedPages([]);
      setPageCount(null);
      if (editing.page_timings.length > 0) {
        const token = ++pickToken.current;
        setCountingPages(true);
        void countPdfPages(file).then((count) => {
          if (token !== pickToken.current) return;
          setPageCount(count);
          setDroppedPages(trimPageTimings(editing.page_timings, count).droppedPages);
          setCountingPages(false);
        });
      }
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (editing) {
      if (files[0]) handleFileSelect(files[0]);
    } else if (files.length > 0) {
      handleFilesPicked(files);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (uploading) return;
    const files = Array.from(e.dataTransfer.files ?? []);
    if (editing) {
      if (files[0]) handleFileSelect(files[0]);
    } else if (files.length > 0) {
      handleFilesPicked(files);
    }
  };

  const toUpload = queue.filter((item) => item.status === "pending" || item.status === "failed");
  const onlyRetries = toUpload.length > 0 && toUpload.every((item) => item.status === "failed");

  const detailsChanged =
    editing !== null && (name.trim() !== editing.name || instrument !== (editing.instrument ?? ""));
  const canSubmit = editing
    ? !!name.trim() && (detailsChanged || !!selectedFile) && !countingPages
    : toUpload.length > 0 && toUpload.every((item) => !!item.name.trim());

  /**
   * Add mode: uploads the pending and failed rows one at a time, so a weak
   * connection fails one file, not the batch. Uploaded rows are never rolled
   * back; failed ones stay for Retry (spec §2.10).
   */
  const uploadQueue = async () => {
    const setStatus = (key: string, status: UploadQueueItem["status"]) =>
      setQueue((previous) => previous.map((item) => (item.key === key ? { ...item, status } : item)));

    let uploaded = 0;
    let failed = 0;
    let denied = false;
    setProgress({ done: 0, total: toUpload.length });
    for (const item of toUpload) {
      setStatus(item.key, "uploading");
      try {
        await addSheetMusic(item.file, {
          bandId,
          songId,
          name: item.name.trim(),
          instrument: item.instrument || undefined,
        });
        setStatus(item.key, "done");
        uploaded += 1;
        setProgress((previous) => ({ ...previous, done: previous.done + 1 }));
      } catch (err) {
        console.error("Upload failed:", item.file.name, err);
        setStatus(item.key, "failed");
        failed += 1;
        if (isPermissionDenied(err)) {
          denied = true;
          break;
        }
      }
    }

    if (uploaded > 0) {
      await loadSheetMusic();
      onUpdate?.();
    }
    return { failed, denied };
  };

  const handleSubmit = async () => {
    if (!canSubmit || uploading) return;

    setUploading(true);
    setError(null);

    if (!editing) {
      const { failed, denied } = await uploadQueue();
      setUploading(false);
      if (denied) setError(t("common.noPermission"));
      else if (failed > 0) setError(t("sheetMusic.someFailed", { count: failed }));
      else {
        setShowModal(false);
        resetModal();
      }
      return;
    }

    try {
      if (editing) {
        if (detailsChanged) {
          await updateSheetMusicDetails(editing.id, { name: name.trim(), instrument });
        }
        let dropped: number[] = [];
        if (selectedFile) {
          const result = await replaceSheetMusicFile(editing, selectedFile, bandId, pageCount);
          dropped = result.droppedTimingPages;
        }
        setNotice(
          dropped.length > 0
            ? t("sheetMusic.timingsDropped", { pages: dropped.join(", "), count: pageCount ?? 0 })
            : null
        );
      } else if (selectedFile) {
        await addSheetMusic(selectedFile, {
          bandId,
          songId,
          name: name.trim(),
          instrument: instrument || undefined,
        });
      }

      await loadSheetMusic();
      closeModal();
      onUpdate?.();
    } catch (err) {
      console.error(editing ? "Save failed:" : "Upload failed:", err);
      if (isPermissionDenied(err)) setError(t("common.noPermission"));
      else if (editing) setError(selectedFile ? t("sheetMusic.replaceError") : t("sheetMusic.saveDetailsError"));
      else setError(t("sheetMusic.uploadError"));
    } finally {
      setUploading(false);
    }
  };

  const runConfirm = async () => {
    if (!confirm) return;
    setConfirmBusy(true);
    try {
      await confirm.action();
    } finally {
      setConfirmBusy(false);
      setConfirm(null);
    }
  };

  const handleDelete = async (sheetMusic: SheetMusic) => {
    setConfirm({
      title: t("sheetMusic.remove"),
      message: t("sheetMusic.confirmRemove"),
      confirmLabel: t("sheetMusic.remove"),
      tone: "danger",
      action: async () => {
        setDeleting(sheetMusic.id);

        try {
          // Delete the file from storage
          await deleteSheetMusicFile(sheetMusic.file_url);
          // Delete the database entry
          await deleteSheetMusic(sheetMusic.id);
          // Reload the list
          await loadSheetMusic();
          onUpdate?.();
        } catch (err) {
          console.error("Delete failed:", err);
          setError(t("sheetMusic.removeError"));
        } finally {
          setDeleting(null);
        }
      },
    });
  };

  const getInstrumentColor = (inst?: string): string => {
    const colors: Record<string, string> = {
      guitar: "#F59E0B",
      bass: "#8B5CF6",
      drums: "#EF4444",
      piano: "#10B981",
      vocals: "#06B6D4",
      brass: "#F97316",
      strings: "#EC4899",
      full: "#6366F1",
    };
    return colors[inst || ""] || theme.colors.brand.primary;
  };

  const openTimingModal = async (sheetMusic: SheetMusic) => {
    try {
      // Get signed URL for the PDF
      const url = await getSheetMusicUrl(sheetMusic.file_url);
      setTimingPdfUrl(url);
      setTimingSheetMusic(sheetMusic);
      setShowTimingModal(true);
    } catch (err) {
      console.error("Failed to load PDF URL:", err);
      setError(t("sheetMusic.loadError"));
    }
  };

  const closeTimingModal = () => {
    setShowTimingModal(false);
    setTimingSheetMusic(null);
    setTimingPdfUrl(null);
  };

  const handleSaveTimings = async (timings: PageTiming[]) => {
    if (!timingSheetMusic) return;

    try {
      await updateSheetMusicPageTimings(timingSheetMusic.id, timings);
      await loadSheetMusic();
      onUpdate?.();
    } catch (err) {
      console.error("Failed to save timings:", err);
      setError(t("sheetMusic.saveError", "Failed to save timings"));
    }
  };

  return (
    <Container>
      <Header>
        <Title>
          <i className="bi bi-file-earmark-music" />
          {t("sheetMusic.title")}
        </Title>
        <AddButton type="button" onClick={openModal}>
          <i className="bi bi-plus-lg" />
          {t("sheetMusic.upload")}
        </AddButton>
      </Header>

      {loading ? (
        <EmptyState>
          <Spinner />
        </EmptyState>
      ) : sheetMusicList.length === 0 ? (
        <EmptyState>
          <i className="bi bi-file-earmark-music" />
          <div>{t("sheetMusic.uploadHint")}</div>
        </EmptyState>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext
            items={sheetMusicList.map((sm) => sm.id)}
            strategy={verticalListSortingStrategy}
          >
            <SheetMusicList>
              {sheetMusicList.map((item) => (
                <SortableSheetMusicRow
                  key={item.id}
                  item={item}
                  canReorder={sheetMusicList.length > 1 && !reordering}
                  deleting={deleting === item.id}
                  color={getInstrumentColor(item.instrument)}
                  onSyncTimings={() => openTimingModal(item)}
                  onEdit={() => openEditModal(item)}
                  onDelete={() => handleDelete(item)}
                />
              ))}
            </SheetMusicList>
          </SortableContext>
        </DndContext>
      )}

      {!loading && sheetMusicList.length > 1 && (
        <ReorderHint>
          <i className="bi bi-info-circle" />
          {t("sheetMusic.reorderHint")}
        </ReorderHint>
      )}

      {notice && (
        <NoticeMessage role="status">
          <i className="bi bi-info-circle" />
          {notice}
        </NoticeMessage>
      )}

      {error && !showModal && (
        <ErrorMessage>
          <i className="bi bi-exclamation-triangle" />
          {error}
        </ErrorMessage>
      )}

      {/* Upload Modal — portaled to body so it escapes any parent modal's
          transformed container and, crucially, any enclosing <form> (Enter
          must submit this upload form, not the song edit form). */}
      {showModal &&
        createPortal(
        <UploadModal onClick={closeModal}>
          <ModalContent onClick={(e) => e.stopPropagation()}>
            <ModalHeader>
              <ModalTitle>{editing ? t("sheetMusic.editTitle") : t("sheetMusic.upload")}</ModalTitle>
              <CloseButton type="button" onClick={closeModal}>
                <i className="bi bi-x" />
              </CloseButton>
            </ModalHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleSubmit();
              }}
            >
            <ModalBody>
              {editing && (
              <>
              <FormGroup>
                <Label>{t("sheetMusic.name", "Name")} *</Label>
                <Input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("sheetMusic.namePlaceholder", "e.g., Guitar, Lead Sheet")}
                  autoFocus
                />
              </FormGroup>

              <FormGroup>
                <Label>{t("sheetMusic.instrument", "Instrument")}</Label>
                <Select
                  value={instrument}
                  onChange={(e) => setInstrument(e.target.value)}
                >
                  <option value="">{t("sheetMusic.selectInstrument", "Select instrument (optional)")}</option>
                  {INSTRUMENT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </FormGroup>
              </>
              )}

              <FormGroup>
                <Label>
                  {editing ? t("sheetMusic.replaceFile") : <>{t("sheetMusic.files")} *</>}
                </Label>
                <UploadZone
                  $isDragging={isDragging}
                  $hasFile={!!selectedFile}
                  onDrop={handleDrop}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/pdf"
                    multiple={!editing}
                    disabled={uploading}
                    onChange={handleInputChange}
                  />
                  <UploadIcon $hasFile={!!selectedFile}>
                    <i className={selectedFile ? "bi bi-check-circle-fill" : "bi bi-cloud-arrow-up"} />
                  </UploadIcon>
                  {selectedFile ? (
                    <FileName>{selectedFile.name}</FileName>
                  ) : (
                    <UploadText>
                      {editing
                        ? t("sheetMusic.replaceDropOrClick")
                        : queue.length > 0
                          ? t("sheetMusic.dropMore")
                          : t("sheetMusic.dropOrClickMany")}
                    </UploadText>
                  )}
                  <UploadHint>
                    {t("sheetMusic.pdfOnly")} • {t("sheetMusic.maxSize")}
                  </UploadHint>
                </UploadZone>
              </FormGroup>

              {!editing && queue.length > 0 && (
                <UploadQueueRows
                  items={queue}
                  busy={uploading}
                  onChange={(key, patch) =>
                    setQueue((previous) => previous.map((item) => (item.key === key ? { ...item, ...patch } : item)))
                  }
                  onRemove={(key) => setQueue((previous) => previous.filter((item) => item.key !== key))}
                />
              )}

              {editing && selectedFile && (
                <ReplaceHint>
                  <i className="bi bi-info-circle" />
                  {countingPages
                    ? t("sheetMusic.checkingPages")
                    : droppedPages.length > 0
                      ? t("sheetMusic.timingsWillDrop", { pages: droppedPages.join(", "), count: pageCount ?? 0 })
                      : t("sheetMusic.replaceKeeps")}
                </ReplaceHint>
              )}

              {error && (
                <ErrorMessage>
                  <i className="bi bi-exclamation-triangle" />
                  {error}
                </ErrorMessage>
              )}
            </ModalBody>
            <ModalFooter>
              <Button type="button" onClick={closeModal} disabled={uploading}>
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                $variant="primary"
                disabled={!canSubmit || uploading}
              >
                {uploading ? (
                  <>
                    <Spinner />
                    {editing
                      ? t("sheetMusic.uploading", "Uploading...")
                      : t("sheetMusic.uploadingProgress", progress)}
                  </>
                ) : editing ? (
                  <>
                    <i className="bi bi-check-lg" />
                    {t("common.save")}
                  </>
                ) : (
                  <>
                    <i className={onlyRetries ? "bi bi-arrow-clockwise" : "bi bi-cloud-arrow-up"} />
                    {onlyRetries
                      ? t("sheetMusic.retryCount", { count: toUpload.length })
                      : t("sheetMusic.uploadCount", { count: Math.max(toUpload.length, 1) })}
                  </>
                )}
              </Button>
            </ModalFooter>
            </form>
          </ModalContent>
        </UploadModal>,
        document.body
      )}

      {/* Page Timing Sync Modal — portaled for the same reason as above */}
      {timingSheetMusic && timingPdfUrl &&
        createPortal(
          <PageTimingSyncModal
            isOpen={showTimingModal}
            onClose={closeTimingModal}
            pdfUrl={timingPdfUrl}
            audioUrl={backingTrackUrl}
            initialTimings={timingSheetMusic.page_timings}
            onSave={handleSaveTimings}
            sheetMusicName={timingSheetMusic.name}
          />,
          document.body
        )}

      <ConfirmModal
        isOpen={confirm !== null}
        title={confirm?.title ?? ""}
        message={confirm?.message ?? ""}
        confirmLabel={confirm?.confirmLabel}
        tone={confirm?.tone ?? "danger"}
        busy={confirmBusy}
        onConfirm={runConfirm}
        onClose={() => setConfirm(null)}
      />
    </Container>
  );
}

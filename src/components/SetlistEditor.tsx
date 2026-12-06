import type { FC, KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLatest } from "../hooks/useLatest";
import { useParams, useNavigate } from "react-router-dom";
import { Container, Spinner, Modal, ModalHeader, ModalBody, ModalFooter, FormGroup, Label, Input } from "reactstrap";
import styled from "styled-components";
import {
  DndContext,
  DragOverlay,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { theme } from "../theme";
import { noIosZoom } from "./ui/fields";
import { PrimaryButton, SecondaryButton } from "./ui/buttons";
import {
  getSetlist,
  getBandSetlists,
  updateSetlist,
  isSongItem,
  isBreakItem,
  isSectionItem,
  isNoteItem,
  getSetlistItemKey,
  generateSetlistItemId,
  isMedleyMember,
  isAttachedNote,
  withoutMissingSongs,
} from "../services/setlistsService";
import type { Setlist, SetlistItem, SetlistSongItem, SetlistBreakItem, SetlistSectionItem, SetlistNoteItem } from "../services/setlistsService";
import { getBandSongs, updateSong } from "../services/songsService";
import type { Song, UpdateSongInput } from "../services/songsService";
import { getBandShows, type Show } from "../services/showsService";
import { optimizeSetlistOrder, type SetlistOptimization } from "../services/aiSetlistService";
import { groqService, GroqApiError } from "../services/groqService";
import { EditSongModal } from "./EditSongModal";
import { ConfirmModal } from "./ConfirmModal";
import { deepEqual } from "../utils/deepEqual";
import { useTranslation } from "react-i18next";
import { useBandContext } from "../context/useBandContext";
import { useToast } from "../context/useToast";
import { isPermissionDenied } from "../services/permissionError";
import { canEditContent } from "../services/bandMembersService";
import { useInputCapabilities } from "../hooks/useInputCapabilities";
import { useSortableSensors } from "../hooks/useSortableSensors";
import type { MoveTarget } from "../utils/setlistMove";
import { SetlistRowMenu, type RowMenuAction } from "./setlist-builder/SetlistRowMenu";
import { MedleyFrame } from "./setlist/MedleyFrame";
import { AttachedBlock, AttachedNoteRow } from "./setlist/AttachedNotes";
import { LiveMarkBadge } from "./setlist/LiveMarkBadge";
import { keepAsPlanned } from "../utils/playNext";
import {
  addAttachedNote,
  appendMedley,
  attachNote,
  attachedNoteCount,
  blockSortableId,
  canAttachNote,
  canJoinWithNext,
  detachNote,
  groupSetlistBlocks,
  indexOfSortableId,
  regroupAttachedNotes,
  removeItemWithNotes,
  type IndexedNote,
  joinWithNext,
  leaveMedley,
  medleyDuration,
  medleyMemberTitles,
  medleyPosition,
  medleySortableId,
  moveGroup,
  moveGroupTo,
  moveMedley,
  moveWithinMedley,
  regroupMedleys,
  removeMedley,
  renameMedley,
  ungroupMedley,
  type SetlistMedleyGroup,
} from "../utils/setlistGroups";
import { computeSongSignals } from "../utils/songSignals";
import { insertSongs } from "../utils/setlistInsert";
import { SongPicker, type PickerView } from "./setlist-builder/SongPicker";
import { useSetlistCandidates } from "../hooks/useSetlistCandidates";
import { PickerSheet } from "./setlist-builder/PickerSheet";
import { SETLIST_DROP_ID, editorCollisionDetection, songIdFromPickerDrag } from "./setlist-builder/pickerDnd";
import { SetlistDropZone } from "./setlist-builder/SetlistDropZone";
import { PlanBar } from "./setlist-builder/PlanBar";
import { planProgress, sectionSubtotals, normalizeTargetMinutes } from "../utils/setlistPlan";
import { formatClock } from "../utils/setlistText";

// Sortable song card component
interface SortableSetlistSongCardProps {
  setlistSong: SetlistSongItem;
  index: number;
  song: Song;
  formatDuration: (seconds: number) => string;
  onUpdateNotes: (position: number, notes: string) => void;
  onRemove: (position: number) => void;
  onEditSong?: (song: Song) => void;
  /** The row menu's limits: the row's group index and the group count. */
  menuIndex: number;
  count: number;
  onMove: (index: number, target: MoveTarget) => void;
  /** A medley member: no drag handle, no group moves; `menuActions` carries its moves. */
  inMedley?: boolean;
  menuActions?: RowMenuAction[];
  /** "Remove with N notes" when the song has attached notes. */
  removeLabel?: string;
  /** Attached notes (docs/specs/setlist-attached-notes.md §3.1), drawn in the song's block. */
  before?: ReactNode;
  after?: ReactNode;
}

/**
 * `Delete` on a focused setlist row removes it (wide + pointer shortcut,
 * spec §2); never while typing in its notes.
 */
function removeOnDelete(onRemove: () => void) {
  return (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== "Delete" || event.defaultPrevented) return;
    const target = event.target as HTMLElement;
    if (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
    event.preventDefault();
    onRemove();
  };
}

const SortableSetlistSongCard: FC<SortableSetlistSongCardProps> = ({
  setlistSong,
  index,
  song,
  formatDuration,
  onUpdateNotes,
  onRemove,
  onEditSong,
  menuIndex,
  count,
  onMove,
  inMedley = false,
  menuActions,
  removeLabel,
  before,
  after,
}) => {
  const { t } = useTranslation();
  // Members move with their medley block (one drag level, spec decision 11).
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: setlistSong.song_id, disabled: inMedley });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  // With attached notes the sortable node is the block, so they move with the song.
  const inBlock = Boolean(before || after);
  const card = (
    <SetlistSongCard
      ref={inBlock ? undefined : setNodeRef}
      style={inBlock ? undefined : style}
      $isDragging={isDragging}
      onKeyDown={removeOnDelete(() => onRemove(index))}
    >
      {inMedley ? (
        <MemberHandleSpacer aria-hidden="true" />
      ) : (
        <DragHandle {...attributes} {...listeners}>
          <i className="bi bi-grip-vertical"></i>
        </DragHandle>
      )}
      <SongPosition>{index + 1}</SongPosition>
      <SongHeading>
        <SongTitle>
          {song.title}
          <LiveMarkBadge mark={setlistSong.live} />
        </SongTitle>
        {song.artist && <SongArtist>{song.artist}</SongArtist>}
      </SongHeading>
      {(song.key || song.tempo || song.duration) && (
        <SongMetadata>
          {song.key && <MetaBadge>{song.key}</MetaBadge>}
          {song.tempo && <MetaBadge>{song.tempo} BPM</MetaBadge>}
          {song.duration && <MetaBadge>{formatDuration(song.duration)}</MetaBadge>}
        </SongMetadata>
      )}
      <NotesInput
        placeholder={t('setlists.editor.addNotesPlaceholder')}
        aria-label={t('setlists.editor.addNotesPlaceholder')}
        value={setlistSong.notes || ""}
        onChange={(e) => onUpdateNotes(index, e.target.value)}
      />
      <SongActions>
        {onEditSong && (
          <ActionButton
            onClick={() => onEditSong(song)}
            title={t('songs.editSongTooltip')}
            aria-label={t('songs.editSongTooltip')}
          >
            <i className="bi bi-pencil"></i>
          </ActionButton>
        )}
        <ActionButton
          onClick={() => onRemove(index)}
          title={t('setlists.editor.removeFromSetlist')}
          aria-label={t('setlists.editor.removeFromSetlist')}
          $variant="delete"
          $wideOnly
        >
          <i className="bi bi-trash"></i>
        </ActionButton>
        <SetlistRowMenu
          index={menuIndex}
          count={count}
          itemLabel={song.title}
          onMove={(target) => onMove(index, target)}
          onRemove={() => onRemove(index)}
          removeLabel={removeLabel}
          showMoves={!inMedley}
          actions={menuActions}
        />
      </SongActions>
    </SetlistSongCard>
  );
  if (!inBlock) return card;
  return (
    <AttachedBlock ref={setNodeRef} style={style} $isDragging={isDragging}>
      {before}
      {card}
      {after}
    </AttachedBlock>
  );
};

// Sortable special item card component
interface SortableSpecialItemCardProps {
  item: SetlistBreakItem | SetlistSectionItem | SetlistNoteItem;
  itemId: string;
  onEdit: () => void;
  onRemove: () => void;
  index: number;
  /** The row menu's limits: the row's group index and the group count. */
  menuIndex: number;
  count: number;
  onMove: (index: number, target: MoveTarget) => void;
  /** Sections only: songs + breaks up to the next section (spec §4.1). */
  subtotalSeconds?: number;
  /** Free notes: Attach to next / previous song. */
  menuActions?: RowMenuAction[];
}

const SortableSpecialItemCard: FC<SortableSpecialItemCardProps> = ({
  item,
  itemId,
  onEdit,
  onRemove,
  index,
  menuIndex,
  count,
  onMove,
  subtotalSeconds,
  menuActions,
}) => {
  const { t } = useTranslation();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: itemId });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const getIcon = () => {
    if (isBreakItem(item)) return "bi-pause-circle";
    if (isSectionItem(item)) return "bi-bookmark";
    return "bi-sticky";
  };

  const getTypeLabel = () => {
    if (isBreakItem(item)) return t("setlists.items.break");
    if (isSectionItem(item)) return t("setlists.items.section");
    return t("setlists.items.note");
  };

  return (
    <SpecialItemCard
      ref={setNodeRef}
      style={style}
      $isDragging={isDragging}
      $type={item.type}
      onKeyDown={removeOnDelete(onRemove)}
    >
      <DragHandle {...attributes} {...listeners}>
        <i className="bi bi-grip-vertical"></i>
      </DragHandle>
      <SpecialItemIcon $type={item.type}>
        <i className={getIcon()}></i>
      </SpecialItemIcon>
      <SpecialItemContent>
        <SpecialItemType>{getTypeLabel()}</SpecialItemType>
        <SpecialItemLabel>{item.label}</SpecialItemLabel>
        {isSectionItem(item) && subtotalSeconds !== undefined && subtotalSeconds > 0 && (
          <SpecialItemDuration data-testid="section-subtotal">
            <i className="bi bi-clock"></i> {formatClock(subtotalSeconds)}
          </SpecialItemDuration>
        )}
        {isBreakItem(item) && item.duration && (
          <SpecialItemDuration>
            <i className="bi bi-clock"></i> {item.duration} min
          </SpecialItemDuration>
        )}
      </SpecialItemContent>
      <SongActions>
        <ActionButton onClick={onEdit} title={t("common.edit")}>
          <i className="bi bi-pencil"></i>
        </ActionButton>
        <ActionButton onClick={onRemove} title={t("common.remove")} aria-label={t("common.remove")} $variant="delete" $wideOnly>
          <i className="bi bi-trash"></i>
        </ActionButton>
        <SetlistRowMenu
          index={menuIndex}
          count={count}
          itemLabel={item.label}
          onMove={(target) => onMove(index, target)}
          onRemove={onRemove}
          actions={menuActions}
        />
      </SongActions>
    </SpecialItemCard>
  );
};

// Sortable medley block (docs/specs/setlist-medleys.md §3.1)
interface SortableMedleyCardProps {
  group: SetlistMedleyGroup;
  /** Member titles joined by " → ", shown when the medley has no label. */
  titles: string;
  durationSeconds: number;
  menuIndex: number;
  count: number;
  /** The name input is open (just created, or Rename). */
  renaming: boolean;
  onStartRename: () => void;
  onRename: (label: string | undefined) => void;
  onCancelRename: () => void;
  onMove: (target: MoveTarget) => void;
  onUngroup: () => void;
  onRemove: () => void;
  /** Add note before / after the medley. */
  extraActions?: RowMenuAction[];
  /** Notes attached to the medley's edges, drawn inside the bracket. */
  before?: ReactNode;
  after?: ReactNode;
  children: ReactNode;
}

const SortableMedleyCard: FC<SortableMedleyCardProps> = ({
  group,
  titles,
  durationSeconds,
  menuIndex,
  count,
  renaming,
  onStartRename,
  onRename,
  onCancelRename,
  onMove,
  onUngroup,
  onRemove,
  extraActions = [],
  before,
  after,
  children,
}) => {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: medleySortableId(group.id),
  });
  // Escape closes the input without saving; the blur that follows must not save either.
  const cancelled = useRef(false);
  const name = group.label ?? titles;

  const nameEditor = renaming ? (
    <MedleyNameInput
      autoFocus
      defaultValue={group.label ?? ""}
      placeholder={t("setlists.medley.namePlaceholder")}
      aria-label={t("setlists.medley.nameLabel")}
      maxLength={80}
      onFocus={() => {
        cancelled.current = false;
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancelled.current = true;
          onCancelRename();
        }
      }}
      onBlur={(event) => {
        if (cancelled.current) return;
        onRename(event.currentTarget.value);
      }}
    />
  ) : undefined;

  return (
    <MedleyFrame
      frameRef={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      isDragging={isDragging}
      name={name}
      named={group.label !== undefined}
      memberCount={group.members.length}
      durationSeconds={durationSeconds}
      nameEditor={nameEditor}
      handle={
        <DragHandle {...attributes} {...listeners} aria-label={t("setlists.medley.dragLabel", { name })}>
          <i className="bi bi-grip-vertical"></i>
        </DragHandle>
      }
      actions={
        <>
          {!renaming && (
            <ActionButton type="button" onClick={onStartRename} title={t("setlists.medley.rename")} aria-label={t("setlists.medley.rename")}>
              <i className="bi bi-pencil"></i>
            </ActionButton>
          )}
          <SetlistRowMenu
            index={menuIndex}
            count={count}
            itemLabel={name}
            menuLabel={t("setlists.medley.menuLabel", { name })}
            onMove={onMove}
            actions={[
              { key: "rename", icon: "bi-pencil", label: t("setlists.medley.rename"), onSelect: onStartRename },
              { key: "ungroup", icon: "bi-collection", label: t("setlists.medley.ungroup"), onSelect: onUngroup },
              ...extraActions,
            ]}
            onRemove={onRemove}
            removeLabel={t("setlists.medley.removeMedley")}
          />
        </>
      }
    >
      {before}
      {children}
      {after}
    </MedleyFrame>
  );
};

const SetlistEditor: FC = () => {
  const { setlistId } = useParams<{ setlistId: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { selectedBand, user } = useBandContext();
  const toast = useToast();
  // Read inside the load: a language switch must not reload (and drop unsaved edits).
  const tRef = useLatest(t);
  // Per-device shortlist (spec §5). A candidate leaves the list once the
  // setlist is saved (or loaded) with it; until then removing it from the
  // setlist brings its star back.
  const candidates = useSetlistCandidates(user?.id, setlistId);
  const [pickerView, setPickerView] = useState<PickerView>("all");

  const [setlist, setSetlist] = useState<Setlist | null>(null);
  const [availableSongs, setAvailableSongs] = useState<Song[]>([]);
  const [setlistItems, setSetlistItems] = useState<SetlistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // Shared target length (spec §4.1, `setlists.target_minutes`); null = none.
  const [targetMinutes, setTargetMinutes] = useState<number | null>(null);
  const [isDiscardConfirmOpen, setIsDiscardConfirmOpen] = useState(false);
  // History signals for the picker; null when either read failed (spec §3.6).
  const [bandSetlists, setBandSetlists] = useState<Setlist[] | null>(null);
  const [bandShows, setBandShows] = useState<Show[] | null>(null);
  // The page decides wide vs narrow by its own width (a side navigation takes
  // part of the viewport); CSS follows the same flag through `data-layout`.
  const [pageElement, setPageElement] = useState<HTMLDivElement | null>(null);
  const capabilities = useInputCapabilities(pageElement, EDITOR_WIDE_MIN_WIDTH);
  const [isPickerSheetOpen, setIsPickerSheetOpen] = useState(false);
  // A picker row being dragged into the setlist, and the row it would land before.
  const [pickerDragSong, setPickerDragSong] = useState<Song | null>(null);
  const [dropBeforeKey, setDropBeforeKey] = useState<string | null>(null);
  /** Medley whose name input is open (just created, or Rename). */
  const [renamingMedleyId, setRenamingMedleyId] = useState<string | null>(null);
  const [medleyToRemove, setMedleyToRemove] = useState<string | null>(null);
  /** "Add note before / after": the song row the new note attaches to (spec setlist-attached-notes §3.1). */
  const [noteAttachTarget, setNoteAttachTarget] = useState<{ index: number; side: "before" | "after" } | null>(null);

  // Modal state for adding/editing special items
  const [isSpecialItemModalOpen, setIsSpecialItemModalOpen] = useState(false);
  const [specialItemType, setSpecialItemType] = useState<"break" | "section" | "note">("break");
  const [specialItemLabel, setSpecialItemLabel] = useState("");
  const [specialItemDuration, setSpecialItemDuration] = useState<number | undefined>(undefined);
  const [editingItemIndex, setEditingItemIndex] = useState<number | null>(null);
  const [showAddMenu, setShowAddMenu] = useState(false);

  // Edit song modal state
  const [editingSong, setEditingSong] = useState<Song | null>(null);
  const [isEditSongModalOpen, setIsEditSongModalOpen] = useState(false);

  // AI Optimization state
  const [isOptimizeModalOpen, setIsOptimizeModalOpen] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [optimization, setOptimization] = useState<SetlistOptimization | null>(null);
  const [optimizeError, setOptimizeError] = useState<string | null>(null);

  // Mouse + long-press touch + keyboard (spec §3.5)
  const sensors = useSortableSensors();


  const canEditSongs = canEditContent(selectedBand?.user_role ?? null);

  const handleEditSong = (song: Song) => {
    setEditingSong(song);
    setIsEditSongModalOpen(true);
  };

  const handleSaveSong = async (songId: string, updates: UpdateSongInput) => {
    const updatedSong = await updateSong(songId, updates);
    // Refresh the song in place so the setlist keeps its current (unsaved) order
    setAvailableSongs((prevSongs) =>
      prevSongs.map((song) => (song.id === songId ? updatedSong : song))
    );
  };

  const handleDragStart = (event: DragStartEvent) => {
    const songId = songIdFromPickerDrag(event.active.id);
    if (songId === null) return;
    setPickerDragSong(availableSongs.find((song) => song.id === songId) ?? null);
  };

  const handleDragOver = (event: DragOverEvent) => {
    if (songIdFromPickerDrag(event.active.id) === null) return;
    const overId = event.over ? String(event.over.id) : null;
    setDropBeforeKey(overId && overId !== SETLIST_DROP_ID ? overId : null);
  };

  const handleDragCancel = () => {
    setPickerDragSong(null);
    setDropBeforeKey(null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    const pickerSongId = songIdFromPickerDrag(active.id);
    if (pickerSongId !== null) {
      handleDragCancel();
      if (!over) return;
      // Dropped on a row: insert before it (a medley → before the block, never
      // inside). On the list below the rows: append.
      setSetlistItems((items) => {
        const index = indexOfSortableId(items, over.id);
        return insertSongs(items, [pickerSongId], index === -1 ? undefined : index);
      });
      return;
    }

    if (over && active.id !== over.id) {
      // Sortables are groups: a medley moves as one block.
      setSetlistItems((items) => moveGroup(items, active.id, over.id));
    }
  };

  useEffect(() => {
    if (!setlistId) return;

    const loadData = async () => {
      setLoading(true);
      try {
        const setlistData = await getSetlist(setlistId);
        setTargetMinutes(normalizeTargetMinutes(setlistData.target_minutes));

        // The signals' reads never fail the editor: the picker renders without them.
        // Drafts are included so a completed show linked to one still counts.
        const [songsData, setlistsResult, showsResult] = await Promise.all([
          getBandSongs(setlistData.band_id),
          getBandSetlists(setlistData.band_id, true).then(
            (rows) => rows,
            (error) => {
              console.warn("Picker signals: setlists failed to load:", error);
              return null;
            }
          ),
          getBandShows(setlistData.band_id).then(
            (rows) => rows,
            (error) => {
              console.warn("Picker signals: shows failed to load:", error);
              return null;
            }
          ),
        ]);
        setAvailableSongs(songsData);

        // Items already carry stable ids (see normalizeSetlistItem). A song
        // deleted from the library is dropped here, and the loaded setlist
        // gets the same items, so it isn't an unsaved change and the next
        // Save writes the setlist without it.
        const bandSongIds = new Set(songsData.map((song) => song.id));
        const items = withoutMissingSongs(setlistData.songs || [], (songId) => bandSongIds.has(songId));
        setSetlist(items === setlistData.songs ? setlistData : { ...setlistData, songs: items });
        setSetlistItems(items);
        setBandSetlists(setlistsResult);
        setBandShows(showsResult);
      } catch (error) {
        console.error("Failed to load setlist:", error);
        toast.error(tRef.current('setlists.editor.loadError'));
        navigate("/setlists");
      }
      setLoading(false);
    };

    loadData();
  }, [setlistId, navigate, toast, tRef]);

  // Songs already in the loaded setlist are no longer candidates.
  const removeCandidates = candidates.remove;
  useEffect(() => {
    if (setlist) removeCandidates((setlist.songs || []).filter(isSongItem).map((item) => item.song_id));
  }, [setlist, removeCandidates]);

  // Leaving with unsaved changes (Cancel or back) asks first; nothing to
  // lose → leave at once.
  const targetChanged = setlist !== null && targetMinutes !== normalizeTargetMinutes(setlist.target_minutes);
  const hasUnsavedChanges =
    setlist !== null && (targetChanged || !deepEqual(setlistItems, setlist.songs || []));
  const leaveEditor = () => {
    if (hasUnsavedChanges) {
      setIsDiscardConfirmOpen(true);
      return;
    }
    navigate("/setlists");
  };

  const handleSave = async () => {
    if (!setlist) return;

    setSaving(true);
    try {
      await updateSetlist(setlist.id, {
        songs: setlistItems,
        // Only sent when it changed, so saving never depends on the column
        // unless the target is actually used.
        ...(targetChanged ? { target_minutes: targetMinutes } : {}),
      });
      candidates.remove(setlistItems.filter(isSongItem).map((item) => item.song_id));
      navigate("/setlists");
    } catch (error) {
      console.error("Failed to save setlist:", error);
      toast.error(isPermissionDenied(error) ? t('common.noPermission') : t('setlists.editor.saveError'));
    }
    setSaving(false);
  };

  // The picker returns focus to its search after an add on wide + pointer.
  const handleAddSong = (song: Song) => {
    setSetlistItems((items) => insertSongs(items, [song.id]));
  };

  const handleAddSelected = (songs: Song[], options: { asMedley: boolean }) => {
    const songIds = songs.map((song) => song.id);
    if (options.asMedley) {
      const result = appendMedley(setlistItems, songIds);
      setSetlistItems(result.items);
      if (result.medleyId) setRenamingMedleyId(result.medleyId);
    } else {
      setSetlistItems((items) => insertSongs(items, songIds));
    }
    setIsPickerSheetOpen(false);
  };

  const closePickerSheet = useCallback(() => setIsPickerSheetOpen(false), []);

  const handleRemoveItem = (index: number) => {
    // A medley left with one member dissolves (spec §3.1).
    const dissolves = medleyPosition(setlistItems, index)?.size === 2;
    // A song takes its attached notes with it (setlist-attached-notes decision 6).
    setSetlistItems(removeItemWithNotes(setlistItems, index));
    if (dissolves) toast.info(t("setlists.medley.dissolved"));
  };

  /** The song at `index`, or its medley's name when it is a member (the "Add note" modal's title). */
  const songTitleAt = (index: number): string => {
    const item = setlistItems[index];
    if (!item || !isSongItem(item)) return "";
    if (isMedleyMember(item) && item.medley.label) return t("setlists.medley.named", { label: item.medley.label });
    return availableSongs.find((song) => song.id === item.song_id)?.title ?? "";
  };

  const openAddAttachedNote = (index: number, side: "before" | "after") => {
    openAddSpecialItemModal("note");
    setNoteAttachTarget({ index, side });
  };

  /** "Add note before / after" entries of a song row or a medley header. */
  const addNoteActions = (index: number): RowMenuAction[] => [
    {
      key: "note-before",
      icon: "bi-box-arrow-in-up",
      label: t("setlists.attachedNotes.addBefore"),
      onSelect: () => openAddAttachedNote(index, "before"),
    },
    {
      key: "note-after",
      icon: "bi-box-arrow-in-down",
      label: t("setlists.attachedNotes.addAfter"),
      onSelect: () => openAddAttachedNote(index, "after"),
    },
  ];

  /** Attach to next / previous song, on a free note. */
  const freeNoteActions = (index: number): RowMenuAction[] => {
    const actions: RowMenuAction[] = [];
    if (canAttachNote(setlistItems, index, "before")) {
      actions.push({
        key: "attach-next",
        icon: "bi-link-45deg",
        label: t("setlists.attachedNotes.attachNext"),
        onSelect: () => setSetlistItems((items) => attachNote(items, index, "before")),
      });
    }
    if (canAttachNote(setlistItems, index, "after")) {
      actions.push({
        key: "attach-previous",
        icon: "bi-link-45deg",
        label: t("setlists.attachedNotes.attachPrevious"),
        onSelect: () => setSetlistItems((items) => attachNote(items, index, "after")),
      });
    }
    return actions;
  };

  // The row menu moves groups: a plain row never lands inside a medley.
  const handleMoveItem = (index: number, target: MoveTarget) => {
    setSetlistItems((items) => (items[index] ? moveGroupTo(items, getSetlistItemKey(items[index]), target) : items));
  };

  const handleJoinWithNext = (index: number) => {
    const result = joinWithNext(setlistItems, index);
    setSetlistItems(result.items);
    if (result.created) setRenamingMedleyId(result.medleyId);
  };

  const handleLeaveMedley = (index: number) => {
    const result = leaveMedley(setlistItems, index);
    setSetlistItems(result.items);
    if (result.dissolved) toast.info(t("setlists.medley.dissolved"));
  };

  const handleRenameMedley = (medleyId: string, label: string | undefined) => {
    setSetlistItems((items) => renameMedley(items, medleyId, label));
    setRenamingMedleyId(null);
  };

  /** Row menu entries of a song: join, and for a member its moves inside the medley and Leave. */
  const songMenuActions = (index: number): RowMenuAction[] => {
    const actions: RowMenuAction[] = [];
    const member = medleyPosition(setlistItems, index);
    if (member) {
      actions.push(
        {
          key: "medley-up",
          icon: "bi-arrow-up",
          label: t("setlists.medley.moveUpInMedley"),
          disabled: member.position === 1,
          onSelect: () => setSetlistItems((items) => moveWithinMedley(items, index, "up")),
        },
        {
          key: "medley-down",
          icon: "bi-arrow-down",
          label: t("setlists.medley.moveDownInMedley"),
          disabled: member.position === member.size,
          onSelect: () => setSetlistItems((items) => moveWithinMedley(items, index, "down")),
        }
      );
    }
    // A medley's notes go at its edges, offered from its header.
    if (!member) actions.push(...addNoteActions(index));
    if (canJoinWithNext(setlistItems, index)) {
      actions.push({
        key: "join",
        icon: "bi-link-45deg",
        label: t("setlists.medley.joinWithNext"),
        onSelect: () => handleJoinWithNext(index),
      });
    }
    if (member) {
      actions.push({
        key: "leave",
        icon: "bi-box-arrow-right",
        label: t("setlists.medley.leaveMedley"),
        onSelect: () => handleLeaveMedley(index),
      });
    }
    // Added on stage by Play next: keep it, as if planned (perform-play-next AC15).
    const item = setlistItems[index];
    if (isSongItem(item) && item.live) {
      const songId = item.song_id;
      actions.push({
        key: "keep-planned",
        icon: "bi-check2-circle",
        label: t("setlists.liveMark.keepAsPlanned"),
        onSelect: () => setSetlistItems((items) => keepAsPlanned(items, songId)),
      });
    }
    return actions;
  };

  const handleUpdateNotes = (index: number, notes: string) => {
    const updated = setlistItems.map((item, i) => {
      if (i === index && isSongItem(item)) {
        return { ...item, notes };
      }
      return item;
    });
    setSetlistItems(updated);
  };

  // Special item handlers
  const openAddSpecialItemModal = (type: "break" | "section" | "note") => {
    setNoteAttachTarget(null);
    setSpecialItemType(type);
    setSpecialItemLabel("");
    setSpecialItemDuration(type === "break" ? 15 : undefined);
    setEditingItemIndex(null);
    setShowAddMenu(false);
    setIsSpecialItemModalOpen(true);
  };

  const openEditSpecialItemModal = (index: number) => {
    const item = setlistItems[index];
    if (isSongItem(item)) return;

    setSpecialItemType(item.type);
    setSpecialItemLabel(item.label);
    setSpecialItemDuration(isBreakItem(item) ? item.duration : undefined);
    setEditingItemIndex(index);
    setNoteAttachTarget(null);
    setIsSpecialItemModalOpen(true);
  };

  const handleSaveSpecialItem = () => {
    if (!specialItemLabel.trim()) return;

    if (editingItemIndex !== null) {
      // Edit existing item
      const updated = setlistItems.map((item, i) => {
        if (i === editingItemIndex) {
          // Keep the item's stable id so the card doesn't remount / lose its dnd identity
          const baseItem = { id: item.id, position: item.position, label: specialItemLabel.trim() };
          if (specialItemType === "break") {
            return { ...baseItem, type: "break" as const, duration: specialItemDuration };
          } else if (specialItemType === "section") {
            return { ...baseItem, type: "section" as const };
          } else {
            // An attached note keeps its song when its text changes.
            return isNoteItem(item) && item.attached
              ? { ...baseItem, type: "note" as const, attached: item.attached }
              : { ...baseItem, type: "note" as const };
          }
        }
        return item;
      });
      setSetlistItems(updated);
    } else if (specialItemType === "note" && noteAttachTarget) {
      setSetlistItems(
        (items) => addAttachedNote(items, noteAttachTarget.index, noteAttachTarget.side, specialItemLabel).items
      );
      setNoteAttachTarget(null);
    } else {
      // Add new item
      let newItem: SetlistItem;
      const position = setlistItems.length;
      const id = generateSetlistItemId();

      if (specialItemType === "break") {
        newItem = {
          id,
          type: "break",
          label: specialItemLabel.trim(),
          duration: specialItemDuration,
          position,
        };
      } else if (specialItemType === "section") {
        newItem = {
          id,
          type: "section",
          label: specialItemLabel.trim(),
          position,
        };
      } else {
        newItem = {
          id,
          type: "note",
          label: specialItemLabel.trim(),
          position,
        };
      }

      setSetlistItems([...setlistItems, newItem]);
    }

    setIsSpecialItemModalOpen(false);
  };

  const getSongById = (songId: string): Song | undefined => {
    return availableSongs.find((s) => s.id === songId);
  };

  // AI Optimization handlers
  const handleOptimizeOrder = async () => {
    if (!setlist) return;

    setOptimizing(true);
    setOptimizeError(null);
    setOptimization(null);
    setIsOptimizeModalOpen(true);

    try {
      const result = await optimizeSetlistOrder(setlist, availableSongs);
      setOptimization(result);
    } catch (error) {
      console.error("Failed to optimize setlist:", error);
      if (error instanceof GroqApiError && error.status === 413) {
        setOptimizeError(t("ai.requestTooLarge"));
      } else {
        setOptimizeError(
          error instanceof Error ? error.message : t("ai.generationError")
        );
      }
    } finally {
      setOptimizing(false);
    }
  };

  const handleApplyOptimization = () => {
    if (!optimization) return;

    // Attached notes sit out the rebuild and go back next to their song afterwards
    // (setlist-attached-notes §3.1): the heuristic below only knows free notes.
    const attachedNotes = setlistItems.filter(isAttachedNote);
    const setlistItemsForRebuild = setlistItems.filter((item) => !isAttachedNote(item));
    const reorderedItems: SetlistItem[] = [];

    // Check if we have section-aware optimization
    const hasSections = optimization.sections && optimization.sections.length > 0;
    const hasOptimizedSections = optimization.optimizedSections && optimization.optimizedSections.length > 0;

    if (hasSections && hasOptimizedSections) {
      // Rebuild the setlist section by section, preserving structure
      let currentItemIndex = 0;

      // Build a map of songId -> notes that should appear before it
      const notesBeforeSong: Record<string, SetlistNoteItem[]> = {};
      let pendingNotes: SetlistNoteItem[] = [];

      for (const item of setlistItemsForRebuild) {
        if (isNoteItem(item)) {
          pendingNotes.push(item);
        } else if (isSongItem(item)) {
          if (pendingNotes.length > 0) {
            notesBeforeSong[item.song_id] = [...pendingNotes];
            pendingNotes = [];
          }
        } else if (isSectionItem(item) || isBreakItem(item)) {
          // Section/break resets pending notes
          pendingNotes = [];
        }
      }

      // Iterate through optimized sections and rebuild
      optimization.optimizedSections!.forEach((optSection, idx) => {
        // Find the matching original section
        const originalSection = optimization.sections![idx];
        if (originalSection?.label) {
          // Find the divider item in the original setlist
          const dividerItem = setlistItemsForRebuild.find(
            (item) =>
              (isSectionItem(item) || isBreakItem(item)) &&
              item.label === originalSection.label
          );
          if (dividerItem) {
            reorderedItems.push({ ...dividerItem, position: currentItemIndex++ });
          }
        }

        // Add songs in optimized order, with their attached notes
        optSection.suggestedOrder.forEach((songId) => {
          // Add notes that should appear before this song
          const notes = notesBeforeSong[songId];
          if (notes) {
            notes.forEach((note) => {
              reorderedItems.push({ ...note, position: currentItemIndex++ });
            });
          }

          // Add the song
          const songItem = setlistItemsForRebuild.find(
            (item) => isSongItem(item) && item.song_id === songId
          ) as SetlistSongItem | undefined;
          if (songItem) {
            reorderedItems.push({ ...songItem, position: currentItemIndex++ });
          }
        });
      });

      // Add any remaining notes that weren't attached to songs
      // (these would be notes at the very end after all songs)
      const usedNoteLabels = new Set(
        Object.values(notesBeforeSong).flat().map((n) => n.label + n.position)
      );
      setlistItemsForRebuild.forEach((item) => {
        if (isNoteItem(item)) {
          const itemKey = item.label + item.position;
          if (!usedNoteLabels.has(itemKey)) {
            // Check if this note was already added
            const alreadyAdded = reorderedItems.some(
              (r) => isNoteItem(r) && r.label === item.label
            );
            if (!alreadyAdded) {
              reorderedItems.push({ ...item, position: currentItemIndex++ });
            }
          }
        }
      });
    } else {
      // No sections - use simpler approach but still preserve notes attached to songs
      const notesBeforeSong: Record<string, SetlistNoteItem[]> = {};
      let pendingNotes: SetlistNoteItem[] = [];

      for (const item of setlistItemsForRebuild) {
        if (isNoteItem(item)) {
          pendingNotes.push(item);
        } else if (isSongItem(item)) {
          if (pendingNotes.length > 0) {
            notesBeforeSong[item.song_id] = [...pendingNotes];
            pendingNotes = [];
          }
        }
      }

      let currentIndex = 0;

      // Add songs in optimized order with their attached notes
      optimization.suggestedOrder.forEach((songId) => {
        // Add notes before this song
        const notes = notesBeforeSong[songId];
        if (notes) {
          notes.forEach((note) => {
            reorderedItems.push({ ...note, position: currentIndex++ });
          });
        }

        // Add the song
        const songItem = setlistItemsForRebuild.find(
          (item) => isSongItem(item) && item.song_id === songId
        ) as SetlistSongItem | undefined;
        if (songItem) {
          reorderedItems.push({ ...songItem, position: currentIndex++ });
        }
      });

      // Add section/break items at the end (they shouldn't be here if there are no sections, but just in case)
      setlistItemsForRebuild.forEach((item) => {
        if (isSectionItem(item) || isBreakItem(item)) {
          reorderedItems.push({ ...item, position: currentIndex++ });
        }
      });

      // Add any unattached notes at the end
      const attachedNoteLabels = new Set(
        Object.values(notesBeforeSong).flat().map((n) => n.label)
      );
      setlistItemsForRebuild.forEach((item) => {
        if (isNoteItem(item) && !attachedNoteLabels.has(item.label)) {
          reorderedItems.push({ ...item, position: currentIndex++ });
        }
      });
    }

    // Members the model split up follow their medley's first member (spec §3.6),
    // then each attached note goes back next to its song.
    setSetlistItems(regroupAttachedNotes(regroupMedleys([...reorderedItems, ...attachedNotes])));
    setIsOptimizeModalOpen(false);
    setOptimization(null);
  };

  // Get only song items for filtering
  const songItemsInSetlist = setlistItems.filter(isSongItem);

  // Songs already in the setlist stay hidden from the picker.
  const pickerSongs = useMemo(() => {
    const inSetlist = new Set(setlistItems.filter(isSongItem).map((item) => item.song_id));
    return availableSongs.filter((song) => !inSetlist.has(song.id));
  }, [availableSongs, setlistItems]);

  const candidateSet = useMemo(() => new Set(candidates.ids), [candidates.ids]);
  const waitingCandidates = pickerSongs.filter((song) => candidateSet.has(song.id)).length;
  const showCandidates = () => {
    setPickerView("candidates");
    if (!capabilities.wide) setIsPickerSheetOpen(true);
  };

  const songSignals = useMemo(
    () =>
      bandSetlists && bandShows
        ? computeSongSignals({ songs: availableSongs, setlists: bandSetlists, shows: bandShows })
        : null,
    [availableSongs, bandSetlists, bandShows]
  );

  const songsById = useMemo(() => new Map(availableSongs.map((song) => [song.id, song])), [availableSongs]);
  const progress = useMemo(
    () => planProgress(setlistItems, songsById, targetMinutes),
    [setlistItems, songsById, targetMinutes]
  );
  const subtotals = useMemo(() => sectionSubtotals(setlistItems, songsById), [setlistItems, songsById]);
  // Sortables are blocks: a song or medley with its attached notes.
  const blocks = useMemo(() => groupSetlistBlocks(setlistItems), [setlistItems]);

  const formatDuration = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  if (loading) {
    return (
      <PageWrapper>
        <Container>
          <LoadingContainer>
            <Spinner color="primary" style={{ width: "3rem", height: "3rem" }} />
            <LoadingText>{t('setlists.editor.loading')}</LoadingText>
          </LoadingContainer>
        </Container>
      </PageWrapper>
    );
  }

  if (!setlist) {
    return (
      <PageWrapper>
        <Container>
          <MessageCard>
            <MessageIcon>
              <i className="bi bi-exclamation-triangle"></i>
            </MessageIcon>
            <MessageTitle>{t('setlists.editor.notFound')}</MessageTitle>
            <MessageText>{t('setlists.editor.notFoundText')}</MessageText>
          </MessageCard>
        </Container>
      </PageWrapper>
    );
  }

  return (
    <PageWrapper ref={setPageElement} data-layout={capabilities.wide ? "wide" : "narrow"}>
      <Container>
        <Header>
          <HeaderLeft>
            <BackButton onClick={leaveEditor} aria-label={t("common.back")}>
              <i className="bi bi-arrow-left"></i>
            </BackButton>
            <HeaderInfo>
              <SetlistTitle>{setlist.name}</SetlistTitle>
            </HeaderInfo>
          </HeaderLeft>
          <HeaderActions>
            <CancelButton onClick={leaveEditor} disabled={saving}>
              {t('common.cancel')}
            </CancelButton>
            {/* Narrow: Save lives in the sticky footer */}
            {capabilities.wide && (
              <SaveButton onClick={handleSave} disabled={saving}>
                {saving ? (
                  <>
                    <Spinner size="sm" style={{ marginRight: "8px" }} />
                    {t('common.saving')}
                  </>
                ) : (
                  <>
                    <i className="bi bi-check-circle"></i>
                    {t('setlists.editor.saveSetlist')}
                  </>
                )}
              </SaveButton>
            )}
          </HeaderActions>
        </Header>

        <DndContext
          sensors={sensors}
          collisionDetection={editorCollisionDetection}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <EditorGrid>
            {capabilities.wide && (
              <SongPicker
                songs={pickerSongs}
                totalSongs={availableSongs.length}
                signals={songSignals}
                candidates={candidateSet}
                onToggleCandidate={candidates.toggle}
                view={pickerView}
                onViewChange={setPickerView}
                onAdd={handleAddSong}
                onAddSelected={handleAddSelected}
                onEditSong={canEditSongs ? handleEditSong : undefined}
                layout="panel"
                capabilities={capabilities}
              />
            )}

            <SetlistPanel>
              <PanelHeader>
                <PanelTitle>
                  <i className="bi bi-music-note-list"></i>
                  {t('setlists.editor.setlistPanel')}
                </PanelTitle>
              </PanelHeader>
              <PlanRow>
                <PlanBar progress={progress} targetMinutes={targetMinutes} onTargetChange={setTargetMinutes} />
              </PlanRow>

              {/* Add songs (narrow), add special item and AI optimize */}
              <AddItemBar>
                {!capabilities.wide && (
                  <AddSongsButton onClick={() => setIsPickerSheetOpen(true)} aria-label={t("setlists.picker.addSongs")}>
                    <i className="bi bi-plus-lg"></i>
                    <ButtonLabel>{t("setlists.picker.addSongsShort")}</ButtonLabel>
                  </AddSongsButton>
                )}
                <AddItemDropdownWrapper>
                  <AddItemButton
                    onClick={() => setShowAddMenu(!showAddMenu)}
                    aria-label={capabilities.wide ? undefined : t("setlists.items.addSpecialItem")}
                    aria-expanded={showAddMenu}
                  >
                    <i className="bi bi-plus-lg"></i>
                    {capabilities.wide ? t("setlists.items.addSpecialItem") : t("setlists.items.addSpecialItemShort")}
                    <i className={`bi bi-chevron-${showAddMenu ? "up" : "down"}`}></i>
                  </AddItemButton>
                  {showAddMenu && (
                    <AddItemMenu>
                      <AddItemMenuItem onClick={() => openAddSpecialItemModal("section")}>
                        <i className="bi bi-bookmark"></i>
                        {t("setlists.items.addSection")}
                      </AddItemMenuItem>
                      <AddItemMenuItem onClick={() => openAddSpecialItemModal("break")}>
                        <i className="bi bi-pause-circle"></i>
                        {t("setlists.items.addBreak")}
                      </AddItemMenuItem>
                      <AddItemMenuItem onClick={() => openAddSpecialItemModal("note")}>
                        <i className="bi bi-sticky"></i>
                        {t("setlists.items.addNote")}
                      </AddItemMenuItem>
                    </AddItemMenu>
                  )}
                </AddItemDropdownWrapper>
                {groqService.isConfigured() && songItemsInSetlist.length >= 3 && (
                  <OptimizeButton
                    onClick={handleOptimizeOrder}
                    disabled={optimizing}
                    title={t("ai.optimizeOrder")}
                    aria-label={capabilities.wide ? undefined : t("ai.optimizeOrder")}
                  >
                    <i className="bi bi-magic"></i>
                    {capabilities.wide && t("ai.optimizeOrder")}
                  </OptimizeButton>
                )}
              </AddItemBar>

              <SetlistDropZone>
                <SetlistSongsList $dropTarget={pickerDragSong !== null}>
                  {setlistItems.length === 0 ? (
                    <EmptyState>
                      <EmptyIcon>
                        <i className="bi bi-music-note-list"></i>
                      </EmptyIcon>
                      <EmptyTitle>{t('setlists.editor.noSongsInSetlist')}</EmptyTitle>
                      {waitingCandidates > 0 ? (
                        <>
                          <EmptyText>{t("setlists.picker.candidates.waiting", { count: waitingCandidates })}</EmptyText>
                          <CandidatesButton type="button" onClick={showCandidates}>
                            <i className="bi bi-star-fill" aria-hidden="true"></i>
                            {t("setlists.picker.candidates.show")}
                          </CandidatesButton>
                        </>
                      ) : (
                        <EmptyText>
                          {capabilities.wide ? t('setlists.editor.addSongsHint') : t('setlists.picker.addSongsHintNarrow')}
                        </EmptyText>
                      )}
                    </EmptyState>
                  ) : (
                    <SortableContext
                      items={blocks.map(blockSortableId)}
                      strategy={verticalListSortingStrategy}
                    >
                      {blocks.map((block, groupIndex) => {
                        const group = block.core;
                        const sortableId = blockSortableId(block);
                        const dropIndicator = dropBeforeKey === sortableId ? <DropIndicator /> : null;
                        const anchorTitle =
                          group.kind === "medley"
                            ? (group.label ?? medleyMemberTitles(group, songsById))
                            : isSongItem(group.item)
                              ? songTitleAt(group.index)
                              : "";
                        // Attached notes: edit, Detach, Remove; no moves (they go with their song).
                        const renderNotes = (notes: IndexedNote[], side: "before" | "after") =>
                          notes.length === 0
                            ? undefined
                            : notes.map(({ item: note, index: noteIndex }) => (
                                <AttachedNoteRow
                                  key={getSetlistItemKey(note)}
                                  label={note.label}
                                  side={side}
                                  anchorTitle={anchorTitle}
                                  actions={
                                    <>
                                      <ActionButton
                                        type="button"
                                        onClick={() => openEditSpecialItemModal(noteIndex)}
                                        title={t("common.edit")}
                                        aria-label={t("common.edit")}
                                      >
                                        <i className="bi bi-pencil"></i>
                                      </ActionButton>
                                      <SetlistRowMenu
                                        index={groupIndex}
                                        count={blocks.length}
                                        itemLabel={note.label}
                                        onMove={() => undefined}
                                        showMoves={false}
                                        actions={[
                                          {
                                            key: "detach",
                                            icon: "bi-scissors",
                                            label: t("setlists.attachedNotes.detach"),
                                            onSelect: () => setSetlistItems((items) => detachNote(items, noteIndex)),
                                          },
                                        ]}
                                        onRemove={() => handleRemoveItem(noteIndex)}
                                      />
                                    </>
                                  }
                                />
                              ));
                        const before = renderNotes(block.before, "before");
                        const after = renderNotes(block.after, "after");
                        const renderSong = (item: SetlistSongItem, index: number, inMedley: boolean) => {
                          const song = getSongById(item.song_id);
                          if (!song) return null;
                          const noteCount = inMedley ? 0 : attachedNoteCount(setlistItems, index);
                          return (
                            <SortableSetlistSongCard
                              key={item.song_id}
                              setlistSong={item}
                              index={index}
                              song={song}
                              formatDuration={formatDuration}
                              onUpdateNotes={handleUpdateNotes}
                              onRemove={handleRemoveItem}
                              onEditSong={canEditSongs ? handleEditSong : undefined}
                              menuIndex={groupIndex}
                              count={blocks.length}
                              onMove={handleMoveItem}
                              inMedley={inMedley}
                              menuActions={songMenuActions(index)}
                              removeLabel={
                                noteCount > 0 ? t("setlists.attachedNotes.removeWithNotes", { count: noteCount }) : undefined
                              }
                              before={inMedley ? undefined : before}
                              after={inMedley ? undefined : after}
                            />
                          );
                        };

                        if (group.kind === "medley") {
                          return (
                            <Fragment key={sortableId}>
                              {dropIndicator}
                              <SortableMedleyCard
                                group={group}
                                titles={medleyMemberTitles(group, songsById)}
                                durationSeconds={medleyDuration(group.members, songsById)}
                                menuIndex={groupIndex}
                                count={blocks.length}
                                renaming={renamingMedleyId === group.id}
                                onStartRename={() => setRenamingMedleyId(group.id)}
                                onRename={(label) => handleRenameMedley(group.id, label)}
                                onCancelRename={() => setRenamingMedleyId(null)}
                                onMove={(target) => setSetlistItems((items) => moveMedley(items, group.id, target))}
                                onUngroup={() => setSetlistItems((items) => ungroupMedley(items, group.id))}
                                onRemove={() => setMedleyToRemove(group.id)}
                                extraActions={addNoteActions(group.firstIndex)}
                                before={before}
                                after={after}
                              >
                                {group.members.map((member, offset) => renderSong(member, group.firstIndex + offset, true))}
                              </SortableMedleyCard>
                            </Fragment>
                          );
                        }

                        const { item, index } = group;
                        if (isSongItem(item)) {
                          const card = renderSong(item, index, false);
                          return card ? (
                            <Fragment key={sortableId}>
                              {dropIndicator}
                              {card}
                            </Fragment>
                          ) : null;
                        }
                        // Special item (break, section, free note)
                        return (
                          <Fragment key={sortableId}>
                            {dropIndicator}
                            <SortableSpecialItemCard
                              item={item}
                              itemId={sortableId}
                              onEdit={() => openEditSpecialItemModal(index)}
                              onRemove={() => handleRemoveItem(index)}
                              index={index}
                              menuIndex={groupIndex}
                              count={blocks.length}
                              onMove={handleMoveItem}
                              subtotalSeconds={isSectionItem(item) ? subtotals.get(sortableId) : undefined}
                              menuActions={isNoteItem(item) ? freeNoteActions(index) : undefined}
                            />
                          </Fragment>
                        );
                      })}
                    </SortableContext>
                  )}
                </SetlistSongsList>
              </SetlistDropZone>
            </SetlistPanel>
          </EditorGrid>

          <DragOverlay dropAnimation={null}>
            {pickerDragSong && (
              <DragPreview>
                <i className="bi bi-music-note"></i>
                <span>{pickerDragSong.title}</span>
                {pickerDragSong.artist && <DragPreviewArtist>{pickerDragSong.artist}</DragPreviewArtist>}
              </DragPreview>
            )}
          </DragOverlay>
        </DndContext>

        {!capabilities.wide && (
          <StickyFooter>
            <StickyFooterStats $over={progress.overBySeconds !== undefined}>
              {t("setlists.plan.songs", { count: progress.songCount })}
              {progress.totalSeconds > 0 && <> · {formatClock(progress.totalSeconds)}</>}
              {progress.targetSeconds !== undefined && <> / {targetMinutes}:00</>}
            </StickyFooterStats>
            <SaveButton onClick={handleSave} disabled={saving}>
              {saving ? <Spinner size="sm" /> : <i className="bi bi-check-circle"></i>}
              {saving ? t('common.saving') : t('setlists.editor.saveSetlist')}
            </SaveButton>
          </StickyFooter>
        )}
      </Container>

      {!capabilities.wide && isPickerSheetOpen && (
        <PickerSheet label={t("setlists.picker.title")} onClose={closePickerSheet}>
          <SongPicker
            songs={pickerSongs}
            totalSongs={availableSongs.length}
            signals={songSignals}
            candidates={candidateSet}
            onToggleCandidate={candidates.toggle}
            view={pickerView}
            onViewChange={setPickerView}
            onAdd={handleAddSong}
            onAddSelected={handleAddSelected}
            onEditSong={canEditSongs ? handleEditSong : undefined}
            layout="sheet"
            capabilities={capabilities}
            onClose={closePickerSheet}
          />
        </PickerSheet>
      )}

      {/* Edit Song Modal */}
      <EditSongModal
        song={editingSong}
        isOpen={isEditSongModalOpen}
        onClose={() => setIsEditSongModalOpen(false)}
        onSave={handleSaveSong}
      />

      <ConfirmModal
        isOpen={isDiscardConfirmOpen}
        title={t("setlists.editor.discardTitle")}
        message={t("setlists.editor.discardMessage")}
        confirmLabel={t("setlists.editor.discardConfirm")}
        cancelLabel={t("setlists.editor.keepEditing")}
        tone="danger"
        onConfirm={() => {
          setIsDiscardConfirmOpen(false);
          navigate("/setlists");
        }}
        onClose={() => setIsDiscardConfirmOpen(false)}
      />

      <ConfirmModal
        isOpen={medleyToRemove !== null}
        title={t("setlists.medley.removeMedleyTitle")}
        message={t("setlists.medley.removeMedleyConfirm", {
          count: setlistItems.filter((item) => isMedleyMember(item) && item.medley.id === medleyToRemove).length,
        })}
        confirmLabel={t("setlists.medley.removeMedley")}
        cancelLabel={t("common.cancel")}
        tone="danger"
        onConfirm={() => {
          if (medleyToRemove) setSetlistItems((items) => removeMedley(items, medleyToRemove));
          setMedleyToRemove(null);
        }}
        onClose={() => setMedleyToRemove(null)}
      />

      {/* Special Item Modal */}
      <Modal isOpen={isSpecialItemModalOpen} toggle={() => setIsSpecialItemModalOpen(false)}>
        <ModalHeader toggle={() => setIsSpecialItemModalOpen(false)}>
          {editingItemIndex === null && specialItemType === "note" && noteAttachTarget ? (
            t(noteAttachTarget.side === "before" ? "setlists.attachedNotes.beforeSong" : "setlists.attachedNotes.afterSong", {
              title: songTitleAt(noteAttachTarget.index),
            })
          ) : (
            <>
              {editingItemIndex !== null ? t("common.edit") : t("common.add")}{" "}
              {specialItemType === "break"
                ? t("setlists.items.break")
                : specialItemType === "section"
                ? t("setlists.items.section")
                : t("setlists.items.note")}
            </>
          )}
        </ModalHeader>
        <ModalBody>
          <FormGroup>
            <Label for="specialItemLabel">
              {specialItemType === "break"
                ? t("setlists.items.breakLabel")
                : specialItemType === "section"
                ? t("setlists.items.sectionLabel")
                : t("setlists.items.noteLabel")}
            </Label>
            <Input
              type="text"
              id="specialItemLabel"
              value={specialItemLabel}
              onChange={(e) => setSpecialItemLabel(e.target.value)}
              placeholder={t(`setlists.items.placeholders.${specialItemType}`)}
              autoFocus
            />
          </FormGroup>
          {specialItemType === "break" && (
            <FormGroup>
              <Label for="specialItemDuration">{t("setlists.items.duration")}</Label>
              <Input
                type="number"
                id="specialItemDuration"
                value={specialItemDuration || ""}
                onChange={(e) => setSpecialItemDuration(e.target.value ? parseInt(e.target.value) : undefined)}
                placeholder="15"
                min={1}
                max={120}
              />
            </FormGroup>
          )}
        </ModalBody>
        <ModalFooter>
          <SecondaryButton type="button" onClick={() => setIsSpecialItemModalOpen(false)}>
            {t("common.cancel")}
          </SecondaryButton>
          <PrimaryButton type="button" onClick={handleSaveSpecialItem} disabled={!specialItemLabel.trim()}>
            {t("common.save")}
          </PrimaryButton>
        </ModalFooter>
      </Modal>

      {/* AI Optimization Modal */}
      <Modal isOpen={isOptimizeModalOpen} toggle={() => !optimizing && setIsOptimizeModalOpen(false)} size="lg">
        <ModalHeader toggle={() => !optimizing && setIsOptimizeModalOpen(false)}>
          <i className="bi bi-magic" style={{ marginRight: "8px", color: theme.colors.brand.primary }}></i>
          {t("ai.optimizeOrder")}
        </ModalHeader>
        <ModalBody>
          {optimizing && (
            <OptimizingContainer>
              <Spinner color="primary" style={{ width: "3rem", height: "3rem" }} />
              <OptimizingText>{t("ai.optimizing")}</OptimizingText>
              {/* Show section info while optimizing */}
              {setlistItems.some((item) => isSectionItem(item) || isBreakItem(item)) && (
                <OptimizingSubtext>{t("ai.optimizingPerSection")}</OptimizingSubtext>
              )}
            </OptimizingContainer>
          )}

          {optimizeError && (
            <ErrorMessage>
              <i className="bi bi-exclamation-triangle"></i>
              {optimizeError}
            </ErrorMessage>
          )}

          {optimization && !optimizing && (
            <>
              {/* Show sections detected info */}
              {optimization.sections && optimization.sections.length > 1 && (
                <SectionsInfoBanner>
                  <i className="bi bi-layers"></i>
                  <span>
                    {t("ai.sectionsDetected", { count: optimization.sections.length })} — {t("ai.sectionsPreserved")}
                  </span>
                </SectionsInfoBanner>
              )}

              <OptimizationSection>
                <OptimizationSectionTitle>
                  <i className="bi bi-lightbulb"></i>
                  {t("ai.reasoning")}
                </OptimizationSectionTitle>
                <ReasoningText>{optimization.overallReasoning}</ReasoningText>
              </OptimizationSection>

              {optimization.changes.length > 0 && (
                <OptimizationSection>
                  <OptimizationSectionTitle>
                    <i className="bi bi-arrow-left-right"></i>
                    {t("ai.suggestedChanges")}
                  </OptimizationSectionTitle>
                  <ChangesList>
                    {optimization.changes.map((change, index) => (
                      <ChangeItem key={index}>
                        <ChangeIcon>
                          <i className="bi bi-arrow-right"></i>
                        </ChangeIcon>
                        <ChangeContent>
                          <ChangeSongTitle>"{change.songTitle}"</ChangeSongTitle>
                          <ChangeMove>
                            {t("ai.moveFrom")} #{change.from + 1} {t("ai.moveTo")} #{change.to + 1}
                          </ChangeMove>
                          <ChangeReason>{change.reason}</ChangeReason>
                        </ChangeContent>
                      </ChangeItem>
                    ))}
                  </ChangesList>
                </OptimizationSection>
              )}

              <OptimizationSection>
                <OptimizationSectionTitle>
                  <i className="bi bi-list-ol"></i>
                  {t("ai.newOrder")}
                </OptimizationSectionTitle>
                <NewOrderList>
                  {optimization.suggestedOrder.map((songId, index) => {
                    const song = getSongById(songId);
                    if (!song) return null;
                    return (
                      <NewOrderItem key={songId}>
                        <NewOrderPosition>{index + 1}</NewOrderPosition>
                        <NewOrderSong>
                          <strong>{song.title}</strong>
                          {song.artist && <span> - {song.artist}</span>}
                        </NewOrderSong>
                      </NewOrderItem>
                    );
                  })}
                </NewOrderList>
              </OptimizationSection>
            </>
          )}
        </ModalBody>
        <ModalFooter>
          <SecondaryButton type="button" onClick={() => setIsOptimizeModalOpen(false)} disabled={optimizing}>
            {t("common.cancel")}
          </SecondaryButton>
          {optimization && !optimizing && (
            <PrimaryButton type="button" onClick={handleApplyOptimization}>
              <i className="bi bi-check-circle"></i>
              {t("ai.applyChanges")}
            </PrimaryButton>
          )}
        </ModalFooter>
      </Modal>
    </PageWrapper>
  );
};

// Styled Components

/**
 * The page width from which the editor shows two columns (picker beside the
 * setlist). 940, not lg's 992: with the side navigation's rail a 1024–1032 px
 * screen (laptops, 13" iPads in portrait) leaves ≈ 944–952 px, where two
 * ≈ 430 px columns still fit (app-navigation.md PR 2.2).
 */
const EDITOR_WIDE_MIN_WIDTH = 940;

/*
 * Narrow layout (one column, picker in a sheet): the page under
 * EDITOR_WIDE_MIN_WIDTH, decided once by useInputCapabilities(pageElement)
 * and written on PageWrapper as data-layout, so CSS and the rendered picker
 * always agree.
 */
const narrow = `[data-layout="narrow"] &`;

const PageWrapper = styled.div`
  min-height: var(--app-page-min-height);
  background: var(--color-bg-primary);
  padding: ${theme.space[6]} 0;
`;

const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${theme.space[4]};
  margin-bottom: ${theme.space[6]};
  padding-bottom: ${theme.space[4]};
  border-bottom: 1px solid var(--color-border);
`;

const HeaderLeft = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[4]};
  min-width: 0;
`;

const BackButton = styled.button`
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border);
  color: var(--color-text-primary);
  width: 40px;
  height: 40px;
  border-radius: ${theme.radius.base};
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all ${theme.transitions.fast} ease;
  font-size: ${theme.fontSizes.bodyLg};

  &:hover {
    background: var(--color-bg-elevated);
    border-color: ${theme.colors.brand.primary};
    color: ${theme.colors.brand.primary};
    transform: translateY(-1px);
  }
`;

const HeaderInfo = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[1]};
  min-width: 0;
`;

const SetlistTitle = styled.h1`
  font-size: ${theme.fontSizes.h2};
  font-weight: ${theme.fontWeights.bold};
  color: var(--color-text-primary);
  margin: 0;
  line-height: ${theme.lineHeights.tight};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const HeaderActions = styled.div`
  display: flex;
  flex-shrink: 0;
  gap: ${theme.space[3]};
`;

const CancelButton = styled.button`
  background: transparent;
  border: 1px solid var(--color-border);
  color: var(--color-text-primary);
  padding: ${theme.space[3]} ${theme.space[5]};
  border-radius: ${theme.radius.base};
  font-size: ${theme.fontSizes.body};
  font-weight: ${theme.fontWeights.medium};
  cursor: pointer;
  transition: all ${theme.transitions.fast} ease;

  &:hover:not(:disabled) {
    background: var(--color-bg-elevated);
    border-color: var(--color-border-strong);
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
`;

const SaveButton = styled.button`
  background: ${theme.colors.brand.primary};
  border: none;
  color: white;
  padding: ${theme.space[3]} ${theme.space[6]};
  border-radius: ${theme.radius.base};
  font-size: ${theme.fontSizes.body};
  font-weight: ${theme.fontWeights.semibold};
  cursor: pointer;
  transition: all ${theme.transitions.fast} ease;
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};

  i {
    font-size: ${theme.fontSizes.bodyLg};
  }

  &:hover:not(:disabled) {
    background: ${theme.colors.brand.primaryHover};
    transform: translateY(-1px);
    box-shadow: var(--shadow-md);
  }

  &:disabled {
    background: var(--color-bg-elevated);
    color: var(--color-text-disabled);
    cursor: not-allowed;
  }
`;

const EditorGrid = styled.div`
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: ${theme.space[6]};
  max-width: 1400px;
  margin: 0 auto;

  /* Grid items default to min-width: auto; long rows must not widen the page. */
  > * {
    min-width: 0;
  }

  ${narrow} {
    grid-template-columns: 1fr;
  }
`;


const SetlistPanel = styled.div`
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.lg};
  display: flex;
  flex-direction: column;
  /* 280px with the old ≈72px header: the header now counts on its own. */
  max-height: calc(100vh - var(--app-top-chrome) - 208px);
  overflow: hidden;

  /* Narrow: the setlist is the page (spec §2); the sticky footer sits below it. */
  ${narrow} {
    max-height: none;
    overflow: visible;
  }
`;

const PanelHeader = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: ${theme.space[1]} ${theme.space[3]};
  padding: ${theme.space[5]};
  border-bottom: 1px solid var(--color-border);

  ${narrow} {
    padding: ${theme.space[4]};
  }
`;

const PanelTitle = styled.h2`
  font-size: ${theme.fontSizes.h3};
  font-weight: ${theme.fontWeights.semibold};
  color: var(--color-text-primary);
  margin: 0;
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};

  i {
    color: ${theme.colors.brand.primary};
  }
`;

/** The plan bar, under the panel title (spec §4.1). */
const PlanRow = styled.div`
  padding: ${theme.space[3]} ${theme.space[5]};
  border-bottom: 1px solid var(--color-border);

  ${narrow} {
    padding: ${theme.space[3]} ${theme.space[4]};
  }
`;




const SetlistSongsList = styled.div<{ $dropTarget?: boolean }>`
  flex: 1;
  overflow-y: auto;
  padding: ${theme.space[4]};

  display: flex;
  flex-direction: column;
  gap: ${theme.space[3]};
  outline: ${(props) => (props.$dropTarget ? `2px dashed rgba(139, 92, 246, 0.5)` : "none")};
  outline-offset: -6px;
  border-radius: ${theme.radius.lg};

  ${narrow} {
    padding: ${theme.space[3]};
    gap: ${theme.space[2]};
  }
`;

const DropIndicator = styled.div`
  height: 3px;
  margin: -${theme.space[2]} 0;
  border-radius: ${theme.radius.full};
  background: ${theme.colors.brand.primary};
`;

const DragPreview = styled.div`
  display: inline-flex;
  align-items: center;
  gap: ${theme.space[2]};
  background: var(--color-bg-elevated);
  border: 1px solid ${theme.colors.brand.primary};
  border-radius: ${theme.radius.base};
  padding: ${theme.space[2]} ${theme.space[4]};
  box-shadow: ${theme.shadows.lg};
  color: var(--color-text-primary);
  font-weight: ${theme.fontWeights.semibold};
  cursor: grabbing;
  max-width: 320px;
  white-space: nowrap;

  i {
    color: ${theme.colors.brand.primary};
  }
`;

const DragPreviewArtist = styled.span`
  color: var(--color-text-secondary);
  font-weight: ${theme.fontWeights.regular};
  overflow: hidden;
  text-overflow: ellipsis;
`;

const StickyFooter = styled.div`
  position: sticky;
  bottom: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${theme.space[3]};
  margin-top: ${theme.space[4]};
  padding: ${theme.space[3]} ${theme.space[4]};
  padding-bottom: calc(${theme.space[3]} + env(safe-area-inset-bottom, 0px));
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.lg};
  box-shadow: var(--shadow-lg);

  button {
    white-space: nowrap;
  }
`;

const StickyFooterStats = styled.div<{ $over?: boolean }>`
  white-space: nowrap;
  font-size: ${theme.fontSizes.bodySm};
  color: ${(p) => (p.$over ? theme.colors.semantic.warning : "var(--color-text-secondary)")};
  font-weight: ${theme.fontWeights.medium};
  font-variant-numeric: tabular-nums;
`;

const AddSongsButton = styled.button`
  background: ${theme.colors.brand.primary};
  border: none;
  color: white;
  min-height: 44px;
  padding: ${theme.space[2]} ${theme.space[4]};
  border-radius: ${theme.radius.base};
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.semibold};
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  white-space: nowrap;
`;


/*
 * Grid so that on narrow screens the badges and notes take the full row under
 * the heading instead of a thin column squeezed between the number and the
 * action buttons.
 */
const SetlistSongCard = styled.div<{ $isDragging?: boolean }>`
  background: ${(props) =>
    props.$isDragging ? 'var(--color-bg-elevated)' : 'var(--color-bg-primary)'};
  border: 1px solid ${(props) =>
    props.$isDragging ? theme.colors.brand.primary : 'var(--color-border)'};
  border-radius: ${theme.radius.base};
  padding: ${theme.space[4]};
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr) auto;
  grid-template-areas:
    "handle pos heading actions"
    ". . meta ."
    ". . notes .";
  align-items: start;
  column-gap: ${theme.space[3]};
  row-gap: ${theme.space[2]};
  transition: all ${theme.transitions.fast} ease;
  opacity: ${(props) => (props.$isDragging ? 0.9 : 1)};
  box-shadow: ${(props) => (props.$isDragging ? theme.shadows.lg : "none")};
  z-index: ${(props) => (props.$isDragging ? 10 : "auto")};

  &:hover {
    border-color: ${theme.colors.brand.primary};
  }

  ${narrow} {
    padding: ${theme.space[3]};
    column-gap: ${theme.space[2]};
    grid-template-areas:
      "handle pos heading actions"
      "handle meta meta meta"
      "handle notes notes notes";
    align-items: center;
  }
`;

const DragHandle = styled.button`
  grid-area: handle;
  background: transparent;
  border: none;
  color: var(--color-text-tertiary);
  width: 24px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: grab;
  transition: all ${theme.transitions.fast} ease;
  flex-shrink: 0;
  font-size: ${theme.fontSizes.bodyLg};
  padding: 0;
  /* Long-press drags on touch: no scrolling, text selection or callout. */
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;

  @media (pointer: coarse) {
    width: 36px;
    height: 44px;
  }

  &:hover {
    color: ${theme.colors.brand.primary};
  }

  &:active {
    cursor: grabbing;
    color: ${theme.colors.brand.primary};
  }
`;

/** Keeps a medley member's number aligned with rows that have a drag handle. */
const MemberHandleSpacer = styled.span`
  grid-area: handle;
  width: 24px;

  @media (pointer: coarse) {
    width: 36px;
  }
`;

const MedleyNameInput = styled.input`
  width: 100%;
  background: var(--color-bg-primary);
  border: 1px solid ${theme.colors.brand.primary};
  border-radius: ${theme.radius.base};
  color: var(--color-text-primary);
  padding: ${theme.space[1]} ${theme.space[2]};
  font-size: ${theme.fontSizes.body};
  font-weight: ${theme.fontWeights.semibold};
`;

const SongPosition = styled.div`
  grid-area: pos;
  background: ${theme.gradients.brandPrimary};
  color: white;
  width: 32px;
  height: 32px;
  border-radius: ${theme.radius.base};
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: ${theme.fontWeights.semibold};
  font-size: ${theme.fontSizes.body};
  flex-shrink: 0;
`;


const SongHeading = styled.div`
  grid-area: heading;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: ${theme.space[1]};
  align-self: center;
`;

const SongTitle = styled.div`
  font-size: ${theme.fontSizes.body};
  font-weight: ${theme.fontWeights.semibold};
  color: var(--color-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  /* Narrow: up to two lines rather than "Pies D…". */
  ${narrow} {
    white-space: normal;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow-wrap: anywhere;
    line-height: ${theme.lineHeights.tight};
  }
`;

const SongArtist = styled.div`
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const SongMetadata = styled.div`
  grid-area: meta;
  display: flex;
  flex-wrap: wrap;
  gap: ${theme.space[2]};
`;

const MetaBadge = styled.span`
  display: inline-flex;
  align-items: center;
  background: var(--color-bg-tertiary);
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  padding: ${theme.space[1]} ${theme.space[2]};
  border-radius: ${theme.radius.sm};
  font-size: ${theme.fontSizes.bodyXs};
  font-weight: ${theme.fontWeights.medium};
  white-space: nowrap;
`;

const NotesInput = styled.input`
  grid-area: notes;
  width: 100%;
  min-width: 0;
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border);
  color: var(--color-text-primary);
  padding: ${theme.space[2]} ${theme.space[3]};
  border-radius: ${theme.radius.sm};
  font-size: ${theme.fontSizes.bodySm};
  ${noIosZoom}
  transition: all ${theme.transitions.fast} ease;
  font-family: ${theme.fonts.sans};

  &::placeholder {
    color: var(--color-text-tertiary);
  }

  &:focus {
    outline: none;
    border-color: ${theme.colors.brand.primary};
    box-shadow: 0 0 0 3px rgba(139, 92, 246, 0.1);
  }
`;

const SongActions = styled.div`
  grid-area: actions;
  display: flex;
  gap: ${theme.space[2]};
  flex-shrink: 0;
`;


const ActionButton = styled.button<{ $variant?: "delete"; $wideOnly?: boolean }>`
  background: transparent;
  border: 1px solid var(--color-border);
  color: ${(props) =>
    props.$variant === "delete" ? theme.colors.semantic.error : 'var(--color-text-secondary)'};
  width: 32px;
  height: 32px;
  border-radius: ${theme.radius.base};
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all ${theme.transitions.fast} ease;
  flex-shrink: 0;

  &:hover:not(:disabled) {
    background: ${(props) =>
      props.$variant === "delete"
        ? theme.colors.semantic.errorBgDark
        : 'var(--color-bg-elevated)'};
    border-color: ${(props) =>
      props.$variant === "delete" ? theme.colors.semantic.error : theme.colors.brand.primary};
    color: ${(props) =>
      props.$variant === "delete" ? theme.colors.semantic.error : theme.colors.brand.primary};
  }

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  /* Same tap target as the ⋮ trigger (SetlistRowMenu). */
  @media (pointer: coarse) {
    width: 44px;
    height: 44px;
  }

  /* Narrow: Remove stays in the ⋮ menu; the row keeps room for the title. */
  ${narrow} {
    ${(props) => (props.$wideOnly ? "display: none;" : "")}
  }
`;


const EmptyState = styled.div`
  text-align: center;
  padding: ${theme.space[10]} ${theme.space[6]};
`;

const EmptyIcon = styled.div`
  font-size: ${theme.fontSizes.displayLg};
  color: var(--color-text-tertiary);
  margin-bottom: ${theme.space[4]};
  opacity: 0.5;
`;

const EmptyTitle = styled.h3`
  font-size: ${theme.fontSizes.h3};
  font-weight: ${theme.fontWeights.semibold};
  color: var(--color-text-primary);
  margin-bottom: ${theme.space[2]};
`;

const EmptyText = styled.p`
  font-size: ${theme.fontSizes.body};
  color: var(--color-text-secondary);
  margin: 0;
  line-height: ${theme.lineHeights.relaxed};
`;

const CandidatesButton = styled(SecondaryButton)`
  margin-top: ${theme.space[4]};
  display: inline-flex;
  align-items: center;
  gap: ${theme.space[2]};

  i {
    color: ${theme.colors.semantic.warning};
  }
`;

const LoadingContainer = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: ${theme.space[12]} 0;
  gap: ${theme.space[4]};
`;

const LoadingText = styled.p`
  font-size: ${theme.fontSizes.body};
  color: var(--color-text-secondary);
  margin: 0;
`;

const MessageCard = styled.div`
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.lg};
  padding: ${theme.space[12]};
  text-align: center;
  margin-top: ${theme.space[12]};
`;

const MessageIcon = styled.div`
  font-size: ${theme.fontSizes.displayLg};
  color: var(--color-text-tertiary);
  margin-bottom: ${theme.space[4]};
  opacity: 0.5;
`;

const MessageTitle = styled.h2`
  font-size: ${theme.fontSizes.h2};
  font-weight: ${theme.fontWeights.semibold};
  color: var(--color-text-primary);
  margin-bottom: ${theme.space[2]};
`;

const MessageText = styled.p`
  font-size: ${theme.fontSizes.body};
  color: var(--color-text-secondary);
  margin: 0;
  line-height: ${theme.lineHeights.relaxed};
`;

// Special item styles
const getItemTypeColor = (type: string) => {
  switch (type) {
    case "break":
      return theme.colors.semantic.warning;
    case "section":
      return theme.colors.brand.primary;
    case "note":
      return theme.colors.semantic.info;
    default:
      return 'var(--color-text-secondary)';
  }
};

const SpecialItemCard = styled.div<{ $isDragging?: boolean; $type: string }>`
  background: ${(props) =>
    props.$isDragging ? 'var(--color-bg-elevated)' : 'var(--color-bg-primary)'};
  border: 1px solid ${(props) =>
    props.$isDragging ? getItemTypeColor(props.$type) : 'var(--color-border)'};
  border-left: 3px solid ${(props) => getItemTypeColor(props.$type)};
  border-radius: ${theme.radius.base};
  padding: ${theme.space[3]} ${theme.space[4]};
  display: flex;
  align-items: center;
  gap: ${theme.space[3]};
  transition: all ${theme.transitions.fast} ease;
  opacity: ${(props) => (props.$isDragging ? 0.9 : 1)};
  box-shadow: ${(props) => (props.$isDragging ? theme.shadows.lg : "none")};
  z-index: ${(props) => (props.$isDragging ? 10 : "auto")};

  &:hover {
    border-color: ${(props) => getItemTypeColor(props.$type)};
  }
`;

const SpecialItemIcon = styled.div<{ $type: string }>`
  width: 32px;
  height: 32px;
  border-radius: ${theme.radius.base};
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: ${theme.fontSizes.bodyLg};
  flex-shrink: 0;
  background: ${(props) => {
    switch (props.$type) {
      case "break":
        return theme.colors.semantic.warningBgDark;
      case "section":
        return "rgba(139, 92, 246, 0.15)";
      case "note":
        return theme.colors.semantic.infoBgDark;
      default:
        return 'var(--color-bg-tertiary)';
    }
  }};
  color: ${(props) => getItemTypeColor(props.$type)};
`;

const SpecialItemContent = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: ${theme.space[1]};
`;

const SpecialItemType = styled.div`
  font-size: ${theme.fontSizes.bodyXs};
  color: var(--color-text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.5px;
  font-weight: ${theme.fontWeights.medium};
`;

const SpecialItemLabel = styled.div`
  font-size: ${theme.fontSizes.body};
  font-weight: ${theme.fontWeights.semibold};
  color: var(--color-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const SpecialItemDuration = styled.div`
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-secondary);
  display: flex;
  align-items: center;
  gap: ${theme.space[1]};

  i {
    font-size: ${theme.fontSizes.bodyXs};
  }
`;

/* Shrinks with an ellipsis instead of overflowing a narrow button. */
const ButtonLabel = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const AddItemBar = styled.div`
  padding: ${theme.space[3]} ${theme.space[4]};
  border-bottom: 1px solid var(--color-border);
  display: flex;
  flex-wrap: wrap;
  gap: ${theme.space[3]};
  align-items: center;

  /*
   * Narrow: one row. Add songs takes the room; Add item shows a short label
   * and Optimize only its icon (both keep the full name as aria-label).
   */
  ${narrow} {
    flex-wrap: nowrap;
    gap: ${theme.space[2]};
    padding: ${theme.space[3]};

    > ${AddSongsButton} {
      flex: 1;
      min-width: 0;
      justify-content: center;
      overflow: hidden;
      padding: ${theme.space[2]} ${theme.space[3]};
    }
  }
`;

const AddItemDropdownWrapper = styled.div`
  position: relative;
  flex: 1;
  min-width: 160px;

  ${narrow} {
    flex: none;
    min-width: 0;
  }
`;

const AddItemButton = styled.button`
  background: var(--color-bg-tertiary);
  border: 1px dashed var(--color-border);
  color: var(--color-text-secondary);
  padding: ${theme.space[2]} ${theme.space[4]};
  border-radius: ${theme.radius.base};
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.medium};
  cursor: pointer;
  transition: all ${theme.transitions.fast} ease;
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  width: 100%;
  justify-content: center;

  &:hover {
    background: var(--color-bg-elevated);
    border-color: ${theme.colors.brand.primary};
    color: ${theme.colors.brand.primary};
  }

  i:first-child {
    font-size: ${theme.fontSizes.body};
  }

  i:last-child {
    font-size: ${theme.fontSizes.bodyXs};
    margin-left: auto;
  }

  ${narrow} {
    min-height: 44px;
    padding: ${theme.space[2]} ${theme.space[3]};
    white-space: nowrap;
  }

  /* 320px phones: the chevron is the first thing to go. */
  @media (max-width: 359.98px) {
    i:last-child {
      display: none;
    }
  }
`;

const AddItemMenu = styled.div`
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.base};
  margin-top: ${theme.space[1]};
  overflow: hidden;
  z-index: 100;
  box-shadow: var(--shadow-lg);

  /* Narrow: the trigger is compact; open leftwards at a readable width. */
  ${narrow} {
    left: auto;
    min-width: 200px;
  }
`;

const AddItemMenuItem = styled.button`
  background: transparent;
  border: none;
  color: var(--color-text-primary);
  padding: ${theme.space[3]} ${theme.space[4]};
  font-size: ${theme.fontSizes.body};
  cursor: pointer;
  transition: all ${theme.transitions.fast} ease;
  display: flex;
  align-items: center;
  gap: ${theme.space[3]};
  width: 100%;
  text-align: left;

  &:hover {
    background: var(--color-bg-tertiary);
    color: ${theme.colors.brand.primary};
  }

  i {
    font-size: ${theme.fontSizes.bodyLg};
    width: 20px;
    text-align: center;
  }
`;

// AI Optimization Styles
const OptimizeButton = styled.button`
  background: linear-gradient(135deg, ${theme.colors.brand.primary}, #6366f1);
  border: none;
  color: white;
  padding: ${theme.space[2]} ${theme.space[4]};
  border-radius: ${theme.radius.base};
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.medium};
  cursor: pointer;
  transition: all ${theme.transitions.fast} ease;
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};

  i {
    font-size: ${theme.fontSizes.body};
  }

  &:hover:not(:disabled) {
    transform: translateY(-1px);
    box-shadow: 0 4px 12px rgba(139, 92, 246, 0.3);
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  ${narrow} {
    flex-shrink: 0;
    justify-content: center;
    width: 44px;
    height: 44px;
    padding: 0;
  }
`;

const OptimizingContainer = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: ${theme.space[10]} 0;
  gap: ${theme.space[4]};
`;

const OptimizingText = styled.p`
  font-size: ${theme.fontSizes.body};
  color: var(--color-text-secondary);
  margin: 0;
`;

const OptimizingSubtext = styled.p`
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-tertiary);
  margin: ${theme.space[2]} 0 0 0;
  font-style: italic;
`;

const SectionsInfoBanner = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[3]};
  background: rgba(139, 92, 246, 0.1);
  border: 1px solid rgba(139, 92, 246, 0.3);
  border-radius: ${theme.radius.base};
  padding: ${theme.space[3]} ${theme.space[4]};
  margin-bottom: ${theme.space[4]};
  color: ${theme.colors.brand.primary};
  font-size: ${theme.fontSizes.bodySm};

  i {
    font-size: ${theme.fontSizes.bodyLg};
  }
`;

const ErrorMessage = styled.div`
  background: ${theme.colors.semantic.errorBgDark};
  border: 1px solid ${theme.colors.semantic.error};
  border-radius: ${theme.radius.base};
  padding: ${theme.space[4]};
  color: ${theme.colors.semantic.error};
  display: flex;
  align-items: center;
  gap: ${theme.space[3]};

  i {
    font-size: ${theme.fontSizes.h3};
  }
`;

const OptimizationSection = styled.div`
  margin-bottom: ${theme.space[5]};

  &:last-child {
    margin-bottom: 0;
  }
`;

const OptimizationSectionTitle = styled.h4`
  font-size: ${theme.fontSizes.body};
  font-weight: ${theme.fontWeights.semibold};
  color: var(--color-text-primary);
  margin: 0 0 ${theme.space[3]} 0;
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};

  i {
    color: ${theme.colors.brand.primary};
  }
`;

const ReasoningText = styled.p`
  font-size: ${theme.fontSizes.body};
  color: var(--color-text-secondary);
  line-height: ${theme.lineHeights.relaxed};
  margin: 0;
  background: var(--color-bg-tertiary);
  padding: ${theme.space[4]};
  border-radius: ${theme.radius.base};
  border-left: 3px solid ${theme.colors.brand.primary};
`;

const ChangesList = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[3]};
`;

const ChangeItem = styled.div`
  display: flex;
  gap: ${theme.space[3]};
  padding: ${theme.space[3]};
  background: var(--color-bg-tertiary);
  border-radius: ${theme.radius.base};
`;

const ChangeIcon = styled.div`
  color: ${theme.colors.brand.primary};
  font-size: ${theme.fontSizes.bodyLg};
  flex-shrink: 0;
  margin-top: 2px;
`;

const ChangeContent = styled.div`
  flex: 1;
`;

const ChangeSongTitle = styled.div`
  font-weight: ${theme.fontWeights.semibold};
  color: var(--color-text-primary);
  margin-bottom: ${theme.space[1]};
`;

const ChangeMove = styled.div`
  font-size: ${theme.fontSizes.bodySm};
  color: ${theme.colors.brand.primary};
  margin-bottom: ${theme.space[1]};
`;

const ChangeReason = styled.div`
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-secondary);
`;

const NewOrderList = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[2]};
  max-height: 300px;
  overflow-y: auto;
`;

const NewOrderItem = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[3]};
  padding: ${theme.space[2]} ${theme.space[3]};
  background: var(--color-bg-primary);
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.sm};
`;

const NewOrderPosition = styled.div`
  background: ${theme.gradients.brandPrimary};
  color: white;
  width: 28px;
  height: 28px;
  border-radius: ${theme.radius.sm};
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: ${theme.fontWeights.semibold};
  font-size: ${theme.fontSizes.bodySm};
  flex-shrink: 0;
`;

const NewOrderSong = styled.div`
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-primary);

  span {
    color: var(--color-text-secondary);
  }
`;

export default SetlistEditor;

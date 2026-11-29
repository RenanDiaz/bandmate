import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Modal, ModalBody, ModalFooter, ModalHeader, Spinner } from "reactstrap";
import styled from "styled-components";
import { theme } from "../../theme";
import { PrimaryButton, SecondaryButton } from "../ui/buttons";
import { useToast } from "../../context/useToast";
import type { Band } from "../../services/bandsService";
import {
  createSongs,
  getSongsByIds,
  getSongsForBands,
  type Song,
  type SongMatchRow,
} from "../../services/songsService";
import { isPermissionDenied } from "../../services/permissionError";
import { findDuplicateSong } from "../../utils/songMatch";
import { normalizeForMatch } from "../../utils/sheetMusicNames";
import { songCopyInput } from "../../utils/songCopy";
import { Select } from "../ui/Select";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** The band the songs are copied into (the selected band). */
  targetBand: Pick<Band, "id" | "name">;
  /** The user's other bands, any role. */
  sourceBands: Pick<Band, "id" | "name">[];
  /** The target band's songs, to mark the ones already there. */
  targetSongs: Pick<Song, "id" | "title" | "artist">[];
  /** Called after a successful copy. */
  onCopied: () => void;
}

type SourceRead = { bandId: number; rows: SongMatchRow[] } | { bandId: number; error: true };

/**
 * Copy many songs from another of the user's bands at once
 * (docs/specs/copy-songs-between-bands.md, Phase 2): pick a band, check songs,
 * one insert. Songs already in the target are marked and start unchecked.
 */
export function CopySongsFromBandModal({ isOpen, onClose, targetBand, sourceBands, targetSongs, onCopied }: Props) {
  const { t } = useTranslation();
  const toast = useToast();
  const sortedSources = useMemo(
    () => [...sourceBands].sort((a, b) => a.name.localeCompare(b.name)),
    [sourceBands]
  );
  const [pickedSourceId, setPickedSourceId] = useState<number | null>(null);
  const sourceId = sortedSources.some((band) => band.id === pickedSourceId)
    ? pickedSourceId
    : (sortedSources[0]?.id ?? null);
  const [read, setRead] = useState<SourceRead | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOpen || sourceId === null) return;
    let cancelled = false;
    getSongsForBands([sourceId])
      .then((rows) => {
        if (!cancelled) setRead({ bandId: sourceId, rows });
      })
      .catch(() => {
        if (!cancelled) setRead({ bandId: sourceId, error: true });
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, sourceId, reloadToken]);

  const current = read?.bandId === sourceId ? read : null;
  const loadFailed = current !== null && "error" in current;
  const sourceRows = current && "rows" in current ? current.rows : null;

  // Every row once per load, sorted by title (leading "¿", accents and case
  // ignored), with its "already here" mark.
  const rows = useMemo(
    () =>
      (sourceRows ?? [])
        .map((song) => ({
          song,
          sortKey: normalizeForMatch(song.title),
          alreadyHere: findDuplicateSong(song.title, song.artist, targetSongs) !== null,
        }))
        .sort((a, b) => a.sortKey.localeCompare(b.sortKey)),
    [sourceRows, targetSongs]
  );
  const visibleRows = useMemo(() => {
    const needle = normalizeForMatch(query);
    if (!needle) return rows;
    return rows.filter(({ song }) => normalizeForMatch(`${song.title} ${song.artist ?? ""}`).includes(needle));
  }, [rows, query]);

  const selectable = visibleRows.filter((row) => !row.alreadyHere).map((row) => row.song.id);
  const allSelected = selectable.length > 0 && selectable.every((id) => selected.has(id));
  const count = selected.size;

  const reset = () => {
    setPickedSourceId(null);
    setRead(null);
    setQuery("");
    setSelected(new Set());
  };

  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const toggleAll = (on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of selectable) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const copy = async () => {
    if (count === 0 || busy) return;
    setBusy(true);
    try {
      const full = await getSongsByIds([...selected]);
      if (full.length === 0) throw new Error("Selected songs not found");
      const inputs = full
        .sort((a, b) => normalizeForMatch(a.title).localeCompare(normalizeForMatch(b.title)))
        .map((song) => songCopyInput(song, targetBand.id));
      const created = await createSongs(inputs);
      toast.success(t("songs.copyFromBand.copied", { count: created.length || inputs.length }));
      setBusy(false);
      reset();
      onCopied();
      onClose();
    } catch (error) {
      console.error("Failed to copy songs:", error);
      toast.error(isPermissionDenied(error) ? t("common.noPermission") : t("songs.copyFromBand.copyError"));
      setBusy(false);
    }
  };

  return (
    <Modal isOpen={isOpen} toggle={close} size="lg" backdrop={busy ? "static" : true} keyboard={!busy}>
      <ModalHeader toggle={busy ? undefined : close}>{t("songs.copyFromBand.title")}</ModalHeader>
      <ModalBody>
        <Intro>{t("songs.copyFromBand.intro", { band: targetBand.name })}</Intro>

        <Controls>
          <Field>
            <FieldLabel htmlFor="copySourceBand">{t("songs.copyFromBand.sourceLabel")}</FieldLabel>
            <Select
              id="copySourceBand"
              value={sourceId ?? ""}
              disabled={busy}
              onChange={(e) => {
                setPickedSourceId(Number(e.target.value));
                setSelected(new Set());
              }}
            >
              {sortedSources.map((band) => (
                <option key={band.id} value={band.id}>
                  {band.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field $grow>
            <FieldLabel htmlFor="copySearch">{t("common.search")}</FieldLabel>
            <SearchInput
              id="copySearch"
              type="search"
              value={query}
              placeholder={t("songs.copyFromBand.searchPlaceholder")}
              disabled={busy}
              onChange={(e) => setQuery(e.target.value)}
            />
          </Field>
        </Controls>

        {loadFailed ? (
          <ErrorLine role="alert">
            <i className="bi bi-exclamation-triangle" aria-hidden="true" /> {t("songs.copyFromBand.loadError")}{" "}
            <LinkButton type="button" onClick={() => setReloadToken((n) => n + 1)}>
              {t("common.retry")}
            </LinkButton>
          </ErrorLine>
        ) : sourceRows === null ? (
          <Loading>
            <Spinner size="sm" /> {t("common.loading")}
          </Loading>
        ) : rows.length === 0 ? (
          <Empty>{t("songs.copyFromBand.empty")}</Empty>
        ) : (
          <>
            <ListHeader>
              <CheckLabel>
                <input
                  type="checkbox"
                  checked={allSelected}
                  disabled={busy || selectable.length === 0}
                  onChange={(e) => toggleAll(e.target.checked)}
                />
                {t("songs.copyFromBand.selectAll")}
              </CheckLabel>
              <span>{t("songs.copyFromBand.selectedCount", { count })}</span>
            </ListHeader>
            {visibleRows.length === 0 ? (
              <Empty>{t("songs.copyFromBand.noResults")}</Empty>
            ) : (
              <List>
                {visibleRows.map(({ song, alreadyHere }) => (
                  <Row key={song.id}>
                    <CheckLabel>
                      <input
                        type="checkbox"
                        checked={selected.has(song.id)}
                        disabled={busy}
                        onChange={(e) => toggle(song.id, e.target.checked)}
                      />
                      <RowText>
                        <RowTitle>{song.artist ? `${song.title} — ${song.artist}` : song.title}</RowTitle>
                        {(song.key || song.tempo) && (
                          <RowMeta>
                            {[song.key, song.tempo ? t("songs.copy.bpm", { tempo: song.tempo }) : null]
                              .filter(Boolean)
                              .join(" · ")}
                          </RowMeta>
                        )}
                      </RowText>
                    </CheckLabel>
                    {alreadyHere && <AlreadyHere>{t("songs.copyFromBand.alreadyHere")}</AlreadyHere>}
                  </Row>
                ))}
              </List>
            )}
          </>
        )}
      </ModalBody>
      <ModalFooter>
        <SecondaryButton type="button" onClick={close} disabled={busy}>
          {t("common.cancel")}
        </SecondaryButton>
        <PrimaryButton type="button" onClick={copy} disabled={busy || count === 0}>
          {busy ? (
            <>
              <Spinner size="sm" /> {t("songs.copyFromBand.copying")}
            </>
          ) : (
            <>
              <i className="bi bi-files" aria-hidden="true" />{" "}
              {count === 0 ? t("songs.copyFromBand.copyNone") : t("songs.copyFromBand.copy", { count })}
            </>
          )}
        </PrimaryButton>
      </ModalFooter>
    </Modal>
  );
}

const Intro = styled.p`
  color: var(--color-text-secondary);
  font-size: ${theme.fontSizes.bodySm};
  margin-bottom: ${theme.space[3]};
`;

const Controls = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${theme.space[3]};
  margin-bottom: ${theme.space[3]};
`;

const Field = styled.div<{ $grow?: boolean }>`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[1]};
  flex: ${({ $grow }) => ($grow ? "1 1 220px" : "0 1 220px")};
  min-width: 0;
`;

const FieldLabel = styled.label`
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.medium};
  color: var(--color-text-primary);
`;

const fieldStyles = `
  width: 100%;
  background: var(--color-bg-primary);
  border: 1px solid var(--color-border);
  color: var(--color-text-primary);
  min-height: 48px;
  padding: ${theme.space[3]} ${theme.space[4]};
  border-radius: ${theme.radius.base};
  font-size: ${theme.fontSizes.body};

  &:focus {
    outline: none;
    border-color: ${theme.colors.brand.primary};
  }

  &:disabled {
    opacity: 0.6;
  }
`;

const SearchInput = styled.input`
  ${fieldStyles}
`;

const ListHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${theme.space[2]};
  padding: ${theme.space[2]} 0;
  border-bottom: 1px solid var(--color-border);
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-secondary);
`;

const List = styled.ul`
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 50vh;
  overflow-y: auto;
`;

const Row = styled.li`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${theme.space[3]};
  padding: ${theme.space[2]} 0;
  border-bottom: 1px solid var(--color-border);
`;

const CheckLabel = styled.label`
  display: flex;
  align-items: center;
  gap: ${theme.space[3]};
  margin: 0;
  cursor: pointer;
  min-width: 0;

  input {
    flex-shrink: 0;
    width: 18px;
    height: 18px;
    accent-color: ${theme.colors.brand.primary};
  }
`;

const RowText = styled.span`
  display: flex;
  flex-direction: column;
  min-width: 0;
`;

const RowTitle = styled.span`
  color: var(--color-text-primary);
  overflow-wrap: anywhere;
`;

const RowMeta = styled.span`
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-tertiary);
`;

const AlreadyHere = styled.span`
  flex-shrink: 0;
  font-size: ${theme.fontSizes.bodyXs};
  color: ${theme.colors.semantic.warning};
  border: 1px solid ${theme.colors.semantic.warning};
  border-radius: ${theme.radius.full};
  padding: 2px ${theme.space[2]};
`;

const Loading = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  color: var(--color-text-secondary);
  padding: ${theme.space[3]} 0;
`;

const Empty = styled.p`
  color: var(--color-text-secondary);
  padding: ${theme.space[3]} 0;
  margin: 0;
`;

const ErrorLine = styled.div`
  font-size: ${theme.fontSizes.bodySm};
  color: ${theme.colors.semantic.error};
  padding: ${theme.space[3]} 0;
`;

const LinkButton = styled.button`
  background: none;
  border: none;
  padding: 0;
  color: ${theme.colors.brand.primary};
  text-decoration: underline;
  cursor: pointer;
`;

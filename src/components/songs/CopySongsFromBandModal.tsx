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
import {
  copySheetMusicToSong,
  getSheetMusicSummary,
  type SheetMusicSummary,
} from "../../services/songSheetMusicService";
import { findDuplicateSong } from "../../utils/songMatch";
import { normalizeForMatch } from "../../utils/sheetMusicNames";
import { pairCopies, songCopyInput } from "../../utils/songCopy";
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
 * With "Also copy their sheet music" (Phase 4, §2.16) each new song then gets
 * its source's PDFs, one song at a time.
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
  // PDF counts of the source band's songs; a failed read only hides the option.
  const [summary, setSummary] = useState<{ bandId: number; bySong: SheetMusicSummary } | null>(null);
  const [copyPdfs, setCopyPdfs] = useState(true);
  const [pdfProgress, setPdfProgress] = useState<{ done: number; total: number } | null>(null);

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

  useEffect(() => {
    if (!isOpen || sourceId === null) return;
    let cancelled = false;
    getSheetMusicSummary(sourceId)
      .then((bySong) => {
        if (!cancelled) setSummary({ bandId: sourceId, bySong });
      })
      .catch((error) => {
        console.warn("Could not load that band's sheet music:", error);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, sourceId, reloadToken]);
  const pdfCounts = summary?.bandId === sourceId ? summary.bySong : null;
  const pdfsOf = (songId: string) => pdfCounts?.get(songId)?.count ?? 0;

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
  const selectedPdfs = [...selected].reduce((sum, id) => sum + pdfsOf(id), 0);

  const reset = () => {
    setPickedSourceId(null);
    setRead(null);
    setQuery("");
    setSelected(new Set());
    setSummary(null);
    setCopyPdfs(true);
    setPdfProgress(null);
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

  /** The PDFs of each copied song that has some, one song at a time; never throws. */
  const copySheetMusicOf = async (sources: Song[], created: Song[]) => {
    const withPdfs = sources.filter((song) => pdfsOf(song.id) > 0);
    const pairs = pairCopies(sources, created).filter(([source]) => pdfsOf(source.id) > 0);
    const paired = new Set(pairs.map(([source]) => source.id));
    let copied = 0;
    // A source whose new row didn't come back can't get its PDFs.
    let failed = withPdfs.filter((song) => !paired.has(song.id)).reduce((sum, song) => sum + pdfsOf(song.id), 0);
    setPdfProgress({ done: 0, total: pairs.length });
    for (const [index, [source, copy]] of pairs.entries()) {
      try {
        const result = await copySheetMusicToSong(source.id, { songId: copy.id, bandId: targetBand.id });
        copied += result.copied;
        failed += result.failed;
      } catch (error) {
        console.error("Failed to copy sheet music:", error);
        failed += pdfsOf(source.id);
      }
      setPdfProgress({ done: index + 1, total: pairs.length });
    }
    return { copied, failed };
  };

  const copy = async () => {
    if (count === 0 || busy) return;
    setBusy(true);
    try {
      const full = await getSongsByIds([...selected]);
      if (full.length === 0) throw new Error("Selected songs not found");
      const sources = [...full].sort((a, b) => normalizeForMatch(a.title).localeCompare(normalizeForMatch(b.title)));
      const inputs = sources.map((song) => songCopyInput(song, targetBand.id));
      const created = await createSongs(inputs);
      const songsText = t("songs.copyFromBand.copied", { count: created.length || inputs.length });
      const withPdfs = copyPdfs ? sources.filter((song) => pdfsOf(song.id) > 0) : [];
      if (withPdfs.length === 0) {
        toast.success(songsText);
      } else {
        const { copied, failed } = await copySheetMusicOf(sources, created);
        if (failed > 0) {
          toast.warning(t("songs.copyFromBand.pdfsPartial", { songs: songsText, failed, total: copied + failed }));
        } else if (copied > 0) {
          toast.success(
            t("songs.copyFromBand.copiedWithPdfs", {
              count: created.length || inputs.length,
              pdfs: t("songs.copy.pdfCount", { count: copied }),
            })
          );
        } else {
          toast.success(songsText);
        }
      }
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
                        {(song.key || song.tempo || pdfsOf(song.id) > 0) && (
                          <RowMeta>
                            {[
                              song.key,
                              song.tempo ? t("songs.copy.bpm", { tempo: song.tempo }) : null,
                              pdfsOf(song.id) > 0 ? t("songs.copy.pdfCount", { count: pdfsOf(song.id) }) : null,
                            ]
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
        {selectedPdfs > 0 && (
          <PdfOption>
            <input
              type="checkbox"
              checked={copyPdfs}
              disabled={busy}
              onChange={(e) => setCopyPdfs(e.target.checked)}
            />
            <i className="bi bi-file-earmark-music" aria-hidden="true" />
            {t("songs.copyFromBand.alsoCopySheetMusic", { count: selectedPdfs })}
          </PdfOption>
        )}
        <SecondaryButton type="button" onClick={close} disabled={busy}>
          {t("common.cancel")}
        </SecondaryButton>
        <PrimaryButton type="button" onClick={copy} disabled={busy || count === 0}>
          {busy ? (
            <>
              <Spinner size="sm" />{" "}
              {pdfProgress
                ? t("songs.copyFromBand.copyingSheetMusic", { done: pdfProgress.done, total: pdfProgress.total })
                : t("songs.copyFromBand.copying")}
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

const PdfOption = styled.label`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  /* Its own line, so Cancel and Copy stay together on a phone. */
  flex: 1 0 100%;
  margin: 0 0 ${theme.space[1]};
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

import type { FC } from "react";
import { useEffect, useState, useRef } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { Spinner } from "reactstrap";
import styled from "styled-components";
import { theme } from "../theme";
import { getSetlist, isSongItem, isBreakItem, isSectionItem } from "../services/setlistsService";
import type { SetlistSongItem } from "../services/setlistsService";
import { groupSetlistItems, medleyDuration, medleyMemberTitles } from "../utils/setlistGroups";
import type { Setlist, SetlistItem } from "../services/setlistsService";
import { getBandSongs } from "../services/songsService";
import type { Song } from "../services/songsService";
import { SEO } from "./SEO";
import { useTranslation } from "react-i18next";

const PrintableSetlist: FC = () => {
  const { setlistId } = useParams<{ setlistId: string }>();
  const navigate = useNavigate();
  const printRef = useRef<HTMLDivElement>(null);
  const { t } = useTranslation();

  const [setlist, setSetlist] = useState<Setlist | null>(null);
  const [setlistItems, setSetlistItems] = useState<SetlistItem[]>([]);
  const [allSongs, setAllSongs] = useState<Song[]>([]);
  const [loading, setLoading] = useState(true);

  // Helper to get song by ID
  const getSongById = (songId: string): Song | undefined => {
    return allSongs.find((s) => s.id === songId);
  };

  useEffect(() => {
    if (!setlistId) return;

    const loadData = async () => {
      setLoading(true);
      try {
        const setlistData = await getSetlist(setlistId);
        setSetlist(setlistData);

        const songsData = await getBandSongs(setlistData.band_id);
        setAllSongs(songsData);

        // Load all items in order
        const orderedItems = [...(setlistData.songs || [])].sort((a, b) => a.position - b.position);
        setSetlistItems(orderedItems);
      } catch (error) {
        console.error("Failed to load setlist:", error);
        navigate("/setlists");
      }
      setLoading(false);
    };

    loadData();
  }, [setlistId, navigate]);

  const handlePrint = () => {
    window.print();
  };

  const handleBack = () => {
    navigate(`/setlists/${setlistId}`);
  };

  const formatDuration = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  const calculateTotalDuration = (): number => {
    return setlistItems
      .filter(isSongItem)
      .map((item) => getSongById(item.song_id))
      .filter((song): song is Song => song !== undefined)
      .reduce((total, song) => total + (song.duration || 0), 0);
  };

  const getSetlistSongNotes = (songId: string): string | undefined => {
    if (!setlist) return undefined;
    const setlistSong = setlist.songs
      .filter(isSongItem)
      .find((s) => s.song_id === songId);
    return setlistSong?.notes;
  };

  // Get only song items for count
  const songItems = setlistItems.filter(isSongItem);

  if (loading) {
    return (
      <LoadingContainer>
        <Spinner color="primary" style={{ width: "3rem", height: "3rem" }} />
        <LoadingText>Loading setlist...</LoadingText>
      </LoadingContainer>
    );
  }

  if (!setlist) {
    return null;
  }

  const totalDuration = calculateTotalDuration();

  return (
    <PageWrapper>
      <SEO
        title={`${setlist.name} - Print`}
        description={`Printable setlist for ${setlist.name}. ${songItems.length} songs with a total duration of ${Math.floor(totalDuration / 60)} minutes.`}
      />
      {/* Screen-only controls */}
      <ControlBar className="no-print">
        <BackButton onClick={handleBack}>
          <i className="bi bi-arrow-left"></i>
          Back to Setlist
        </BackButton>
        <PrintButton onClick={handlePrint}>
          <i className="bi bi-printer"></i>
          Print Setlist
        </PrintButton>
      </ControlBar>

      {/* Printable content */}
      <PrintContainer ref={printRef}>
        <PrintHeader>
          <SetlistName>{setlist.name}</SetlistName>
          {setlist.description && (
            <SetlistDescription>{setlist.description}</SetlistDescription>
          )}
          <MetaRow>
            <MetaItem>
              <MetaLabel>Songs:</MetaLabel> {songItems.length}
            </MetaItem>
            {totalDuration > 0 && (
              <MetaItem>
                <MetaLabel>Duration:</MetaLabel> {formatDuration(totalDuration)}
              </MetaItem>
            )}
          </MetaRow>
        </PrintHeader>

        <SongsTable>
          <thead>
            <tr>
              <TableHeader className="num">#</TableHeader>
              <TableHeader className="title">Song</TableHeader>
              <TableHeader className="artist">Artist</TableHeader>
              <TableHeader className="key">Key</TableHeader>
              <TableHeader className="tempo">BPM</TableHeader>
              <TableHeader className="duration">Time</TableHeader>
            </tr>
          </thead>
          <tbody>
            {(() => {
              let songNumber = 0;
              const songsById = new Map(
                setlistItems
                  .filter(isSongItem)
                  .map((item) => getSongById(item.song_id))
                  .filter((song): song is NonNullable<typeof song> => Boolean(song))
                  .map((song) => [song.id, song])
              );
              // One row per medley, like the text export's stage layout (setlist-medleys §3.3).
              return groupSetlistItems(setlistItems).map((group) => {
                if (group.kind === "medley") {
                  const titles = medleyMemberTitles(group, songsById);
                  if (!titles) return null;
                  songNumber++;
                  const seconds = medleyDuration(group.members, songsById);
                  const memberNotes = group.members
                    .map((member: SetlistSongItem) => ({ title: songsById.get(member.song_id)?.title, notes: member.notes?.trim() }))
                    .filter((note) => note.title && note.notes);
                  return (
                    <TableRow key={`medley-${group.id}`} $hasNotes={memberNotes.length > 0}>
                      <TableCell className="num">{songNumber}</TableCell>
                      <TableCell className="title">
                        <SongTitle>
                          {group.label
                            ? t("setlists.medley.named", { label: group.label })
                            : `${titles} ${t("setlists.medley.unnamedSuffix")}`}
                        </SongTitle>
                        {group.label && <MedleyMembers>{titles}</MedleyMembers>}
                        {memberNotes.map((note) => (
                          <SongNotes key={note.title}>
                            {note.title}: {note.notes}
                          </SongNotes>
                        ))}
                      </TableCell>
                      <TableCell className="artist">-</TableCell>
                      <TableCell className="key">-</TableCell>
                      <TableCell className="tempo">-</TableCell>
                      <TableCell className="duration">{seconds > 0 ? formatDuration(seconds) : "-"}</TableCell>
                    </TableRow>
                  );
                }
                const { item, index } = group;
                if (isSongItem(item)) {
                  const song = getSongById(item.song_id);
                  if (!song) return null;
                  songNumber++;
                  const notes = getSetlistSongNotes(song.id);
                  return (
                    <TableRow key={`song-${item.song_id}`} $hasNotes={!!notes}>
                      <TableCell className="num">{songNumber}</TableCell>
                      <TableCell className="title">
                        <SongTitle>
                          {song.title}
                          {item.live && <LiveMark> {t(`setlists.liveMark.${item.live.kind}Suffix`)}</LiveMark>}
                        </SongTitle>
                        {notes && <SongNotes>{notes}</SongNotes>}
                      </TableCell>
                      <TableCell className="artist">{song.artist || "-"}</TableCell>
                      <TableCell className="key">{song.key || "-"}</TableCell>
                      <TableCell className="tempo">{song.tempo || "-"}</TableCell>
                      <TableCell className="duration">
                        {song.duration ? formatDuration(song.duration) : "-"}
                      </TableCell>
                    </TableRow>
                  );
                } else {
                  // Special item (break, section, note)
                  const typeLabel = isBreakItem(item)
                    ? t("setlists.items.break")
                    : isSectionItem(item)
                    ? t("setlists.items.section")
                    : t("setlists.items.note");
                  return (
                    <SpecialItemRow key={`special-${index}`} $type={item.type}>
                      <SpecialItemCell colSpan={6}>
                        <SpecialItemContent>
                          <SpecialItemType>{typeLabel}:</SpecialItemType>
                          <SpecialItemLabel>{item.label}</SpecialItemLabel>
                          {isBreakItem(item) && item.duration && (
                            <SpecialItemDuration>({item.duration} min)</SpecialItemDuration>
                          )}
                        </SpecialItemContent>
                      </SpecialItemCell>
                    </SpecialItemRow>
                  );
                }
              });
            })()}
          </tbody>
          <tfoot>
            <TableRow>
              <TableFooter colSpan={5} className="total-label">Total Duration:</TableFooter>
              <TableFooter className="total-value">
                {totalDuration > 0 ? formatDuration(totalDuration) : "-"}
              </TableFooter>
            </TableRow>
          </tfoot>
        </SongsTable>

        <PrintFooter>
          <FooterText>Generated by Bandmate</FooterText>
          <FooterText>{new Date().toLocaleDateString()}</FooterText>
        </PrintFooter>
      </PrintContainer>
    </PageWrapper>
  );
};

// Styled Components

const PageWrapper = styled.div`
  min-height: 100vh;
  background: var(--color-bg-primary);

  @media print {
    background: white;
    min-height: auto;
  }
`;

const ControlBar = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: ${theme.space[4]} ${theme.space[6]};
  background: var(--color-bg-secondary);
  border-bottom: 1px solid var(--color-border);
  position: sticky;
  top: 0;
  z-index: 100;

  @media print {
    display: none !important;
  }
`;

const BackButton = styled.button`
  background: transparent;
  border: 1px solid var(--color-border);
  color: var(--color-text-secondary);
  padding: ${theme.space[2]} ${theme.space[4]};
  border-radius: ${theme.radius.base};
  font-size: ${theme.fontSizes.body};
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  transition: all ${theme.transitions.fast} ease;

  &:hover {
    border-color: ${theme.colors.brand.primary};
    color: ${theme.colors.brand.primary};
  }
`;

const PrintButton = styled.button`
  background: ${theme.colors.brand.primary};
  border: none;
  color: white;
  padding: ${theme.space[2]} ${theme.space[5]};
  border-radius: ${theme.radius.base};
  font-size: ${theme.fontSizes.body};
  font-weight: ${theme.fontWeights.semibold};
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  transition: all ${theme.transitions.fast} ease;

  &:hover {
    background: ${theme.colors.brand.primaryHover};
    transform: translateY(-1px);
  }
`;

const LoadingContainer = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 400px;
  gap: ${theme.space[4]};
`;

const LoadingText = styled.p`
  font-size: ${theme.fontSizes.body};
  color: var(--color-text-secondary);
  margin: 0;
`;

const PrintContainer = styled.div`
  max-width: 800px;
  margin: 0 auto;
  padding: ${theme.space[8]};
  background: white;
  color: black;
  min-height: var(--app-page-min-height);

  @media print {
    max-width: 100%;
    padding: 0;
    margin: 0;
    min-height: auto;
  }
`;

const PrintHeader = styled.div`
  border-bottom: 2px solid #333;
  padding-bottom: ${theme.space[4]};
  margin-bottom: ${theme.space[6]};

  @media print {
    padding-bottom: 12pt;
    margin-bottom: 18pt;
  }
`;

const SetlistName = styled.h1`
  font-size: 28px;
  font-weight: 700;
  color: black;
  margin: 0 0 ${theme.space[2]} 0;

  @media print {
    font-size: 24pt;
    margin-bottom: 6pt;
  }
`;

const SetlistDescription = styled.p`
  font-size: 14px;
  color: #555;
  margin: 0 0 ${theme.space[4]} 0;
  line-height: 1.5;

  @media print {
    font-size: 11pt;
    margin-bottom: 12pt;
  }
`;

const MetaRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${theme.space[4]};

  @media print {
    gap: 16pt;
  }
`;

const MetaItem = styled.span`
  font-size: 13px;
  color: #333;

  @media print {
    font-size: 10pt;
  }
`;

const MetaLabel = styled.span`
  font-weight: 600;
`;

const SongsTable = styled.table`
  width: 100%;
  border-collapse: collapse;
  margin-bottom: ${theme.space[6]};

  @media print {
    margin-bottom: 18pt;
  }
`;

const TableHeader = styled.th`
  text-align: left;
  padding: ${theme.space[3]} ${theme.space[2]};
  border-bottom: 2px solid #333;
  font-size: 12px;
  font-weight: 700;
  color: #333;
  text-transform: uppercase;
  letter-spacing: 0.5px;

  &.num {
    width: 40px;
    text-align: center;
  }

  &.title {
    width: auto;
  }

  &.artist {
    width: 150px;
  }

  &.key {
    width: 60px;
    text-align: center;
  }

  &.tempo {
    width: 60px;
    text-align: center;
  }

  &.duration {
    width: 70px;
    text-align: right;
  }

  @media print {
    font-size: 9pt;
    padding: 8pt 4pt;

    &.artist {
      width: 120px;
    }
  }

  @media (max-width: ${theme.breakpoints.md}) {
    &.artist,
    &.tempo {
      display: none;
    }
  }
`;

const TableRow = styled.tr<{ $hasNotes?: boolean }>`
  border-bottom: 1px solid #ddd;

  &:nth-child(even) {
    background: #f9f9f9;
  }

  &:last-child {
    border-bottom: none;
  }

  @media print {
    page-break-inside: avoid;

    &:nth-child(even) {
      background: #f5f5f5;
    }
  }
`;

const TableCell = styled.td`
  padding: ${theme.space[3]} ${theme.space[2]};
  font-size: 14px;
  color: #333;
  vertical-align: top;

  &.num {
    text-align: center;
    font-weight: 600;
    color: #666;
  }

  &.key,
  &.tempo {
    text-align: center;
  }

  &.duration {
    text-align: right;
    font-family: "JetBrains Mono", monospace;
  }

  @media print {
    font-size: 10pt;
    padding: 6pt 4pt;
  }

  @media (max-width: ${theme.breakpoints.md}) {
    &.artist,
    &.tempo {
      display: none;
    }
  }
`;

const SongTitle = styled.div`
  font-weight: 600;
  color: black;
`;

// Added on stage by Play next: "(encore)" / "(added live)", like the text export.
const LiveMark = styled.span`
  font-weight: 400;
  font-style: italic;
  color: #444;
`;

const MedleyMembers = styled.div`
  font-size: 12px;
  color: #444;
  margin-top: 2px;

  @media print {
    font-size: 9pt;
  }
`;

const SongNotes = styled.div`
  font-size: 12px;
  color: #666;
  font-style: italic;
  margin-top: 4px;
  padding-left: 8px;
  border-left: 2px solid #ddd;

  @media print {
    font-size: 9pt;
  }
`;

const TableFooter = styled.td`
  padding: ${theme.space[3]} ${theme.space[2]};
  font-size: 14px;
  font-weight: 700;
  border-top: 2px solid #333;

  &.total-label {
    text-align: right;
  }

  &.total-value {
    text-align: right;
    font-family: "JetBrains Mono", monospace;
  }

  @media print {
    font-size: 10pt;
    padding: 8pt 4pt;
  }
`;

const PrintFooter = styled.div`
  display: flex;
  justify-content: space-between;
  padding-top: ${theme.space[4]};
  border-top: 1px solid #ddd;
  margin-top: auto;

  @media print {
    padding-top: 12pt;
    margin-top: 24pt;
    position: fixed;
    bottom: 0;
    left: 0;
    right: 0;
    padding-left: 20pt;
    padding-right: 20pt;
    background: white;
  }
`;

const FooterText = styled.span`
  font-size: 11px;
  color: #888;

  @media print {
    font-size: 8pt;
  }
`;

// Special item row styles for print
const SpecialItemRow = styled.tr<{ $type: string }>`
  background: ${(props) => {
    switch (props.$type) {
      case "break":
        return "#fff7ed";
      case "section":
        return "#eff6ff";
      case "note":
        return "#f0fdf4";
      default:
        return "#f5f5f5";
    }
  }};
  border-bottom: 1px solid #ddd;

  @media print {
    background: ${(props) => {
      switch (props.$type) {
        case "break":
          return "#fff7ed";
        case "section":
          return "#eff6ff";
        case "note":
          return "#f0fdf4";
        default:
          return "#f5f5f5";
      }
    }};
    page-break-inside: avoid;
  }
`;

const SpecialItemCell = styled.td`
  padding: ${theme.space[3]} ${theme.space[2]};

  @media print {
    padding: 8pt 4pt;
  }
`;

const SpecialItemContent = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[3]};
  justify-content: center;

  @media print {
    gap: 8pt;
  }
`;

const SpecialItemType = styled.span`
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: #666;

  @media print {
    font-size: 9pt;
  }
`;

const SpecialItemLabel = styled.span`
  font-size: 14px;
  font-weight: 600;
  color: #333;

  @media print {
    font-size: 10pt;
  }
`;

const SpecialItemDuration = styled.span`
  font-size: 12px;
  color: #888;
  font-style: italic;

  @media print {
    font-size: 9pt;
  }
`;

export default PrintableSetlist;

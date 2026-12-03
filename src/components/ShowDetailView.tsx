import type { FC } from "react";
import { useEffect, useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Container, Spinner, Button } from "reactstrap";
import styled from "styled-components";
import { theme } from "../theme";
import { getShow, deleteShow, markShowCompleted, markShowCancelled, reopenShow, updateShow } from "../services/showsService";
import { getLocalToday } from "../lib/dateUtils";
import { isClosable, isOpenStatus, isToConfirm } from "../utils/eventStatus";
import type { Show } from "../services/showsService";
import { getSetlist, getBandSetlists, isSongItem } from "../services/setlistsService";
import type { Setlist } from "../services/setlistsService";
import { getBandSongs } from "../services/songsService";
import type { Song } from "../services/songsService";
import { buildIcsLabels, downloadShowICS } from "../lib/calendarExport";
import { SEO } from "./SEO";
import { ConfirmModal } from "./ConfirmModal";
import { OfflineDownloadAction } from "./offline/OfflineDownloadAction";
import { useToast } from "../context/useToast";
import { isPermissionDenied } from "../services/permissionError";
import { canManageEvents } from "../services/bandMembersService";
import { useBandContext } from "../context/useBandContext";
import { Select } from "./ui/Select";
import { SecondaryButton } from "./ui/buttons";

type ConfirmState = { title: string; message: string; confirmLabel: string; action: () => Promise<void> };

const formatDate = (dateString: string, locale: string): string => {
  const date = new Date(dateString + "T00:00:00");
  return date.toLocaleDateString(locale, {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
};

const formatTime = (timeString: string, locale: string): string => {
  const [hours, minutes] = timeString.split(":");
  const date = new Date();
  date.setHours(parseInt(hours), parseInt(minutes));
  return date.toLocaleTimeString(locale, {
    hour: "numeric",
    minute: "2-digit",
  });
};

type Countdown =
  | { key: "today" | "tomorrow"; isPast: false }
  | { key: "daysAgo" | "inDays" | "inWeeks" | "inMonths"; count: number; isPast: boolean };

const getDaysUntil = (eventDate: string): Countdown => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const event = new Date(eventDate + "T00:00:00");
  const diffTime = event.getTime() - today.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return { key: "today", isPast: false };
  if (diffDays === 1) return { key: "tomorrow", isPast: false };
  if (diffDays < 0) return { key: "daysAgo", count: Math.abs(diffDays), isPast: true };
  if (diffDays <= 7) return { key: "inDays", count: diffDays, isPast: false };
  if (diffDays <= 30) return { key: "inWeeks", count: Math.ceil(diffDays / 7), isPast: false };
  return { key: "inMonths", count: Math.ceil(diffDays / 30), isPast: false };
};

const ShowDetailView: FC = () => {
  const { t, i18n } = useTranslation();
  const locale = i18n.language.startsWith("es") ? "es-ES" : "en-US";
  const { selectedBand } = useBandContext();
  const canManage = canManageEvents(selectedBand?.user_role ?? null);
  const toast = useToast();
  const { showId } = useParams<{ showId: string }>();
  const navigate = useNavigate();

  const [show, setShow] = useState<Show | null>(null);
  const [setlist, setSetlist] = useState<Setlist | null>(null);
  const [songs, setSongs] = useState<Song[]>([]);
  const [availableSetlists, setAvailableSetlists] = useState<Setlist[]>([]);
  const [loading, setLoading] = useState(true);
  // i18n key of the load error, rendered with t().
  const [error, setError] = useState<string | null>(null);
  const [linkingSetlist, setLinkingSetlist] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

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

  useEffect(() => {
    const loadShow = async () => {
      if (!showId) {
        setError("shows.notFoundText");
        setLoading(false);
        return;
      }

      try {
        const showData = await getShow(showId);
        setShow(showData);

        // Load available setlists for the band
        if (showData.band_id) {
          const setlistsData = await getBandSetlists(showData.band_id);
          setAvailableSetlists(setlistsData);

          const songsData = await getBandSongs(showData.band_id);
          setSongs(songsData);
        }

        // Load linked setlist if exists
        if (showData.setlist_id) {
          const setlistData = await getSetlist(showData.setlist_id);
          setSetlist(setlistData);
        }
      } catch (err) {
        console.error("Failed to load show:", err);
        setError("shows.loadDetailsError");
      }
      setLoading(false);
    };

    loadShow();
  }, [showId]);

  const handleDelete = async () => {
    if (!show) return;

    setConfirm({
      title: t("shows.deleteShow"),
      message: t("shows.confirmDelete", { name: show.name }),
      confirmLabel: t("common.delete"),
      action: async () => {
        try {
          await deleteShow(show.id);
          navigate("/shows");
        } catch (err) {
          console.error("Failed to delete show:", err);
          toast.error(isPermissionDenied(err) ? t("common.noPermission") : t("shows.deleteError"));
        }
      },
    });
  };

  const handleMarkCompleted = async () => {
    if (!show) return;
    try {
      const updated = await markShowCompleted(show.id);
      setShow(updated);
    } catch (err) {
      console.error("Failed to update show:", err);
      toast.error(isPermissionDenied(err) ? t("common.noPermission") : t("shows.updateStatusError"));
    }
  };

  const handleReopen = async () => {
    if (!show) return;
    try {
      const updated = await reopenShow(show.id);
      setShow(updated);
    } catch (err) {
      console.error("Failed to reopen show:", err);
      toast.error(isPermissionDenied(err) ? t("common.noPermission") : t("shows.updateStatusError"));
    }
  };

  const handleMarkCancelled = async () => {
    if (!show) return;
    setConfirm({
      title: t("shows.cancelShow"),
      message: t("shows.cancelConfirm", { name: show.name }),
      confirmLabel: t("shows.cancelShow"),
      action: async () => {
        try {
          const updated = await markShowCancelled(show);
          setShow(updated);
        } catch (err) {
          console.error("Failed to cancel show:", err);
          toast.error(isPermissionDenied(err) ? t("common.noPermission") : t("shows.cancelError"));
        }
      },
    });
  };

  const handlePerformSetlist = () => {
    if (setlist) {
      navigate(`/setlists/${setlist.id}/perform`);
    }
  };

  const handleLinkSetlist = async (setlistId: string) => {
    if (!show) return;

    setLinkingSetlist(true);
    try {
      const updated = await updateShow(show.id, { setlist_id: setlistId });
      setShow(updated);

      // Load the newly linked setlist
      const setlistData = await getSetlist(setlistId);
      setSetlist(setlistData);
    } catch (err) {
      console.error("Failed to link setlist:", err);
      toast.error(isPermissionDenied(err) ? t("common.noPermission") : t("shows.linkSetlistError"));
    }
    setLinkingSetlist(false);
  };

  if (loading) {
    return (
      <PageWrapper>
        <Container>
          <LoadingContainer>
            <Spinner color="primary" style={{ width: "3rem", height: "3rem" }} />
            <LoadingText>{t("shows.loadingDetails")}</LoadingText>
          </LoadingContainer>
        </Container>
      </PageWrapper>
    );
  }

  if (error || !show) {
    return (
      <PageWrapper>
        <Container>
          <ErrorCard>
            <ErrorIcon>
              <i className="bi bi-exclamation-triangle"></i>
            </ErrorIcon>
            <ErrorTitle>{t("shows.notFound")}</ErrorTitle>
            <ErrorText>{t(error ?? "shows.notFoundText")}</ErrorText>
            <BackButton onClick={() => navigate("/shows")}>
              <i className="bi bi-arrow-left me-2"></i>
              {t("shows.backToShows")}
            </BackButton>
          </ErrorCard>
        </Container>
      </PageWrapper>
    );
  }

  const countdown = getDaysUntil(show.event_date);
  const isUpcoming = show.status === "upcoming" && !countdown.isPast;
  const isCancelled = show.status === "cancelled";
  const isCompleted = show.status === "completed";
  const today = getLocalToday();
  const canComplete = isClosable(show.status, show.event_date, today);
  const canCancel = isOpenStatus(show.status);
  const toConfirm = isToConfirm(show.status, show.event_date, today);
  const statusLabel = isCancelled
    ? t("shows.statusCancelled")
    : isCompleted
    ? t("shows.statusCompleted")
    : toConfirm
    ? t("shows.statusToConfirm")
    : countdown.isPast
    ? t("shows.past")
    : t("shows.statusUpcoming");

  // Get song details for setlist (only song items, not breaks/sections/notes)
  const setlistSongs = setlist?.songs?.filter(isSongItem).map((s) => {
    const song = songs.find((song) => song.id === s.song_id);
    return { ...s, song };
  }) || [];

  return (
    <PageWrapper>
      <SEO
        title={show.name}
        description={[
          show.event_time
            ? t("shows.seoDescriptionWithTime", {
                name: show.name,
                venue: show.venue || t("shows.venueTbd"),
                date: formatDate(show.event_date, locale),
                time: formatTime(show.event_time, locale),
              })
            : t("shows.seoDescription", {
                name: show.name,
                venue: show.venue || t("shows.venueTbd"),
                date: formatDate(show.event_date, locale),
              }),
          setlist ? t("shows.seoSetlist", { name: setlist.name }) : t("shows.seoNoSetlist"),
        ].join(" ")}
      />
      <Container>
        <BackLink to="/shows">
          <i className="bi bi-arrow-left"></i>
          {t("shows.backToShows")}
        </BackLink>

        <ShowHeader $isCancelled={isCancelled}>
          <DateCard $isCancelled={isCancelled}>
            <DateDay>{new Date(show.event_date + "T00:00:00").getDate()}</DateDay>
            <DateMonth>
              {new Date(show.event_date + "T00:00:00").toLocaleDateString(locale, { month: "short" })}
            </DateMonth>
            <DateYear>
              {new Date(show.event_date + "T00:00:00").getFullYear()}
            </DateYear>
          </DateCard>

          <HeaderContent>
            <ShowName $isCancelled={isCancelled}>{show.name}</ShowName>

            <MetaRow>
              <StatusBadge $status={show.status} $isPast={countdown.isPast} $toConfirm={toConfirm}>
                {statusLabel}
              </StatusBadge>
              {isUpcoming && (
                <CountdownBadge>
                  <i className="bi bi-clock"></i>
                  {"count" in countdown
                    ? t(`shows.${countdown.key}`, { count: countdown.count })
                    : t(`shows.${countdown.key}`)}
                </CountdownBadge>
              )}
            </MetaRow>

            {show.venue && (
              <VenueInfo>
                <i className="bi bi-geo-alt-fill"></i>
                <span>{show.venue}</span>
              </VenueInfo>
            )}

            <DateTimeInfo>
              <i className="bi bi-calendar-event"></i>
              <span>{formatDate(show.event_date, locale)}</span>
              {show.event_time && (
                <>
                  <Separator>|</Separator>
                  <i className="bi bi-clock"></i>
                  <span>{formatTime(show.event_time, locale)}</span>
                </>
              )}
              {show.soundcheck_time && (
                <>
                  <Separator>|</Separator>
                  <i className="bi bi-mic"></i>
                  <span>{t("shows.soundcheckAt", { time: formatTime(show.soundcheck_time, locale) })}</span>
                </>
              )}
              {show.doors_time && (
                <>
                  <Separator>|</Separator>
                  <i className="bi bi-door-open"></i>
                  <span>{t("shows.doorsAt", { time: formatTime(show.doors_time, locale) })}</span>
                </>
              )}
            </DateTimeInfo>
          </HeaderContent>

          <ActionButtonsHeader>
            {canManage && canComplete && (
              <HeaderButton type="button" onClick={handleMarkCompleted} $variant="success">
                <i className="bi bi-check-circle"></i>
                {t("shows.markCompletedAction")}
              </HeaderButton>
            )}
            {canManage && canCancel && (
              <HeaderButton type="button" onClick={handleMarkCancelled} $variant="warning">
                <i className="bi bi-x-circle"></i>
                {t("shows.cancelShow")}
              </HeaderButton>
            )}
            {canManage && isCompleted && (
              <HeaderButton type="button" onClick={handleReopen} $variant="neutral">
                <i className="bi bi-arrow-counterclockwise"></i>
                {t("shows.reopen")}
              </HeaderButton>
            )}
            {canManage && (
              <HeaderButton type="button" onClick={handleDelete} $variant="danger">
                <i className="bi bi-trash"></i>
                {t("common.delete")}
              </HeaderButton>
            )}
            <CalendarButton onClick={() => downloadShowICS(show, buildIcsLabels(t))}>
              <i className="bi bi-calendar-plus"></i>
              {t("shows.addToCalendar")}
            </CalendarButton>
          </ActionButtonsHeader>
        </ShowHeader>

        <ContentGrid>
          <MainContent>
            {show.venue_address && (
              <InfoCard>
                <InfoCardHeader>
                  <i className="bi bi-pin-map"></i>
                  {t("shows.venueAddress")}
                </InfoCardHeader>
                <InfoCardBody>
                  <AddressText>{show.venue_address}</AddressText>
                  <MapLink
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(show.venue_address)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <i className="bi bi-map"></i>
                    {t("shows.openInGoogleMaps")}
                  </MapLink>
                </InfoCardBody>
              </InfoCard>
            )}

            {show.notes && (
              <InfoCard>
                <InfoCardHeader>
                  <i className="bi bi-sticky"></i>
                  {t("shows.notes")}
                </InfoCardHeader>
                <InfoCardBody>
                  <NotesText>{show.notes}</NotesText>
                </InfoCardBody>
              </InfoCard>
            )}

            {setlist && (
              <SetlistCard>
                <SetlistHeader>
                  <SetlistTitle>
                    <i className="bi bi-music-note-list"></i>
                    {t("shows.linkedSetlist", { name: setlist.name })}
                  </SetlistTitle>
                  <SetlistHeaderActions>
                    {/* Same snapshot as the setlist's own detail (A3). */}
                    <OfflineDownloadAction setlistId={setlist.id} setlistName={setlist.name} variant="show" />
                    <ViewSetlistLink as={Link} to={`/setlists/${setlist.id}`}>
                      <i className="bi bi-list-ul" aria-hidden="true"></i>
                      {t("shows.viewSetlist")}
                    </ViewSetlistLink>
                    {setlistSongs.length > 0 && (
                      <PerformButton onClick={handlePerformSetlist}>
                        <i className="bi bi-play-circle"></i>
                        {t("shows.startPerformance")}
                      </PerformButton>
                    )}
                  </SetlistHeaderActions>
                </SetlistHeader>
                <SetlistBody>
                  {setlistSongs.length === 0 ? (
                    <EmptySetlist>{t("shows.setlistNoSongs")}</EmptySetlist>
                  ) : (
                    <SongsList>
                      {setlistSongs.map((item, index) => (
                        <SongItem key={item.song_id}>
                          <SongNumber>{index + 1}</SongNumber>
                          <SongInfo>
                            <SongTitle>{item.song?.title || t("shows.unknownSong")}</SongTitle>
                            {item.song?.artist && (
                              <SongArtist>{item.song.artist}</SongArtist>
                            )}
                          </SongInfo>
                          {item.notes && <SongNotes>{item.notes}</SongNotes>}
                        </SongItem>
                      ))}
                    </SongsList>
                  )}
                </SetlistBody>
              </SetlistCard>
            )}

            {!setlist && (
              <NoSetlistCard>
                <NoSetlistIcon>
                  <i className="bi bi-music-note-list"></i>
                </NoSetlistIcon>
                <NoSetlistText>{t("shows.noSetlistLinked")}</NoSetlistText>
                {!canManage ? null : availableSetlists.length > 0 ? (
                  <>
                    <NoSetlistHint>
                      {t("shows.selectSetlistHint")}
                    </NoSetlistHint>
                    <SetlistSelector
                      disabled={linkingSetlist}
                      onChange={(e) => handleLinkSetlist(e.target.value)}
                      defaultValue=""
                    >
                      <option value="" disabled>{t("shows.chooseSetlist")}</option>
                      {availableSetlists.map((sl) => (
                        <option key={sl.id} value={sl.id}>
                          {t("shows.setlistOption", { name: sl.name, count: sl.songs?.length || 0 })}
                        </option>
                      ))}
                    </SetlistSelector>
                    <SetlistLinkDivider>{t("shows.or")}</SetlistLinkDivider>
                    <CreateSetlistButton onClick={() => navigate("/setlists")}>
                      <i className="bi bi-plus-circle"></i>
                      {t("shows.createNewSetlist")}
                    </CreateSetlistButton>
                  </>
                ) : (
                  <>
                    <NoSetlistHint>
                      {t("shows.createSetlistFirst")}
                    </NoSetlistHint>
                    <CreateSetlistButton onClick={() => navigate("/setlists")}>
                      <i className="bi bi-plus-circle"></i>
                      {t("shows.createFirstSetlist")}
                    </CreateSetlistButton>
                  </>
                )}
              </NoSetlistCard>
            )}
          </MainContent>

          <Sidebar>
            <QuickInfoCard>
              <QuickInfoTitle>{t("shows.quickInfo")}</QuickInfoTitle>
              <QuickInfoList>
                <QuickInfoItem>
                  <QuickInfoLabel>{t("shows.status")}</QuickInfoLabel>
                  <QuickInfoValue>{statusLabel}</QuickInfoValue>
                </QuickInfoItem>
                <QuickInfoItem>
                  <QuickInfoLabel>{t("shows.date")}</QuickInfoLabel>
                  <QuickInfoValue>{formatDate(show.event_date, locale)}</QuickInfoValue>
                </QuickInfoItem>
                {show.event_time && (
                  <QuickInfoItem>
                    <QuickInfoLabel>{t("shows.time")}</QuickInfoLabel>
                    <QuickInfoValue>{formatTime(show.event_time, locale)}</QuickInfoValue>
                  </QuickInfoItem>
                )}
                {show.soundcheck_time && (
                  <QuickInfoItem>
                    <QuickInfoLabel>{t("shows.soundcheck")}</QuickInfoLabel>
                    <QuickInfoValue>{formatTime(show.soundcheck_time, locale)}</QuickInfoValue>
                  </QuickInfoItem>
                )}
                {show.doors_time && (
                  <QuickInfoItem>
                    <QuickInfoLabel>{t("shows.doors")}</QuickInfoLabel>
                    <QuickInfoValue>{formatTime(show.doors_time, locale)}</QuickInfoValue>
                  </QuickInfoItem>
                )}
                {show.venue && (
                  <QuickInfoItem>
                    <QuickInfoLabel>{t("shows.venue")}</QuickInfoLabel>
                    <QuickInfoValue>{show.venue}</QuickInfoValue>
                  </QuickInfoItem>
                )}
                {setlist && (
                  <QuickInfoItem>
                    <QuickInfoLabel>{t("shows.setlist")}</QuickInfoLabel>
                    <QuickInfoValue>{t("shows.songCount", { count: setlist.songs?.length || 0 })}</QuickInfoValue>
                  </QuickInfoItem>
                )}
              </QuickInfoList>
            </QuickInfoCard>
          </Sidebar>
        </ContentGrid>

        <ConfirmModal
          isOpen={confirm !== null}
          title={confirm?.title ?? ""}
          message={confirm?.message ?? ""}
          confirmLabel={confirm?.confirmLabel}
          tone="danger"
          busy={confirmBusy}
          onConfirm={runConfirm}
          onClose={() => setConfirm(null)}
        />
      </Container>
    </PageWrapper>
  );
};

// Styled Components

const PageWrapper = styled.div`
  min-height: var(--app-page-min-height);
  background: var(--color-bg-primary);
  padding: ${theme.space[8]} 0;

  @media (max-width: ${theme.breakpoints.md}) {
    padding: ${theme.space[4]} 0;
  }
`;

const BackLink = styled(Link)`
  display: inline-flex;
  align-items: center;
  gap: ${theme.space[2]};
  color: var(--color-text-secondary);
  text-decoration: none;
  font-size: ${theme.fontSizes.bodySm};
  margin-bottom: ${theme.space[4]};
  transition: color ${theme.transitions.fast} ease;

  &:hover {
    color: ${theme.colors.brand.primary};
  }
`;

const ShowHeader = styled.div<{ $isCancelled: boolean }>`
  display: flex;
  gap: ${theme.space[6]};
  padding: ${theme.space[6]};
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.lg};
  margin-bottom: ${theme.space[6]};
  opacity: ${(props) => (props.$isCancelled ? 0.8 : 1)};

  @media (max-width: ${theme.breakpoints.md}) {
    flex-direction: column;
    padding: ${theme.space[4]};
  }
`;

const DateCard = styled.div<{ $isCancelled: boolean }>`
  width: 100px;
  height: 100px;
  background: ${(props) =>
    props.$isCancelled ? theme.colors.semantic.errorBgDark : theme.gradients.brandPrimary};
  border-radius: ${theme.radius.lg};
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;

  @media (max-width: ${theme.breakpoints.md}) {
    width: 80px;
    height: 80px;
  }
`;

const DateDay = styled.div`
  font-size: ${theme.fontSizes.displayMd};
  font-weight: ${theme.fontWeights.bold};
  color: white;
  line-height: 1;
`;

const DateMonth = styled.div`
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.semibold};
  color: rgba(255, 255, 255, 0.9);
  text-transform: uppercase;
`;

const DateYear = styled.div`
  font-size: ${theme.fontSizes.bodyXs};
  color: rgba(255, 255, 255, 0.7);
`;

const HeaderContent = styled.div`
  flex: 1;
`;

const ShowName = styled.h1<{ $isCancelled: boolean }>`
  font-size: ${theme.fontSizes.h1};
  font-weight: ${theme.fontWeights.bold};
  color: var(--color-text-primary);
  margin: 0 0 ${theme.space[3]} 0;
  text-decoration: ${(props) => (props.$isCancelled ? "line-through" : "none")};
`;

const MetaRow = styled.div`
  display: flex;
  gap: ${theme.space[2]};
  margin-bottom: ${theme.space[3]};
  flex-wrap: wrap;
`;

const StatusBadge = styled.span<{ $status: string; $isPast: boolean; $toConfirm: boolean }>`
  display: inline-flex;
  padding: ${theme.space[1]} ${theme.space[3]};
  border-radius: ${theme.radius.full};
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.semibold};
  text-transform: uppercase;
  letter-spacing: ${theme.letterSpacing.wide};
  background: ${(props) =>
    props.$status === "cancelled"
      ? theme.colors.semantic.errorBgDark
      : props.$toConfirm
      ? theme.colors.semantic.warningBgDark
      : props.$status === "completed" || props.$isPast
      ? 'var(--color-bg-tertiary)'
      : theme.colors.semantic.successBgDark};
  color: ${(props) =>
    props.$status === "cancelled"
      ? theme.colors.semantic.error
      : props.$toConfirm
      ? theme.colors.semantic.warning
      : props.$status === "completed" || props.$isPast
      ? 'var(--color-text-tertiary)'
      : theme.colors.semantic.success};
`;

const CountdownBadge = styled.span`
  display: inline-flex;
  align-items: center;
  gap: ${theme.space[1]};
  padding: ${theme.space[1]} ${theme.space[3]};
  border-radius: ${theme.radius.full};
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.medium};
  background: ${theme.colors.accent.amber}20;
  color: ${theme.colors.accent.amber};

  i {
    font-size: ${theme.fontSizes.bodyXs};
  }
`;

const VenueInfo = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  font-size: ${theme.fontSizes.bodyLg};
  color: var(--color-text-primary);
  margin-bottom: ${theme.space[2]};

  i {
    color: ${theme.colors.brand.primary};
  }
`;

const DateTimeInfo = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  font-size: ${theme.fontSizes.body};
  color: var(--color-text-secondary);
  flex-wrap: wrap;

  i {
    color: ${theme.colors.brand.primary};
  }
`;

const Separator = styled.span`
  color: var(--color-border);
`;

const ActionButtonsHeader = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[2]};

  @media (max-width: ${theme.breakpoints.md}) {
    flex-direction: row;
    flex-wrap: wrap;
  }
`;

const HeaderButton = styled(Button)<{ $variant: "success" | "warning" | "danger" | "neutral" }>`
  background: ${(props) =>
    props.$variant === "neutral"
      ? "var(--color-bg-tertiary)"
      : props.$variant === "success"
      ? theme.colors.semantic.successBgDark
      : props.$variant === "warning"
      ? theme.colors.semantic.warningBgDark
      : theme.colors.semantic.errorBgDark} !important;
  border: 1px solid ${(props) =>
    props.$variant === "neutral"
      ? "var(--color-border)"
      : `${props.$variant === "success"
          ? theme.colors.semantic.success
          : props.$variant === "warning"
          ? theme.colors.accent.amber
          : theme.colors.semantic.error}40`} !important;
  color: ${(props) =>
    props.$variant === "neutral"
      ? "var(--color-text-secondary)"
      : props.$variant === "success"
      ? theme.colors.semantic.success
      : props.$variant === "warning"
      ? theme.colors.accent.amber
      : theme.colors.semantic.error} !important;
  padding: ${theme.space[2]} ${theme.space[3]} !important;
  font-size: ${theme.fontSizes.bodySm} !important;
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  white-space: nowrap;

  &:hover {
    opacity: 0.9;
  }
`;

const ContentGrid = styled.div`
  display: grid;
  grid-template-columns: 1fr 300px;
  gap: ${theme.space[6]};

  @media (max-width: ${theme.breakpoints.lg}) {
    grid-template-columns: 1fr;
  }
`;

const MainContent = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[4]};
`;

const Sidebar = styled.div`
  @media (max-width: ${theme.breakpoints.lg}) {
    order: -1;
  }
`;

const InfoCard = styled.div`
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.lg};
  overflow: hidden;
`;

const InfoCardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  padding: ${theme.space[3]} ${theme.space[4]};
  background: var(--color-bg-tertiary);
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.semibold};
  color: var(--color-text-secondary);
  text-transform: uppercase;
  letter-spacing: ${theme.letterSpacing.wide};

  i {
    color: ${theme.colors.brand.primary};
  }
`;

const InfoCardBody = styled.div`
  padding: ${theme.space[4]};
`;

const AddressText = styled.p`
  margin: 0 0 ${theme.space[3]} 0;
  color: var(--color-text-primary);
  line-height: ${theme.lineHeights.relaxed};
`;

const MapLink = styled.a`
  display: inline-flex;
  align-items: center;
  gap: ${theme.space[2]};
  color: ${theme.colors.brand.primary};
  text-decoration: none;
  font-size: ${theme.fontSizes.bodySm};

  &:hover {
    text-decoration: underline;
  }
`;

const NotesText = styled.p`
  margin: 0;
  color: var(--color-text-primary);
  line-height: ${theme.lineHeights.relaxed};
  white-space: pre-wrap;
`;

const SetlistCard = styled.div`
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.lg};
  overflow: hidden;
`;

const SetlistHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: ${theme.space[4]};
  background: var(--color-bg-tertiary);
  border-bottom: 1px solid var(--color-border);
  gap: ${theme.space[3]};
  flex-wrap: wrap;
`;

const SetlistHeaderActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${theme.space[2]};
`;

const SetlistTitle = styled.h3`
  margin: 0;
  font-size: ${theme.fontSizes.body};
  font-weight: ${theme.fontWeights.semibold};
  color: var(--color-text-primary);
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};

  i {
    color: ${theme.colors.brand.primary};
  }
`;

const ViewSetlistLink = styled(SecondaryButton)`
  padding: ${theme.space[2]} ${theme.space[3]};
  font-size: ${theme.fontSizes.bodySm};
  text-decoration: none;

  &:hover {
    color: var(--color-text-primary);
  }
`;

const PerformButton = styled(Button)`
  background: ${theme.colors.semantic.success} !important;
  border: none !important;
  color: white !important;
  padding: ${theme.space[2]} ${theme.space[3]} !important;
  font-size: ${theme.fontSizes.bodySm} !important;
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};

  &:hover {
    background: ${theme.colors.semantic.success}dd !important;
  }
`;

const SetlistBody = styled.div`
  padding: ${theme.space[4]};
`;

const EmptySetlist = styled.p`
  margin: 0;
  color: var(--color-text-tertiary);
  text-align: center;
  padding: ${theme.space[4]};
`;

const SongsList = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[2]};
`;

const SongItem = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[3]};
  padding: ${theme.space[3]};
  background: var(--color-bg-tertiary);
  border-radius: ${theme.radius.base};
`;

const SongNumber = styled.span`
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: ${theme.colors.brand.primary}30;
  color: ${theme.colors.brand.primary};
  border-radius: ${theme.radius.full};
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.semibold};
  flex-shrink: 0;
`;

const SongInfo = styled.div`
  flex: 1;
  min-width: 0;
`;

const SongTitle = styled.div`
  font-weight: ${theme.fontWeights.medium};
  color: var(--color-text-primary);
`;

const SongArtist = styled.div`
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-secondary);
`;

const SongNotes = styled.div`
  font-size: ${theme.fontSizes.bodyXs};
  color: ${theme.colors.accent.amber};
  background: ${theme.colors.accent.amber}20;
  padding: ${theme.space[1]} ${theme.space[2]};
  border-radius: ${theme.radius.sm};
`;

const NoSetlistCard = styled.div`
  text-align: center;
  padding: ${theme.space[8]};
  background: var(--color-bg-secondary);
  border: 1px dashed var(--color-border);
  border-radius: ${theme.radius.lg};
`;

const NoSetlistIcon = styled.div`
  font-size: ${theme.fontSizes.displayMd};
  color: var(--color-text-tertiary);
  margin-bottom: ${theme.space[3]};
  opacity: 0.5;
`;

const NoSetlistText = styled.p`
  margin: 0 0 ${theme.space[2]} 0;
  font-size: ${theme.fontSizes.body};
  color: var(--color-text-secondary);
`;

const NoSetlistHint = styled.p`
  margin: 0 0 ${theme.space[4]} 0;
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-tertiary);
`;

const SetlistSelector = styled(Select).attrs({ $surface: "tertiary" as const })`
  width: 100%;
  max-width: 400px;
`;

const SetlistLinkDivider = styled.div`
  margin: ${theme.space[4]} 0;
  color: var(--color-text-tertiary);
  font-size: ${theme.fontSizes.bodySm};
  text-transform: uppercase;
  letter-spacing: ${theme.letterSpacing.wide};
  position: relative;

  &::before,
  &::after {
    content: "";
    position: absolute;
    top: 50%;
    width: 40%;
    height: 1px;
    background: var(--color-border);
  }

  &::before {
    left: 0;
  }

  &::after {
    right: 0;
  }
`;

const CreateSetlistButton = styled(Button)`
  background: ${theme.colors.brand.primary} !important;
  border: none !important;
  color: white !important;
  padding: ${theme.space[3]} ${theme.space[4]} !important;
  font-size: ${theme.fontSizes.body} !important;
  display: inline-flex;
  align-items: center;
  gap: ${theme.space[2]};
  margin-top: ${theme.space[2]};

  &:hover {
    background: ${theme.colors.brand.primary}dd !important;
  }
`;

const QuickInfoCard = styled.div`
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.lg};
  padding: ${theme.space[4]};
`;

const QuickInfoTitle = styled.h3`
  margin: 0 0 ${theme.space[4]} 0;
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.semibold};
  color: var(--color-text-secondary);
  text-transform: uppercase;
  letter-spacing: ${theme.letterSpacing.wide};
`;

const QuickInfoList = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[3]};
`;

const QuickInfoItem = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[1]};
`;

const QuickInfoLabel = styled.span`
  font-size: ${theme.fontSizes.bodyXs};
  color: var(--color-text-tertiary);
  text-transform: uppercase;
  letter-spacing: ${theme.letterSpacing.wide};
`;

const QuickInfoValue = styled.span`
  font-size: ${theme.fontSizes.bodySm};
  color: var(--color-text-primary);
  font-weight: ${theme.fontWeights.medium};
`;

const LoadingContainer = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: ${theme.space[16]} 0;
  gap: ${theme.space[4]};
`;

const LoadingText = styled.p`
  margin: 0;
  color: var(--color-text-secondary);
`;

const ErrorCard = styled.div`
  text-align: center;
  padding: ${theme.space[12]};
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.lg};
  margin-top: ${theme.space[8]};
`;

const ErrorIcon = styled.div`
  font-size: ${theme.fontSizes.displayLg};
  color: ${theme.colors.semantic.error};
  margin-bottom: ${theme.space[4]};
`;

const ErrorTitle = styled.h2`
  margin: 0 0 ${theme.space[2]} 0;
  font-size: ${theme.fontSizes.h2};
  color: var(--color-text-primary);
`;

const ErrorText = styled.p`
  margin: 0 0 ${theme.space[4]} 0;
  color: var(--color-text-secondary);
`;

const CalendarButton = styled(Button)`
  background: ${theme.colors.brand.primary}20 !important;
  border: 1px solid ${theme.colors.brand.primary}40 !important;
  color: ${theme.colors.brand.primary} !important;
  padding: ${theme.space[2]} ${theme.space[3]} !important;
  font-size: ${theme.fontSizes.bodySm} !important;
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  white-space: nowrap;

  &:hover {
    background: ${theme.colors.brand.primary}30 !important;
  }
`;

const BackButton = styled(Button)`
  background: ${theme.colors.brand.primary} !important;
  border: none !important;
`;

export default ShowDetailView;

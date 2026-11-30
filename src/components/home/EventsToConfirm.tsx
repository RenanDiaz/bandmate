import type { FC } from "react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useToast } from "../../context/useToast";
import { useLatest } from "../../hooks/useLatest";
import { getShowsToConfirm, markShowCancelled, markShowCompleted } from "../../services/showsService";
import {
  getRehearsalsToConfirm,
  markRehearsalCancelled,
  markRehearsalCompleted,
} from "../../services/rehearsalsService";
import { isPermissionDenied } from "../../services/permissionError";
import { eventKey, eventPath, mergeUpcomingEvents } from "../../utils/upcomingEvents";
import type { UpcomingEvent } from "../../utils/upcomingEvents";
import { EventsToConfirmBody } from "./EventsToConfirmBody";
import type { ConfirmOutcome } from "./EventsToConfirmBody";

interface EventsToConfirmProps {
  bandId: number;
}

/**
 * Loads the band's open shows and rehearsals of the last 30 days and answers
 * them in one tap (event-completion spec, decision 6, AC8–AC11). Home renders
 * it only for roles that can manage events, and only online. A failed load
 * renders nothing: no toast, no reportNetworkFailure() (the dashboard's own
 * load is the reporter).
 */
export const EventsToConfirm: FC<EventsToConfirmProps> = ({ bandId }) => {
  const { t, i18n } = useTranslation();
  const tRef = useLatest(t);
  const toast = useToast();
  const navigate = useNavigate();
  const [events, setEvents] = useState<UpcomingEvent[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    setEvents([]);
    setExpanded(false);
    Promise.all([getShowsToConfirm(bandId), getRehearsalsToConfirm(bandId)])
      .then(([shows, rehearsals]) => {
        // Newest first: the one the band remembers best on top.
        if (!stale) setEvents(mergeUpcomingEvents(shows, rehearsals).reverse());
      })
      .catch((error) => {
        console.error("Failed to load events to confirm:", error);
      });
    return () => {
      stale = true;
    };
  }, [bandId]);

  const locale = useMemo(() => (i18n.language.startsWith("es") ? "es-ES" : "en-US"), [i18n.language]);

  const answer = async (event: UpcomingEvent, outcome: ConfirmOutcome) => {
    const key = eventKey(event);
    setBusyKey(key);
    try {
      if (event.type === "show") {
        await (outcome === "completed" ? markShowCompleted(event.id) : markShowCancelled(event.data));
      } else {
        await (outcome === "completed" ? markRehearsalCompleted(event.id) : markRehearsalCancelled(event.data));
      }
      setEvents((current) => current.filter((e) => eventKey(e) !== key));
      toast.success(
        tRef.current(outcome === "completed" ? "home.toConfirmMarkedCompleted" : "home.toConfirmMarkedCancelled", {
          name: event.data.name || tRef.current(event.type === "show" ? "home.show" : "home.rehearsal"),
        })
      );
    } catch (error) {
      console.error("Failed to answer event to confirm:", error);
      toast.error(isPermissionDenied(error) ? tRef.current("common.noPermission") : tRef.current("home.toConfirmError"));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <EventsToConfirmBody
      events={events}
      locale={locale}
      expanded={expanded}
      onToggleExpanded={() => setExpanded((v) => !v)}
      busyKey={busyKey}
      onAnswer={answer}
      onOpen={(event) => navigate(eventPath(event))}
    />
  );
};

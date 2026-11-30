import { useEffect, useState } from "react";
import { getShowVenueHistory } from "../services/showsService";
import { getRehearsalLocationHistory } from "../services/rehearsalsService";
import { buildPlaceSuggestions, type PlaceSuggestion, type PlaceUse } from "../utils/placeSuggestions";

export type PlaceKind = "show" | "rehearsal";

async function loadUses(kind: PlaceKind, bandId: number): Promise<PlaceUse[]> {
  if (kind === "show") {
    const rows = await getShowVenueHistory(bandId);
    return rows.map((r) => ({ name: r.venue, address: r.venue_address, date: r.event_date }));
  }
  const rows = await getRehearsalLocationHistory(bandId);
  return rows.map((r) => ({ name: r.location, date: r.rehearsal_date }));
}

/**
 * The band's previous show venues or rehearsal locations
 * (docs/specs/venue-suggestions.md), read once each time `enabled` turns on
 * (the form opens). A failed read only leaves the list empty: no toast, no
 * `reportNetworkFailure()`.
 */
export function usePlaceSuggestions(
  kind: PlaceKind,
  bandId: number,
  enabled: boolean,
): PlaceSuggestion[] {
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);

  useEffect(() => {
    if (!enabled || !bandId) return;
    let cancelled = false;
    loadUses(kind, bandId)
      .then((uses) => {
        if (!cancelled) setSuggestions(buildPlaceSuggestions(uses));
      })
      .catch((error) => {
        console.error("Failed to load place suggestions:", error);
        if (!cancelled) setSuggestions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [kind, bandId, enabled]);

  return suggestions;
}

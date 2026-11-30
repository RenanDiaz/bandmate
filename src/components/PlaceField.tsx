import type { FC } from "react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { SuggestionInput, type SuggestionOption } from "./ui/SuggestionInput";
import { matchPlaceSuggestions, type PlaceSuggestion } from "../utils/placeSuggestions";

interface Props {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** The band's places, ranked (`usePlaceSuggestions`). */
  suggestions: readonly PlaceSuggestion[];
  onPick: (suggestion: PlaceSuggestion) => void;
  placeholder?: string;
}

function formatDate(date: string, locale: string): string {
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
}

/**
 * A show's venue or a rehearsal's location, with the band's previous places
 * under it (docs/specs/venue-suggestions.md). Each row: the name, then
 * address · last date (the address only when the place has one).
 */
export const PlaceField: FC<Props> = ({ id, value, onChange, suggestions, onPick, placeholder }) => {
  const { t, i18n } = useTranslation();

  const matches = useMemo(() => matchPlaceSuggestions(suggestions, value), [suggestions, value]);

  const options = useMemo<SuggestionOption[]>(
    () =>
      matches.map((s) => ({
        key: s.key,
        label: s.name,
        detail: [s.address, t("places.lastUsed", { date: formatDate(s.lastUsed, i18n.language) })]
          .filter(Boolean)
          .join(" · "),
      })),
    [matches, t, i18n.language],
  );

  return (
    <SuggestionInput
      id={id}
      value={value}
      onChange={onChange}
      options={options}
      onPick={(key) => {
        const picked = matches.find((s) => s.key === key);
        if (picked) onPick(picked);
      }}
      listLabel={t("places.suggestions")}
      placeholder={placeholder}
    />
  );
};

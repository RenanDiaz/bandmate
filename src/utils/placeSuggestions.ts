/**
 * Suggestions for a show's venue or a rehearsal's location, derived from the
 * band's own history (docs/specs/venue-suggestions.md). Pure.
 */

/** One past (or future) use of a place: a show or a rehearsal row. */
export interface PlaceUse {
  name: string | null | undefined;
  address?: string | null;
  /** `YYYY-MM-DD`; compared as a string, never parsed. */
  date: string;
}

export interface PlaceSuggestion {
  /** Normalized name: the grouping key. */
  key: string;
  /** The spelling of the most recent use. */
  name: string;
  /** The most recent non-empty address of the group. */
  address: string | null;
  lastUsed: string;
  count: number;
}

export const PLACE_SUGGESTION_LIMIT = 6;

/** Lowercase, trimmed, inner whitespace collapsed, accents removed. */
export function normalizePlace(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Groups uses by normalized name and ranks the groups: most recent use first,
 * then use count, then name.
 */
export function buildPlaceSuggestions(uses: readonly PlaceUse[]): PlaceSuggestion[] {
  const groups = new Map<
    string,
    PlaceSuggestion & { addressDate: string }
  >();

  for (const use of uses) {
    const name = use.name?.trim().replace(/\s+/g, " ");
    if (!name) continue;
    const key = normalizePlace(name);
    if (!key) continue;
    const address = use.address?.trim() || null;

    const group = groups.get(key);
    if (!group) {
      groups.set(key, {
        key,
        name,
        address,
        addressDate: address ? use.date : "",
        lastUsed: use.date,
        count: 1,
      });
      continue;
    }

    group.count += 1;
    if (use.date > group.lastUsed) {
      group.lastUsed = use.date;
      group.name = name;
    }
    if (address && use.date >= group.addressDate) {
      group.address = address;
      group.addressDate = use.date;
    }
  }

  return [...groups.values()]
    .map((group): PlaceSuggestion => ({
      key: group.key,
      name: group.name,
      address: group.address,
      lastUsed: group.lastUsed,
      count: group.count,
    }))
    .sort(
      (a, b) =>
        (a.lastUsed < b.lastUsed ? 1 : a.lastUsed > b.lastUsed ? -1 : 0) ||
        b.count - a.count ||
        a.name.localeCompare(b.name),
    );
}

/**
 * The suggestions whose name (or address) contains the query, keeping the
 * ranking. An empty query returns the first `limit`.
 */
export function matchPlaceSuggestions(
  suggestions: readonly PlaceSuggestion[],
  query: string,
  limit: number = PLACE_SUGGESTION_LIMIT,
): PlaceSuggestion[] {
  const q = normalizePlace(query);
  const matches = q
    ? suggestions.filter(
        (s) =>
          s.key.includes(q) ||
          (s.address !== null && normalizePlace(s.address).includes(q)),
      )
    : suggestions;
  return matches.slice(0, limit);
}

/**
 * The address to put in the address field after picking `picked`, or `null`
 * to leave the field alone. Only an empty field or one that still holds what
 * the previous pick put there (`addressFromPick`) changes; an address the
 * user typed is never overwritten. A previous pick's address is cleared when
 * the new pick has none.
 */
export function addressAfterPick(
  currentAddress: string,
  addressFromPick: string | null,
  picked: PlaceSuggestion,
): string | null {
  const fromPreviousPick =
    addressFromPick !== null && addressFromPick !== "" && currentAddress === addressFromPick;
  if (fromPreviousPick) return picked.address ?? "";
  if (currentAddress.trim() === "") return picked.address;
  return null;
}

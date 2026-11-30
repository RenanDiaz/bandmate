import { describe, expect, it } from "vitest";
import {
  addressAfterPick,
  buildPlaceSuggestions,
  matchPlaceSuggestions,
  normalizePlace,
  type PlaceSuggestion,
} from "../placeSuggestions";

describe("normalizePlace", () => {
  it("ignores case, extra spaces and accents", () => {
    expect(normalizePlace("  Teatro   Balboa ")).toBe("teatro balboa");
    expect(normalizePlace("Panamá")).toBe("panama");
    expect(normalizePlace("CAFÉ  Ñandú")).toBe("cafe nandu");
  });
});

describe("buildPlaceSuggestions", () => {
  it("groups spellings of one place and shows the most recent one (AC5)", () => {
    const list = buildPlaceSuggestions([
      { name: "teatro  balboa", date: "2025-01-10" },
      { name: "Teatro Balboa", date: "2026-03-01" },
      { name: "Teatro Bálboa", date: "2025-06-01" },
    ]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "Teatro Balboa", count: 3, lastUsed: "2026-03-01" });
  });

  it("keeps the most recent non-empty address", () => {
    const [venue] = buildPlaceSuggestions([
      { name: "Bar X", address: "Old St 1", date: "2025-01-01" },
      { name: "Bar X", address: "New St 2", date: "2025-06-01" },
      { name: "Bar X", address: "", date: "2026-01-01" },
      { name: "Bar X", address: null, date: "2026-02-01" },
    ]);
    expect(venue.address).toBe("New St 2");
    expect(venue.lastUsed).toBe("2026-02-01");
  });

  it("ranks by most recent use, then count, then name", () => {
    const list = buildPlaceSuggestions([
      { name: "Often", date: "2024-01-01" },
      { name: "Often", date: "2024-02-01" },
      { name: "Often", date: "2024-03-01" },
      { name: "Recent", date: "2026-01-01" },
      { name: "Beta", date: "2025-01-01" },
      { name: "Alpha", date: "2025-01-01" },
      { name: "Twice", date: "2025-01-01" },
      { name: "Twice", date: "2024-01-01" },
    ]);
    expect(list.map((s) => s.name)).toEqual(["Recent", "Twice", "Alpha", "Beta", "Often"]);
  });

  it("skips empty names", () => {
    expect(buildPlaceSuggestions([
      { name: "", date: "2026-01-01" },
      { name: "   ", date: "2026-01-01" },
      { name: null, date: "2026-01-01" },
    ])).toEqual([]);
  });
});

describe("matchPlaceSuggestions", () => {
  const list = buildPlaceSuggestions([
    { name: "Teatro Balboa", address: "Av. Balboa, Panamá", date: "2026-03-01" },
    { name: "Bar Tántalo", address: "Casco Viejo", date: "2026-02-01" },
    ...Array.from({ length: 8 }, (_, i) => ({ name: `Club ${i}`, date: `2025-01-0${i + 1}` })),
  ]);

  it("returns the first six for an empty query (AC1)", () => {
    expect(matchPlaceSuggestions(list, "  ")).toHaveLength(6);
    expect(matchPlaceSuggestions(list, "")[0].name).toBe("Teatro Balboa");
  });

  it("matches the name or the address, ignoring case and accents (AC2)", () => {
    expect(matchPlaceSuggestions(list, "BALBOA").map((s) => s.name)).toEqual(["Teatro Balboa"]);
    expect(matchPlaceSuggestions(list, "tantalo").map((s) => s.name)).toEqual(["Bar Tántalo"]);
    expect(matchPlaceSuggestions(list, "panama").map((s) => s.name)).toEqual(["Teatro Balboa"]);
    expect(matchPlaceSuggestions(list, "casco").map((s) => s.name)).toEqual(["Bar Tántalo"]);
    expect(matchPlaceSuggestions(list, "nowhere")).toEqual([]);
  });

  it("respects the limit", () => {
    expect(matchPlaceSuggestions(list, "club", 3)).toHaveLength(3);
  });
});

describe("addressAfterPick (AC3, AC4)", () => {
  const venue = (address: string | null): PlaceSuggestion => ({
    key: "k", name: "K", address, lastUsed: "2026-01-01", count: 1,
  });

  it("fills an empty address", () => {
    expect(addressAfterPick("", null, venue("Main St"))).toBe("Main St");
    expect(addressAfterPick("  ", null, venue("Main St"))).toBe("Main St");
  });

  it("never replaces an address the user typed", () => {
    expect(addressAfterPick("My own", null, venue("Main St"))).toBeNull();
    expect(addressAfterPick("Edited", "Main St", venue("Other St"))).toBeNull();
  });

  it("replaces the address a previous pick put there", () => {
    expect(addressAfterPick("Main St", "Main St", venue("Other St"))).toBe("Other St");
  });

  it("clears a previous pick's address when the new pick has none", () => {
    expect(addressAfterPick("Main St", "Main St", venue(null))).toBe("");
  });

  it("leaves an empty field alone when the pick has no address", () => {
    expect(addressAfterPick("", null, venue(null))).toBeNull();
  });
});

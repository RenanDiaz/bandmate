import { describe, expect, it } from "vitest";
import { findDuplicateSong, findSongMatches, titleSimilarity, type MatchableSong } from "../songMatch";

const songs: MatchableSong[] = [
  { id: "oye-santana", title: "Oye Como Va", artist: "Santana" },
  { id: "oye-puente", title: "Oye cómo va", artist: "Tito Puente" },
  { id: "oye-none", title: "Oye como va" },
  { id: "oye", title: "Oye", artist: "Gloria Estefan" },
  { id: "ligera", title: "De Música Ligera", artist: "Soda Stereo" },
  { id: "persiana", title: "Persiana Americana", artist: "Soda Stereo" },
];

const ids = (matches: { song: MatchableSong }[]) => matches.map((m) => m.song.id);

describe("titleSimilarity", () => {
  it("ignores accents, case and punctuation", () => {
    expect(titleSimilarity("Oye cómo va", "OYE COMO VA!")).toBe(1);
    expect(titleSimilarity("De música ligera", "de musica ligera")).toBe(1);
  });

  it("is 0 for an empty side", () => {
    expect(titleSimilarity("", "Oye")).toBe(0);
    expect(titleSimilarity("¿?", "Oye")).toBe(0);
  });
});

describe("findSongMatches", () => {
  it("finds the same title, best artist first", () => {
    expect(ids(findSongMatches("oye como va", "Santana", songs))).toEqual(["oye-santana", "oye-none", "oye-puente"]);
  });

  it("keeps a different artist, ranked last (covers share titles)", () => {
    expect(ids(findSongMatches("Oye como va", "Tito Puente", songs))).toEqual([
      "oye-puente",
      "oye-none",
      "oye-santana",
    ]);
    const match = findSongMatches("Oye como va", "Tito Puente", songs).find((m) => m.song.id === "oye-santana");
    expect(match?.artistAgrees).toBe(false);
  });

  it("reports an unknown artist as null", () => {
    const [first] = findSongMatches("Oye como va", "", songs);
    expect(first.artistAgrees).toBeNull();
  });

  it("tolerates a small typo but not a different song", () => {
    expect(ids(findSongMatches("Persiana Americanna", undefined, songs))).toEqual(["persiana"]);
    expect(findSongMatches("Música", undefined, songs)).toEqual([]);
    expect(findSongMatches("Persiana", undefined, songs)).toEqual([]);
  });

  it("matches a title typed almost to the end, not a short start", () => {
    expect(ids(findSongMatches("Oye como", undefined, songs))).toEqual(["oye-santana", "oye-puente", "oye-none"]);
    expect(ids(findSongMatches("Oye", undefined, songs))).toEqual(["oye"]);
  });

  it("needs 3 typed characters", () => {
    expect(findSongMatches("Oy", undefined, [{ id: "oy", title: "Oy" }])).toEqual([]);
    expect(ids(findSongMatches("Oye", undefined, songs))).toEqual(["oye"]);
  });

  it("returns at most `limit` matches", () => {
    expect(findSongMatches("Oye como va", undefined, songs, { limit: 2 })).toHaveLength(2);
  });
});

describe("findDuplicateSong", () => {
  it("finds the same title with the same or an unknown artist", () => {
    expect(findDuplicateSong("Persiana americana", "", songs)?.id).toBe("persiana");
    expect(findDuplicateSong("Persiana americana", "soda stereo", songs)?.id).toBe("persiana");
  });

  it("ignores the same title by another artist", () => {
    expect(findDuplicateSong("Persiana americana", "Otra banda", songs)).toBeNull();
  });

  it("is null without a match", () => {
    expect(findDuplicateSong("Lamento boliviano", "", songs)).toBeNull();
  });
});

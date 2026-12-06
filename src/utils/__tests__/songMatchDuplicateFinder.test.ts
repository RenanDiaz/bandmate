import { describe, expect, it } from "vitest";
import { createDuplicateFinder, findDuplicateSong } from "../songMatch";

const words = "amor sol luna noche corazón fuego mar cielo vida tiempo camino lluvia".split(" ");
const make = (n: number, prefix: string, seed: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `${prefix}${i}`,
    title: i % 9 === 0 ? `${words[(i + seed) % 12]}` : `${words[(i * seed) % 12]} de ${words[(i * 7 + seed) % 12]} ${i % 13}`,
    artist: i % 5 === 0 ? undefined : `Artista ${(i + seed) % 6}`,
  }));

describe("createDuplicateFinder", () => {
  it("answers exactly like findDuplicateSong", () => {
    const library = make(120, "a", 3);
    const others = [
      ...make(200, "b", 5),
      { id: "x1", title: "Corazon", artist: undefined },
      { id: "x2", title: "La Flaca", artist: "Jarabe de Palo" },
      { id: "x3", title: "ab", artist: undefined },
      { id: "x4", title: "", artist: "Someone" },
    ];
    const find = createDuplicateFinder(library);
    for (const song of others) {
      expect(find(song.title, song.artist)?.id ?? null).toBe(findDuplicateSong(song.title, song.artist, library)?.id ?? null);
    }
  });

  it("matches spelling variants and respects a different artist", () => {
    const find = createDuplicateFinder([{ id: "1", title: "De Música Ligera", artist: "Soda Stereo" }]);
    expect(find("de musica ligera", "Soda Stereo")?.id).toBe("1");
    expect(find("De música ligera", undefined)?.id).toBe("1");
    expect(find("De música ligera", "Otra banda")).toBeNull();
    expect(find("Persiana americana", "Soda Stereo")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { sheetMusicToCopy } from "../sheetMusicCopy";

const row = (id: string, name: string, instrument: string | null = null, position = 0) => ({
  id,
  name,
  instrument,
  position,
});

describe("sheetMusicToCopy (§2.14)", () => {
  it("copies every source PDF, in the source's order, when the target has none", () => {
    const source = [row("b", "Bajo", "bass", 1), row("g", "Guitarra", "guitar", 0)];
    expect(sheetMusicToCopy(source, []).map((r) => r.id)).toEqual(["g", "b"]);
  });

  it("skips one with the same name (accents, case, punctuation ignored) and instrument", () => {
    const source = [row("g", "Guitarra – Rítmica", "guitar"), row("b", "Bajo", "bass")];
    const target = [row("t", "guitarra ritmica", "guitar")];
    expect(sheetMusicToCopy(source, target).map((r) => r.id)).toEqual(["b"]);
  });

  it("copies the same name with another instrument (or none)", () => {
    const source = [row("a", "Partitura", "piano"), row("b", "Partitura", null)];
    const target = [row("t", "Partitura", "guitar")];
    expect(sheetMusicToCopy(source, target).map((r) => r.id)).toEqual(["a", "b"]);
  });

  it("drops repeats within the source", () => {
    const source = [row("a", "Voz", "vocals", 0), row("b", "voz", "vocals", 1)];
    expect(sheetMusicToCopy(source, []).map((r) => r.id)).toEqual(["a"]);
  });

  it("nothing to copy when the target has them all", () => {
    expect(sheetMusicToCopy([row("a", "Bajo", "bass")], [row("t", "Bajo", "bass")])).toEqual([]);
  });
});

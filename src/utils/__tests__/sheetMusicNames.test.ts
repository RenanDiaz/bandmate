import { describe, expect, it } from "vitest";
import { guessInstrument, normalizeForMatch, suggestSheetMusicName } from "../sheetMusicNames";

describe("normalizeForMatch", () => {
  it("drops accents, case and punctuation", () => {
    expect(normalizeForMatch("De Música_Ligera - Batería.pdf")).toBe("de musica ligera bateria pdf");
  });
});

describe("guessInstrument", () => {
  it.each([
    ["De musica ligera - bajo.pdf", "bass"],
    ["SODA_Persiana_Americana_GTR.pdf", "guitar"],
    ["Batería - Lamento boliviano.pdf", "drums"],
    ["teclados.pdf", "piano"],
    ["Voz principal.pdf", "vocals"],
    ["Song (Lead Sheet).pdf", "vocals"],
    ["Full Score.pdf", "full"],
    ["Partitura general.pdf", "full"],
    ["Trompeta 1.pdf", "brass"],
    ["Violín.pdf", "strings"],
    ["bass and guitar.pdf", "bass"],
    ["Persiana americana.pdf", ""],
    ["Bassline ideas.pdf", ""],
  ])("%s → %s", (fileName, instrument) => {
    expect(guessInstrument(fileName)).toBe(instrument);
  });
});

describe("suggestSheetMusicName", () => {
  it("drops the extension and underscores", () => {
    expect(suggestSheetMusicName("Bass_part.pdf")).toBe("Bass part");
  });

  it("removes the song title at the start, ignoring accents and case", () => {
    expect(suggestSheetMusicName("De_musica_ligera - bajo.pdf", "De música ligera")).toBe("Bajo");
    expect(suggestSheetMusicName("persiana americana (guitarra).PDF", "Persiana Americana")).toBe("Guitarra");
  });

  it("skips the artist's words before the title", () => {
    expect(suggestSheetMusicName("SODA_Persiana_Americana_GTR.pdf", "Persiana Americana", "Soda Stereo")).toBe("GTR");
    expect(suggestSheetMusicName("Soda - Persiana americana.pdf", "Persiana Americana", "Soda Stereo")).toBe(
      "Soda - Persiana americana"
    );
  });

  it("keeps the name when it doesn't start with the title, or is only the title", () => {
    expect(suggestSheetMusicName("Bajo - De musica ligera.pdf", "De música ligera")).toBe("Bajo - De musica ligera");
    expect(suggestSheetMusicName("De musica ligera.pdf", "De música ligera")).toBe("De musica ligera");
    expect(suggestSheetMusicName("De musica.pdf", "De música ligera")).toBe("De musica");
  });
});

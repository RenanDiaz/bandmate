import { describe, expect, it } from "vitest";
import { diceSimilarity, matchSheetMusicFile, scoreFileForSong, type MatchSong } from "../sheetMusicMatch";
import {
  MAX_IMPORT_FILES,
  buildImportRows,
  canUpload,
  isDuplicateName,
  needsAttention,
  rowsToUpload,
  withName,
  withSong,
} from "../sheetMusicImport";

const songs: MatchSong[] = [
  { id: "ligera", title: "De Música Ligera", artist: "Soda Stereo" },
  { id: "persiana", title: "Persiana Americana", artist: "Soda Stereo" },
  { id: "amor", title: "Amor", artist: "Artista A" },
  { id: "amor-eterno", title: "Amor eterno", artist: "Rocío Dúrcal" },
  { id: "lamento", title: "Lamento boliviano", artist: "Enanitos Verdes" },
  { id: "oye-1", title: "Oye", artist: "Gloria Estefan" },
  { id: "oye-2", title: "Oye", artist: "Otro" },
];

describe("matchSheetMusicFile", () => {
  it.each([
    ["De musica ligera - bajo.pdf", "ligera", "matched"],
    ["SODA_Persiana_Americana_GTR.pdf", "persiana", "matched"],
    ["01 - Persiana americana (voz).pdf", "persiana", "matched"],
    ["Amor eterno - teclados.pdf", "amor-eterno", "matched"],
    ["Amor - bateria.pdf", "amor", "matched"],
    ["Lamento bolivano - guitarra.pdf", "lamento", "matched"],
    ["Oye - bajo.pdf", "oye-1", "ambiguous"],
    ["Ensayo general.pdf", null, "unmatched"],
    ["bajo.pdf", null, "unmatched"],
  ])("%s → %s (%s)", (fileName, songId, status) => {
    const match = matchSheetMusicFile(fileName, songs);
    expect(match.songId).toBe(songId);
    expect(match.status).toBe(status);
  });

  it("lists both candidates of an ambiguous match", () => {
    expect(matchSheetMusicFile("Oye.pdf", songs).candidates.sort()).toEqual(["oye-1", "oye-2"]);
  });

  it("scores an exact title above a contained one", () => {
    expect(scoreFileForSong("Amor eterno.pdf", songs[3])).toBe(1);
    expect(scoreFileForSong("Amor eterno.pdf", songs[2])).toBeLessThan(0.95);
  });

  it("diceSimilarity is 1 for equal strings and 0 for unrelated ones", () => {
    expect(diceSimilarity("hola", "hola")).toBe(1);
    expect(diceSimilarity("abc", "xyz")).toBe(0);
  });
});

const pdf = (name: string, size = 10) => new File([new Uint8Array(size)], name, { type: "application/pdf" });

describe("buildImportRows", () => {
  const existing = new Map([["ligera", ["Bajo"]]]);

  it("matches, suggests and includes rows; duplicates and unmatched start skipped", () => {
    const { rows, rejected, truncated } = buildImportRows(
      [
        pdf("De musica ligera - bajo.pdf"),
        pdf("Persiana americana - guitarra.pdf"),
        pdf("Ensayo.pdf"),
        new File(["x"], "notas.txt", { type: "text/plain" }),
        new File(["x"], ".DS_Store"),
      ],
      songs,
      existing
    );

    expect(rejected).toEqual(["notas.txt"]);
    expect(truncated).toBe(0);
    expect(rows.map((r) => [r.songId, r.name, r.instrument, r.duplicate, r.include])).toEqual([
      ["ligera", "Bajo", "bass", true, false],
      ["persiana", "Guitarra", "guitar", false, true],
      [null, "Ensayo", "", false, false],
    ]);
    expect(rows.map((r) => r.key)).toEqual(["i1", "i2", "i3"]);
  });

  it("accepts a .pdf without a MIME type and rejects files over 50 MB", () => {
    const big = { name: "Huge.pdf", type: "application/pdf", size: 51 * 1024 * 1024 } as File;
    const { rows, rejected } = buildImportRows([new File(["%PDF"], "Amor.pdf"), big], songs, null);
    expect(rows).toHaveLength(1);
    expect(rejected).toEqual(["Huge.pdf"]);
  });

  it("keeps at most MAX_IMPORT_FILES, counting rows already queued", () => {
    const files = Array.from({ length: 5 }, (_, i) => pdf(`Amor ${i}.pdf`));
    const result = buildImportRows(files, songs, null, { alreadyQueued: MAX_IMPORT_FILES - 2, firstKey: 10 });
    expect(result.rows).toHaveLength(2);
    expect(result.truncated).toBe(3);
    expect(result.rows[0].key).toBe("i11");
  });
});

describe("row edits", () => {
  const existing = new Map([["persiana", ["Guitarra"]]]);
  const [unmatched] = buildImportRows([pdf("Ensayo - guitarra.pdf")], songs, null).rows;

  it("picking a song matches and includes the row and renames it from the title", () => {
    const row = withSong(unmatched, "lamento", songs, existing);
    expect(row).toMatchObject({ songId: "lamento", match: "matched", include: true, name: "Ensayo - guitarra" });
  });

  it("a song that already has that PDF name marks it duplicate and skips it", () => {
    const [persiana] = buildImportRows([pdf("Persiana americana - guitarra.pdf")], songs, null).rows;
    const row = withSong(persiana, "persiana", songs, existing);
    expect(row).toMatchObject({ duplicate: true, include: false });
  });

  it("a typed name survives a song change", () => {
    const named = withName(unmatched, "Guitarra 2", existing);
    expect(withSong(named, "persiana", songs, existing)).toMatchObject({ name: "Guitarra 2", duplicate: false });
  });

  it("clearing the song unmatches and skips the row", () => {
    const row = withSong(withSong(unmatched, "lamento", songs, null), null, songs, null);
    expect(row).toMatchObject({ songId: null, match: "unmatched", include: false });
  });

  it("isDuplicateName ignores accents and case", () => {
    expect(isDuplicateName("guitárra", "persiana", existing)).toBe(true);
    expect(isDuplicateName("Guitarra", "persiana", null)).toBe(false);
  });
});

describe("upload selection", () => {
  const built = buildImportRows(
    [pdf("Amor eterno.pdf"), pdf("Oye.pdf"), pdf("Ensayo.pdf")],
    songs,
    null
  ).rows;

  it("needsAttention flags ambiguous, unmatched, duplicate, failed and nameless rows", () => {
    expect(built.map(needsAttention)).toEqual([false, true, true]);
    expect(needsAttention({ ...built[0], status: "failed" })).toBe(true);
    expect(needsAttention({ ...built[0], name: " " })).toBe(true);
    expect(needsAttention({ ...built[1], status: "done" })).toBe(false);
  });

  it("uploads included rows with a song that aren't done", () => {
    const rows = [built[0], { ...built[1], status: "done" as const }, built[2]];
    expect(rowsToUpload(rows).map((r) => r.key)).toEqual([built[0].key]);
    expect(canUpload(rows)).toBe(true);
    expect(canUpload([{ ...built[0], name: "" }])).toBe(false);
    expect(canUpload([built[2]])).toBe(false);
  });
});

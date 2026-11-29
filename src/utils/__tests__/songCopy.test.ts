import { describe, expect, it } from "vitest";
import {
  copiedKeyOf,
  copyGain,
  editedKeyOf,
  fillFormFromSong,
  originalKeyOnEdit,
  originalKeyToSave,
  songCopyInput,
  pairCopies,
  type CopyableSong,
  type SongFormFields,
} from "../songCopy";

const emptyForm = (): SongFormFields & { hasBackingTracks: boolean } => ({
  title: "",
  artist: "",
  album: "",
  albumArt: "",
  releaseDate: "",
  spotifyUrl: "",
  lyrics: "",
  chords: "",
  key: "",
  tempo: "",
  duration: "",
  timeSignature: "",
  popularity: "",
  energy: "",
  danceability: "",
  tags: "",
  language: "",
  country: "",
  hasBackingTracks: true,
});

const source: CopyableSong = {
  title: "Oye Como Va",
  artist: "Santana",
  album: "Abraxas",
  album_art: "https://img/abraxas.jpg",
  release_date: "1970",
  spotify_url: "https://open.spotify.com/track/x",
  lyrics: "Oye como va…",
  chords: "[Am7] [D9]",
  key: "Bm",
  original_key: "Am",
  tempo: 120,
  duration: 260,
  time_signature: 4,
  popularity: 0,
  energy: 0.7,
  danceability: 0.8,
  tags: ["latin", "opener"],
  language: "es",
  country: "US",
};

describe("fillFormFromSong", () => {
  it("copies every copyable field", () => {
    expect(fillFormFromSong(emptyForm(), source)).toEqual({
      title: "Oye Como Va",
      artist: "Santana",
      album: "Abraxas",
      albumArt: "https://img/abraxas.jpg",
      releaseDate: "1970",
      spotifyUrl: "https://open.spotify.com/track/x",
      lyrics: "Oye como va…",
      chords: "[Am7] [D9]",
      key: "Bm",
      tempo: "120",
      duration: "260",
      timeSignature: "4",
      popularity: "0",
      energy: "0.7",
      danceability: "0.8",
      tags: "latin, opener",
      language: "es",
      country: "US",
      hasBackingTracks: true,
    });
  });

  it("keeps the form's value where the source is empty", () => {
    const form = { ...emptyForm(), title: "oye como va", lyrics: "typed lyrics", tempo: "118", tags: "mine" };
    const filled = fillFormFromSong(form, {
      ...source,
      lyrics: "  ",
      tempo: undefined,
      tags: [],
      chords: undefined,
    });
    expect(filled.title).toBe("Oye Como Va");
    expect(filled.lyrics).toBe("typed lyrics");
    expect(filled.tempo).toBe("118");
    expect(filled.tags).toBe("mine");
    expect(filled.chords).toBe("");
  });

  it("never touches the backing-track checkbox", () => {
    expect(fillFormFromSong({ ...emptyForm(), hasBackingTracks: false }, source).hasBackingTracks).toBe(false);
  });

  it("handles null columns from the database", () => {
    const fromDb = { ...source, album: null, tempo: null } as unknown as CopyableSong;
    const filled = fillFormFromSong({ ...emptyForm(), album: "kept", tempo: "99" }, fromDb);
    expect(filled.album).toBe("kept");
    expect(filled.tempo).toBe("99");
  });
});

describe("copiedKeyOf / originalKeyToSave", () => {
  it("remembers a transposed source", () => {
    expect(copiedKeyOf(source)).toEqual({ key: "Bm", originalKey: "Am" });
  });

  it("is null when the source wasn't transposed", () => {
    expect(copiedKeyOf({ key: "Am", original_key: "Am" })).toBeNull();
    expect(copiedKeyOf({ key: "Am", original_key: undefined })).toBeNull();
    expect(copiedKeyOf({ key: undefined, original_key: "Am" })).toBeNull();
  });

  it("saves the original key while the key is the copied one", () => {
    const copied = copiedKeyOf(source);
    expect(originalKeyToSave(copied, "Bm")).toBe("Am");
    expect(originalKeyToSave(copied, " Bm ")).toBe("Am");
  });

  it("drops it when the key was changed by hand or nothing was copied", () => {
    expect(originalKeyToSave(copiedKeyOf(source), "C")).toBeUndefined();
    expect(originalKeyToSave(null, "Bm")).toBeUndefined();
  });
});

describe("songCopyInput", () => {
  it("builds the insert for the target band with every copyable field", () => {
    expect(songCopyInput(source, 7)).toEqual({
      band_id: 7,
      title: "Oye Como Va",
      artist: "Santana",
      album: "Abraxas",
      album_art: "https://img/abraxas.jpg",
      release_date: "1970",
      spotify_url: "https://open.spotify.com/track/x",
      lyrics: "Oye como va…",
      chords: "[Am7] [D9]",
      key: "Bm",
      original_key: "Am",
      tempo: 120,
      duration: 260,
      time_signature: 4,
      popularity: 0,
      energy: 0.7,
      danceability: 0.8,
      tags: ["latin", "opener"],
      language: "es",
      country: "US",
    });
  });

  it("leaves out empty fields, an untransposed key's original and extra columns", () => {
    const fromDb = {
      ...source,
      album: null,
      lyrics: "  ",
      tempo: null,
      tags: [" "],
      original_key: "Bm",
      has_backing_tracks: true,
      timing_data: { sections: [] },
      id: "src",
      band_id: 8,
    } as unknown as CopyableSong;
    const input = songCopyInput(fromDb, 7);
    expect(input.album).toBeUndefined();
    expect(input.lyrics).toBeUndefined();
    expect(input.tempo).toBeUndefined();
    expect(input.tags).toBeUndefined();
    expect(input.original_key).toBeUndefined();
    expect(input).not.toHaveProperty("has_backing_tracks");
    expect(input).not.toHaveProperty("timing_data");
    expect(input).not.toHaveProperty("id");
    expect(input.band_id).toBe(7);
  });
});

describe("fillFormFromSong — only empty fields (edit modal, Phase 3)", () => {
  it("fills blank fields and keeps every field the form has", () => {
    const form = { ...emptyForm(), title: "Oye como va", key: "Am", lyrics: "mine", tempo: "118", tags: "  " };
    const filled = fillFormFromSong(form, source, { onlyEmpty: true });
    expect(filled.title).toBe("Oye como va");
    expect(filled.key).toBe("Am");
    expect(filled.lyrics).toBe("mine");
    expect(filled.tempo).toBe("118");
    expect(filled.chords).toBe("[Am7] [D9]");
    expect(filled.duration).toBe("260");
    expect(filled.tags).toBe("latin, opener");
    expect(filled.album).toBe("Abraxas");
    expect(filled.hasBackingTracks).toBe(true);
  });

  it("leaves a blank field blank when the source has none", () => {
    const filled = fillFormFromSong(emptyForm(), { ...source, chords: undefined }, { onlyEmpty: true });
    expect(filled.chords).toBe("");
  });
});

describe("fillFormFromSong — language and country", () => {
  it("canonicalises known codes and keeps legacy free text", () => {
    const filled = fillFormFromSong(emptyForm(), { ...source, language: "ES", country: "Panamá" });
    expect(filled.language).toBe("es");
    expect(filled.country).toBe("Panamá");
  });
});

describe("editedKeyOf / originalKeyOnEdit (Phase 3)", () => {
  it("a transposed source brings its original key", () => {
    expect(editedKeyOf(source)).toEqual({ key: "Bm", originalKey: "Am" });
  });

  it("an untransposed source clears the original key", () => {
    expect(editedKeyOf({ key: "Am", original_key: "Am" })).toEqual({ key: "Am", originalKey: null });
    expect(editedKeyOf({ key: "Am", original_key: undefined })).toEqual({ key: "Am", originalKey: null });
  });

  it("is null without a key", () => {
    expect(editedKeyOf({ key: undefined, original_key: "Am" })).toBeNull();
  });

  it("saves the pair while the key is the copied one, leaves it otherwise", () => {
    expect(originalKeyOnEdit({ key: "Bm", originalKey: "Am" }, " Bm ")).toBe("Am");
    expect(originalKeyOnEdit({ key: "Am", originalKey: null }, "Am")).toBeNull();
    expect(originalKeyOnEdit({ key: "Bm", originalKey: "Am" }, "C")).toBeUndefined();
    expect(originalKeyOnEdit(null, "Bm")).toBeUndefined();
  });
});

describe("copyGain (§2.13)", () => {
  it("everything the source has is an add on an empty form; title and artist never count", () => {
    expect(copyGain({ ...emptyForm(), title: "x", artist: "y" }, source)).toEqual({
      adds: [
        "album",
        "albumArt",
        "releaseDate",
        "spotifyUrl",
        "lyrics",
        "chords",
        "key",
        "tempo",
        "duration",
        "timeSignature",
        "popularity",
        "energy",
        "danceability",
        "tags",
        "language",
        "country",
      ],
      changes: [],
    });
  });

  it("splits blank fields (adds) from different values (changes); equal values count as neither", () => {
    const form = { ...emptyForm(), key: "Am", lyrics: "Oye como va…", tempo: "118" };
    const gain = copyGain(form, { title: "Oye", chords: "[Am7]", key: "Bm", lyrics: "Oye como va…", tempo: 120 });
    expect(gain).toEqual({ adds: ["chords"], changes: ["key", "tempo"] });
  });

  it("a source with only a title and artist brings nothing", () => {
    expect(copyGain(emptyForm(), { title: "First Date", artist: "blink-182" })).toEqual({ adds: [], changes: [] });
  });
});

describe("pairCopies (§2.16)", () => {
  const song = (id: string, title: string) => ({ id, title });

  it("pairs by position when the insert answers in order", () => {
    const pairs = pairCopies([song("a", "Uno"), song("b", "Dos")], [song("x", "Uno"), song("y", "Dos")]);
    expect(pairs.map(([s, c]) => `${s.id}>${c.id}`)).toEqual(["a>x", "b>y"]);
  });

  it("falls back to the title when the order differs, and handles repeated titles", () => {
    const pairs = pairCopies(
      [song("a", "Uno"), song("b", "Dos"), song("c", "Uno")],
      [song("x", "Dos"), song("y", "Uno"), song("z", "Uno")]
    );
    expect(pairs.map(([s, c]) => `${s.id}>${c.id}`)).toEqual(["a>y", "b>x", "c>z"]);
  });

  it("leaves out a source with no created row", () => {
    expect(pairCopies([song("a", "Uno"), song("b", "Dos")], [song("x", "Dos")]).map(([s]) => s.id)).toEqual(["b"]);
  });
});

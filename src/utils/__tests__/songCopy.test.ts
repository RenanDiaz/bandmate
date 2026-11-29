import { describe, expect, it } from "vitest";
import {
  copiedKeyOf,
  fillFormFromSong,
  originalKeyToSave,
  songCopyInput,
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

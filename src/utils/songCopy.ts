import type { CreateSongInput, Song } from "../services/songsService";

/**
 * What a song copied from another of the user's bands brings into the
 * new-song form (docs/specs/copy-songs-between-bands.md §2.4–§2.6). Pure.
 *
 * Copied: title, artist, album, album art, release date, Spotify URL, lyrics,
 * chords, key (+ original key), tempo, duration, time signature, popularity,
 * energy, danceability, tags, language, country.
 * Never copied: line timings, sheet music, the backing-track flag.
 */

/** The new-song form's text fields that a copy can fill. */
export interface SongFormFields {
  title: string;
  artist: string;
  album: string;
  albumArt: string;
  releaseDate: string;
  spotifyUrl: string;
  lyrics: string;
  chords: string;
  key: string;
  tempo: string;
  duration: string;
  timeSignature: string;
  popularity: string;
  energy: string;
  danceability: string;
  tags: string;
  language: string;
  country: string;
}

/** The fields of a song that a copy reads. */
export type CopyableSong = Pick<
  Song,
  | "title"
  | "artist"
  | "album"
  | "album_art"
  | "release_date"
  | "spotify_url"
  | "lyrics"
  | "chords"
  | "key"
  | "original_key"
  | "tempo"
  | "duration"
  | "time_signature"
  | "popularity"
  | "energy"
  | "danceability"
  | "tags"
  | "language"
  | "country"
>;

const text = (value: string | null | undefined) => (value && value.trim() ? value : null);
const num = (value: number | null | undefined) => (value === null || value === undefined ? null : String(value));

/**
 * The form with the song's values. A field the song leaves empty keeps what
 * the form had; every other field of the form (the backing-track checkbox)
 * is left alone.
 */
export function fillFormFromSong<F extends SongFormFields>(form: F, song: CopyableSong): F {
  const tags = song.tags?.filter((tag) => tag.trim()).join(", ");
  return {
    ...form,
    title: text(song.title) ?? form.title,
    artist: text(song.artist) ?? form.artist,
    album: text(song.album) ?? form.album,
    albumArt: text(song.album_art) ?? form.albumArt,
    releaseDate: text(song.release_date) ?? form.releaseDate,
    spotifyUrl: text(song.spotify_url) ?? form.spotifyUrl,
    lyrics: text(song.lyrics) ?? form.lyrics,
    chords: text(song.chords) ?? form.chords,
    key: text(song.key) ?? form.key,
    tempo: num(song.tempo) ?? form.tempo,
    duration: num(song.duration) ?? form.duration,
    timeSignature: num(song.time_signature) ?? form.timeSignature,
    popularity: num(song.popularity) ?? form.popularity,
    energy: num(song.energy) ?? form.energy,
    danceability: num(song.danceability) ?? form.danceability,
    tags: text(tags) ?? form.tags,
    language: text(song.language) ?? form.language,
    country: text(song.country) ?? form.country,
  };
}

/** What the form remembers of a copy to save `original_key` (§2.5). */
export interface CopiedKey {
  /** The key the copy put in the form. */
  key: string;
  /** The source's original key before its transposition. */
  originalKey: string;
}

/** The copy's key pair when the source was transposed, else null. */
export function copiedKeyOf(song: Pick<Song, "key" | "original_key">): CopiedKey | null {
  const key = text(song.key);
  const originalKey = text(song.original_key);
  if (!key || !originalKey || key === originalKey) return null;
  return { key, originalKey };
}

/**
 * The `original_key` to save: the source's, while the key field still holds
 * the key the copy brought. A key changed by hand drops it (the chords no
 * longer match a transposition the copy didn't make).
 */
export function originalKeyToSave(copied: CopiedKey | null, formKey: string): string | undefined {
  if (!copied || formKey.trim() !== copied.key) return undefined;
  return copied.originalKey;
}

const optionalText = (value: string | null | undefined) => text(value) ?? undefined;
const optionalNum = (value: number | null | undefined) => (value === null || value === undefined ? undefined : value);

/**
 * The insert for a copy of `song` in band `bandId`, with no form in between
 * (bulk copy, Phase 2). Same fields as `fillFormFromSong`; `original_key` only
 * for a transposed source; never the backing-track flag or line timings.
 */
export function songCopyInput(song: CopyableSong, bandId: number): CreateSongInput {
  const tags = song.tags?.filter((tag) => tag.trim());
  return {
    band_id: bandId,
    title: song.title,
    artist: optionalText(song.artist),
    album: optionalText(song.album),
    album_art: optionalText(song.album_art),
    release_date: optionalText(song.release_date),
    spotify_url: optionalText(song.spotify_url),
    lyrics: optionalText(song.lyrics),
    chords: optionalText(song.chords),
    key: optionalText(song.key),
    original_key: copiedKeyOf(song)?.originalKey,
    tempo: optionalNum(song.tempo),
    duration: optionalNum(song.duration),
    time_signature: optionalNum(song.time_signature),
    popularity: optionalNum(song.popularity),
    energy: optionalNum(song.energy),
    danceability: optionalNum(song.danceability),
    tags: tags && tags.length > 0 ? tags : undefined,
    language: optionalText(song.language),
    country: optionalText(song.country),
  };
}

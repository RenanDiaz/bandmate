import type { CreateSongInput, Song } from "../services/songsService";
import { toSelectValue } from "../lib/isoCodes";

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

/** Each form field and how to read it from a song (null = the song has none). */
const FIELDS: ReadonlyArray<[keyof SongFormFields, (song: CopyableSong) => string | null]> = [
  ["title", (s) => text(s.title)],
  ["artist", (s) => text(s.artist)],
  ["album", (s) => text(s.album)],
  ["albumArt", (s) => text(s.album_art)],
  ["releaseDate", (s) => text(s.release_date)],
  ["spotifyUrl", (s) => text(s.spotify_url)],
  ["lyrics", (s) => text(s.lyrics)],
  ["chords", (s) => text(s.chords)],
  ["key", (s) => text(s.key)],
  ["tempo", (s) => num(s.tempo)],
  ["duration", (s) => num(s.duration)],
  ["timeSignature", (s) => num(s.time_signature)],
  ["popularity", (s) => num(s.popularity)],
  ["energy", (s) => num(s.energy)],
  ["danceability", (s) => num(s.danceability)],
  ["tags", (s) => text(s.tags?.filter((tag) => tag.trim()).join(", "))],
  // The selects hold the canonical code; a legacy free-text value stays as is.
  ["language", (s) => text(toSelectValue("language", s.language))],
  ["country", (s) => text(toSelectValue("region", s.country))],
];

/** A form field a copy can fill, besides the title and artist it was matched on. */
export type CopyField = Exclude<keyof SongFormFields, "title" | "artist">;

/**
 * What copying `song` would do to `form` (§2.13): `adds` the fields the form
 * has blank and the song has, `changes` the ones both have with different
 * values. Title and artist are left out: the song was matched on them. Both
 * empty → the suggestion brings nothing and isn't shown.
 */
export function copyGain(form: SongFormFields, song: CopyableSong): { adds: CopyField[]; changes: CopyField[] } {
  const adds: CopyField[] = [];
  const changes: CopyField[] = [];
  for (const [field, read] of FIELDS) {
    if (field === "title" || field === "artist") continue;
    const value = read(song);
    if (value === null) continue;
    const current = form[field].trim();
    if (current === "") adds.push(field);
    else if (current !== value.trim()) changes.push(field);
  }
  return { adds, changes };
}

/**
 * The form with the song's values. A field the song leaves empty keeps what
 * the form had; every other field of the form (the backing-track checkbox)
 * is left alone. `onlyEmpty` (the edit modal's **Fill empty fields**, §2.11)
 * fills only the fields the form has blank; without it every field the song
 * has replaces the form's (**Use** / **Replace all**).
 */
export function fillFormFromSong<F extends SongFormFields>(
  form: F,
  song: CopyableSong,
  { onlyEmpty = false }: { onlyEmpty?: boolean } = {}
): F {
  const next: F = { ...form };
  for (const [field, read] of FIELDS) {
    const value = read(song);
    if (value === null) continue;
    if (onlyEmpty && form[field].trim() !== "") continue;
    next[field] = value as F[typeof field];
  }
  return next;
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

/**
 * The edit modal's memory of a copy that changed the key field (§2.12):
 * the key it brought and the `original_key` that goes with it (`null` when
 * the source wasn't transposed: saving clears the song's).
 */
export interface EditedKey {
  key: string;
  originalKey: string | null;
}

/** The key pair a copy of `song` brings into the edit modal, or null without a key. */
export function editedKeyOf(song: Pick<Song, "key" | "original_key">): EditedKey | null {
  const key = text(song.key);
  if (!key) return null;
  return { key, originalKey: copiedKeyOf(song)?.originalKey ?? null };
}

/**
 * The `original_key` the edit modal saves: the copy's (a string, or null to
 * clear it) while the key field still holds the copied key; `undefined`
 * (leave the column as it is) when no copy changed the key or the key was
 * changed by hand afterwards.
 */
export function originalKeyOnEdit(edited: EditedKey | null, formKey: string): string | null | undefined {
  if (!edited || formKey.trim() !== edited.key) return undefined;
  return edited.originalKey;
}

/**
 * Each source song with the song a bulk copy created from it (§2.16), to copy
 * its sheet music next. The insert answers in the order it was given, so a
 * row at the same index with the same title is taken first; otherwise the
 * first unpaired row with that title. A source with no such row is left out.
 */
export function pairCopies<S extends { title: string }, C extends { title: string }>(
  sources: readonly S[],
  created: readonly C[]
): Array<[S, C]> {
  const used = new Set<number>();
  const pairs: Array<[S, C]> = [];
  sources.forEach((source, index) => {
    let match = created[index]?.title === source.title && !used.has(index) ? index : -1;
    if (match === -1) match = created.findIndex((row, i) => !used.has(i) && row.title === source.title);
    if (match === -1) return;
    used.add(match);
    pairs.push([source, created[match]]);
  });
  return pairs;
}

/**
 * Name and instrument suggestions from a PDF's file name
 * (docs/specs/sheet-music-management.md §2.8). Pure; the user always sees and
 * can change both before uploading.
 */

/** Lower case, no accents, every run of non-alphanumerics as one space. */
export function normalizeForMatch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Single words, normalized, mapped to `INSTRUMENT_OPTIONS` values. */
const INSTRUMENT_WORDS: Record<string, string> = {
  // guitar
  guitar: "guitar",
  guitars: "guitar",
  guitarra: "guitar",
  guitarras: "guitar",
  gtr: "guitar",
  guit: "guitar",
  // bass
  bass: "bass",
  bajo: "bass",
  bajos: "bass",
  // drums
  drums: "drums",
  drum: "drums",
  bateria: "drums",
  percussion: "drums",
  percusion: "drums",
  // piano / keys
  piano: "piano",
  keys: "piano",
  keyboard: "piano",
  keyboards: "piano",
  teclado: "piano",
  teclados: "piano",
  synth: "piano",
  organ: "piano",
  organo: "piano",
  // vocals
  vocals: "vocals",
  vocal: "vocals",
  voz: "vocals",
  voces: "vocals",
  vox: "vocals",
  // brass / winds
  brass: "brass",
  metales: "brass",
  vientos: "brass",
  horns: "brass",
  trumpet: "brass",
  trompeta: "brass",
  trombone: "brass",
  trombon: "brass",
  sax: "brass",
  saxo: "brass",
  saxophone: "brass",
  saxofon: "brass",
  // strings
  strings: "strings",
  cuerdas: "strings",
  violin: "strings",
  viola: "strings",
  cello: "strings",
  chelo: "strings",
  // full score
  score: "full",
  conductor: "full",
};

/** Two-word phrases, checked before single words. */
const INSTRUMENT_PHRASES: Record<string, string> = {
  "lead sheet": "vocals",
  "full score": "full",
  "partitura general": "full",
};

/**
 * The instrument a file name suggests, or "" when none does. Phrases win over
 * words; among words, the first one in the name wins.
 */
export function guessInstrument(fileName: string): string {
  const normalized = normalizeForMatch(fileName.replace(/\.pdf$/i, ""));
  const padded = ` ${normalized} `;
  for (const [phrase, instrument] of Object.entries(INSTRUMENT_PHRASES)) {
    if (padded.includes(` ${phrase} `)) return instrument;
  }
  for (const word of normalized.split(" ")) {
    const instrument = INSTRUMENT_WORDS[word];
    if (instrument) return instrument;
  }
  return "";
}

/** True when a normalized word names an instrument (used by the import matcher). */
export function isInstrumentWord(word: string): boolean {
  return word in INSTRUMENT_WORDS;
}

/**
 * A display name from a file name: no extension, `_` as spaces, and, when the
 * file starts with the song's title (accents and case ignored), that title and
 * the separator after it removed — "De_musica_ligera - bajo.pdf" for "De
 * música ligera" → "Bajo". With the artist, its words are skipped before the
 * title too ("SODA_Persiana_Americana_GTR" → "GTR"). Falls back to the cleaned
 * file name.
 */
export function suggestSheetMusicName(fileName: string, songTitle?: string, songArtist?: string | null): string {
  const base = fileName
    .replace(/\.pdf$/i, "")
    .replace(/_+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!songTitle) return base;

  const titleWords = normalizeForMatch(songTitle).split(" ").filter(Boolean);
  if (titleWords.length === 0) return base;
  const artistWords = new Set(normalizeForMatch(songArtist ?? "").split(" ").filter(Boolean));

  // Walk the base word by word, matching the title's normalized words.
  const parts = base.split(/([^\p{L}\p{N}]+)/u); // words and separators, alternating
  let matched = 0;
  let index = 0;
  while (index < parts.length && matched < titleWords.length) {
    const word = normalizeForMatch(parts[index]);
    if (word === "") {
      index += 1;
      continue;
    }
    if (word !== titleWords[matched]) {
      // Artist words before the title are skipped
      if (matched === 0 && artistWords.has(word)) {
        index += 1;
        continue;
      }
      return base;
    }
    matched += 1;
    index += 1;
  }
  if (matched < titleWords.length) return base;

  const rest = parts
    .slice(index)
    .join("")
    .replace(/^[\s\-–—:.,()[\]]+/, "")
    .trim()
    // "(guitarra)" after the title: the opening bracket went with the separator
    .replace(/^([^()]*)\)$/, "$1")
    .replace(/^([^[\]]*)\]$/, "$1")
    .trim();
  if (!rest) return base;
  return rest.charAt(0).toLocaleUpperCase() + rest.slice(1);
}

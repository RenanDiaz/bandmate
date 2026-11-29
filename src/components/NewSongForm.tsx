import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { IsoCodeOptions } from "./IsoCodeOptions";
import { normalizeToCode } from "../lib/isoCodes";
import {
  createSong,
  getSongsByIds,
  getSongsForBands,
  type CreateSongInput,
  type Song,
  type SongMatchRow,
} from "../services/songsService";
import { metadataService } from "../services/metadataService";
import styled from "styled-components";
import { theme } from "../theme";
import { selectChevron } from "./ui/fields";
import { useToast } from "../context/useToast";
import { useBandContext } from "../context/useBandContext";
import { useLatest } from "../hooks/useLatest";
import { findDuplicateSong, findSongMatches } from "../utils/songMatch";
import { copiedKeyOf, fillFormFromSong, originalKeyToSave, type CopiedKey } from "../utils/songCopy";
import { SongCopySuggestions, type CopySuggestion } from "./songs/SongCopySuggestions";

interface Props {
  bandId: number;
  /** This band's songs, for the duplicate warning (no second read). */
  bandSongs: Pick<Song, "id" | "title" | "artist">[];
  onSongCreated: () => void;
}

/** The song the form was last filled from (copy from another band). */
interface CopiedFrom {
  id: string;
  bandName: string;
  key: CopiedKey | null;
}

export const NewSongForm = ({ bandId, bandSongs, onSongCreated }: Props) => {
  const { t } = useTranslation();
  const toast = useToast();
  const { bands } = useBandContext();
  const [formData, setFormData] = useState({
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
    hasBackingTracks: false,
  });
  const [isExpanded, setIsExpanded] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isFetchingMetadata, setIsFetchingMetadata] = useState(false);
  const [metadataFetched, setMetadataFetched] = useState(false);

  // Copy from your other bands (docs/specs/copy-songs-between-bands.md).
  const otherBandIds = useMemo(
    () => bands.filter((band) => band.id !== bandId).map((band) => band.id).sort((a, b) => a - b),
    [bands, bandId]
  );
  const otherBandKey = otherBandIds.join(",");
  const bandNameById = useMemo(() => new Map(bands.map((band) => [band.id, band.name])), [bands]);
  // Keyed by the band ids they were read for, so a band switch never shows stale rows.
  const [otherSongsRead, setOtherSongsRead] = useState<{ key: string; rows: SongMatchRow[] } | null>(null);
  const otherSongs = useMemo(
    () => (otherSongsRead?.key === otherBandKey ? otherSongsRead.rows : []),
    [otherSongsRead, otherBandKey]
  );
  const [fullRows, setFullRows] = useState<Record<string, Song>>({});
  const fullRowsRef = useLatest(fullRows);
  const [copiedFrom, setCopiedFrom] = useState<CopiedFrom | null>(null);
  const [loadingCopyId, setLoadingCopyId] = useState<string | null>(null);

  // One light read of the other bands' songs each time the form opens; users
  // with one band never make it. A failure only hides the suggestions (§2.9).
  useEffect(() => {
    if (!isExpanded || otherBandKey === "") return;
    let cancelled = false;
    getSongsForBands(otherBandKey.split(",").map(Number))
      .then((rows) => {
        if (!cancelled) setOtherSongsRead({ key: otherBandKey, rows });
      })
      .catch((error) => {
        console.warn("Could not load your other bands' songs:", error);
      });
    return () => {
      cancelled = true;
    };
  }, [isExpanded, otherBandKey]);

  const matches = useMemo(
    () => findSongMatches(formData.title, formData.artist, otherSongs),
    [formData.title, formData.artist, otherSongs]
  );
  const matchKey = matches.map((match) => match.song.id).join(",");

  // Full rows of the shown suggestions: what they carry, and the copy itself.
  useEffect(() => {
    const missing = matchKey ? matchKey.split(",").filter((id) => !fullRowsRef.current[id]) : [];
    if (missing.length === 0) return;
    getSongsByIds(missing)
      .then((rows) => setFullRows((prev) => ({ ...prev, ...Object.fromEntries(rows.map((row) => [row.id, row])) })))
      .catch(() => {
        // Quiet: the suggestion shows without what it carries; Use retries.
      });
  }, [matchKey, fullRowsRef]);

  const suggestions: CopySuggestion[] = matches.map(({ song }) => {
    const full = fullRows[song.id];
    return {
      id: song.id,
      bandName: bandNameById.get(song.band_id) ?? "",
      title: song.title,
      artist: song.artist,
      key: song.key,
      tempo: song.tempo,
      carries: full ? { lyrics: Boolean(full.lyrics?.trim()), chords: Boolean(full.chords?.trim()) } : null,
    };
  });

  const duplicate = useMemo(
    () => findDuplicateSong(formData.title, formData.artist, bandSongs),
    [formData.title, formData.artist, bandSongs]
  );

  const handleUseCopy = async (id: string) => {
    let row: Song | undefined = fullRows[id];
    if (!row) {
      setLoadingCopyId(id);
      try {
        row = (await getSongsByIds([id]))[0];
      } catch {
        row = undefined;
      } finally {
        setLoadingCopyId(null);
      }
      if (!row) {
        toast.error(t("songs.copy.useError"));
        return;
      }
      const loaded = row;
      setFullRows((prev) => ({ ...prev, [id]: loaded }));
    }
    const source = row;
    setFormData((prev) => fillFormFromSong(prev, source));
    setCopiedFrom({ id, bandName: bandNameById.get(source.band_id) ?? "", key: copiedKeyOf(source) });
    setMetadataFetched(false);
  };

  const handleFetchMetadata = async () => {
    if (!formData.title.trim()) {
      toast.warning(t("songs.enterTitleFirst"));
      return;
    }

    setIsFetchingMetadata(true);
    try {
      const metadata = await metadataService.getSongMetadata(
        formData.title.trim(),
        formData.artist.trim() || undefined
      );

      if (metadata) {
        setFormData((prev) => ({
          ...prev,
          artist: metadata.artist || prev.artist,
          album: metadata.album || prev.album,
          albumArt: metadata.albumArt || prev.albumArt,
          releaseDate: metadata.releaseDate || prev.releaseDate,
          spotifyUrl: metadata.spotifyUrl || prev.spotifyUrl,
          // An unknown or non-standard code (MusicBrainz XW, SU…) leaves it as it was.
          country: normalizeToCode("region", metadata.country) ?? prev.country,
          lyrics: metadata.lyrics || prev.lyrics,
          key: metadata.key || prev.key,
          tempo: metadata.tempo ? metadata.tempo.toString() : prev.tempo,
          duration: metadata.duration ? metadata.duration.toString() : prev.duration,
          timeSignature: metadata.timeSignature
            ? metadata.timeSignature.toString()
            : prev.timeSignature,
          popularity: metadata.popularity != null
            ? metadata.popularity.toString()
            : prev.popularity,
          danceability: metadata.danceability
            ? metadata.danceability.toString()
            : prev.danceability,
        }));
        setMetadataFetched(true);

        // Show user which sources were used
        const sources = [];
        if (metadata.sources.basic === 'spotify') sources.push('Spotify');
        if (metadata.sources.basic === 'musicbrainz') sources.push('MusicBrainz');
        if (metadata.sources.audio === 'acousticbrainz') sources.push('AcousticBrainz');
        if (metadata.sources.lyrics === 'lyricsovh') sources.push('Lyrics.ovh');

        if (sources.length > 0) {
          console.log(`✅ Metadata loaded from: ${sources.join(' + ')}`);
        }

        // Show additional info about what was found
        if (metadata.country) console.log(`🌍 Country: ${metadata.country}`);
        if (metadata.lyrics) console.log(`📝 Lyrics: ${metadata.lyrics.length} characters`);
        if (metadata.genre) console.log(`🎸 Genre: ${metadata.genre}`);
      } else {
        toast.warning(t("songs.songNotFound"));
      }
    } catch (error) {
      console.error("Failed to fetch metadata:", error);
      toast.error(t("songs.fetchMetadataError"));
    } finally {
      setIsFetchingMetadata(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim()) return;

    setIsSubmitting(true);
    try {
      const songInput: CreateSongInput = {
        title: formData.title.trim(),
        band_id: bandId,
        artist: formData.artist.trim() || undefined,
        album: formData.album.trim() || undefined,
        album_art: formData.albumArt.trim() || undefined,
        release_date: formData.releaseDate.trim() || undefined,
        spotify_url: formData.spotifyUrl.trim() || undefined,
        lyrics: formData.lyrics.trim() || undefined,
        chords: formData.chords.trim() || undefined,
        key: formData.key.trim() || undefined,
        original_key: originalKeyToSave(copiedFrom?.key ?? null, formData.key),
        tempo: formData.tempo ? parseInt(formData.tempo, 10) : undefined,
        duration: formData.duration ? parseInt(formData.duration, 10) : undefined,
        time_signature: formData.timeSignature ? parseInt(formData.timeSignature, 10) : undefined,
        popularity: formData.popularity ? parseInt(formData.popularity, 10) : undefined,
        energy: formData.energy ? parseFloat(formData.energy) : undefined,
        danceability: formData.danceability ? parseFloat(formData.danceability) : undefined,
        tags: formData.tags.trim()
          ? formData.tags
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean)
          : undefined,
        language: formData.language.trim() || undefined,
        country: formData.country.trim() || undefined,
        has_backing_tracks: formData.hasBackingTracks,
      };

      await createSong(songInput);
      setFormData({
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
        hasBackingTracks: false,
      });
      setIsExpanded(false);
      setMetadataFetched(false);
      setCopiedFrom(null);
      onSongCreated();
    } catch (error) {
      console.error("Failed to create song:", error);
      toast.error(t("songs.createError"));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isExpanded) {
    return (
      <ExpandButton onClick={() => setIsExpanded(true)}>
        <i className="bi bi-plus-circle"></i>
        {t("songs.addNewSong")}
      </ExpandButton>
    );
  }

  return (
    <FormCard>
      <FormHeader>
        <FormTitle>
          <i className="bi bi-plus-circle"></i>
          {t("songs.addNewSong")}
        </FormTitle>
        <CloseButton onClick={() => setIsExpanded(false)} type="button" aria-label="Close form">
          <i className="bi bi-x"></i>
        </CloseButton>
      </FormHeader>

      <Form onSubmit={handleSubmit}>
        <FormRow>
          <FormGroup>
            <Label htmlFor="songTitle">
              {t("songs.songTitle")} <Required>*</Required>
            </Label>
            <Input
              id="songTitle"
              placeholder={t("songs.placeholders.enterTitle")}
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              required
              autoFocus
              disabled={isSubmitting}
            />
          </FormGroup>

          <FormGroup>
            <Label htmlFor="songArtist">{t("songs.artistPerformer")}</Label>
            <Input
              id="songArtist"
              placeholder={t("songs.placeholders.artistExample")}
              value={formData.artist}
              onChange={(e) => {
                setFormData({ ...formData, artist: e.target.value });
                setMetadataFetched(false);
              }}
              disabled={isSubmitting}
            />
          </FormGroup>
        </FormRow>

        <SongCopySuggestions
          suggestions={suggestions}
          copiedId={copiedFrom?.id ?? null}
          copiedBandName={copiedFrom?.bandName ?? null}
          duplicate={duplicate}
          loadingId={loadingCopyId}
          disabled={isSubmitting}
          onUse={handleUseCopy}
        />

        <CheckboxGroup>
          <CheckboxLabel htmlFor="hasBackingTracks">
            <CheckboxInput
              type="checkbox"
              id="hasBackingTracks"
              checked={formData.hasBackingTracks}
              onChange={(e) => setFormData({ ...formData, hasBackingTracks: e.target.checked })}
              disabled={isSubmitting}
            />
            <CheckboxText>
              <i className="bi bi-headphones"></i>
              {t("songs.hasBackingTracks")}
            </CheckboxText>
          </CheckboxLabel>
        </CheckboxGroup>

        {metadataService.isAvailable() && (
          <MetadataSection>
            <FetchButton
              type="button"
              onClick={handleFetchMetadata}
              disabled={!formData.title.trim() || isFetchingMetadata || isSubmitting}
            >
              {isFetchingMetadata ? (
                <>
                  <Spinner />
                  {t("songs.fetchingMetadata")}
                </>
              ) : metadataFetched ? (
                <>
                  <i className="bi bi-check-circle-fill"></i>
                  {t("songs.metadataLoaded")}
                </>
              ) : (
                <>
                  <i className="bi bi-music-note-list"></i>
                  {t("songs.fetchMetadata")}
                </>
              )}
            </FetchButton>
            {metadataFetched && (
              <SuccessMessage>
                <i className="bi bi-info-circle"></i>
                {t("songs.metadataSuccess")}
              </SuccessMessage>
            )}
          </MetadataSection>
        )}

        <FormRow>
          {formData.album && (
            <FormGroup>
              <Label htmlFor="songAlbum">
                <i className="bi bi-disc"></i>
                {t("songs.album")}
              </Label>
              <Input
                id="songAlbum"
                value={formData.album}
                onChange={(e) => setFormData({ ...formData, album: e.target.value })}
                disabled={isSubmitting}
                readOnly
              />
            </FormGroup>
          )}

          {formData.releaseDate && (
            <FormGroup>
              <Label htmlFor="songReleaseYear">
                <i className="bi bi-calendar"></i>
                {t("songs.releaseYear")}
              </Label>
              <Input
                id="songReleaseYear"
                value={formData.releaseDate}
                onChange={(e) => setFormData({ ...formData, releaseDate: e.target.value })}
                disabled={isSubmitting}
                readOnly
              />
            </FormGroup>
          )}
        </FormRow>

        <SectionDivider>{t("songs.musicalDetails")}</SectionDivider>

        <FormRow>
          <FormGroup>
            <Label htmlFor="songKey">
              <i className="bi bi-music-note-beamed"></i>
              Key
            </Label>
            <Select
              id="songKey"
              value={formData.key}
              onChange={(e) => setFormData({ ...formData, key: e.target.value })}
              disabled={isSubmitting}
            >
              <option value="">Select key</option>
              <optgroup label="Major Keys">
                <option value="C">C Major</option>
                <option value="C#">C# Major</option>
                <option value="Db">Db Major</option>
                <option value="D">D Major</option>
                <option value="D#">D# Major</option>
                <option value="Eb">Eb Major</option>
                <option value="E">E Major</option>
                <option value="F">F Major</option>
                <option value="F#">F# Major</option>
                <option value="Gb">Gb Major</option>
                <option value="G">G Major</option>
                <option value="G#">G# Major</option>
                <option value="Ab">Ab Major</option>
                <option value="A">A Major</option>
                <option value="A#">A# Major</option>
                <option value="Bb">Bb Major</option>
                <option value="B">B Major</option>
              </optgroup>
              <optgroup label="Minor Keys">
                <option value="Cm">C Minor</option>
                <option value="C#m">C# Minor</option>
                <option value="Dm">D Minor</option>
                <option value="D#m">D# Minor</option>
                <option value="Ebm">Eb Minor</option>
                <option value="Em">E Minor</option>
                <option value="Fm">F Minor</option>
                <option value="F#m">F# Minor</option>
                <option value="Gm">G Minor</option>
                <option value="G#m">G# Minor</option>
                <option value="Am">A Minor</option>
                <option value="A#m">A# Minor</option>
                <option value="Bbm">Bb Minor</option>
                <option value="Bm">B Minor</option>
              </optgroup>
            </Select>
          </FormGroup>

          <FormGroup>
            <Label htmlFor="songTempo">
              <i className="bi bi-speedometer2"></i>
              Tempo (BPM)
            </Label>
            <Input
              id="songTempo"
              type="number"
              placeholder="e.g., 120"
              value={formData.tempo}
              onChange={(e) => setFormData({ ...formData, tempo: e.target.value })}
              disabled={isSubmitting}
              min="1"
              max="300"
            />
          </FormGroup>

          <FormGroup>
            <Label htmlFor="songDuration">
              <i className="bi bi-clock"></i>
              Duration (seconds)
            </Label>
            <Input
              id="songDuration"
              type="number"
              placeholder="e.g., 180"
              value={formData.duration}
              onChange={(e) => setFormData({ ...formData, duration: e.target.value })}
              disabled={isSubmitting}
              min="1"
            />
          </FormGroup>
        </FormRow>

        <FormRow>
          <FormGroup>
            <Label htmlFor="songPopularity">
              <i className="bi bi-graph-up-arrow"></i>
              Popularity
            </Label>
            <Input
              id="songPopularity"
              type="number"
              step="1"
              placeholder="0 - 100"
              value={formData.popularity}
              onChange={(e) => setFormData({ ...formData, popularity: e.target.value })}
              disabled={isSubmitting}
              min="0"
              max="100"
            />
            <HelperText>Popularity from 0 (least popular) to 100 (most popular)</HelperText>
          </FormGroup>

          <FormGroup>
            <Label htmlFor="songEnergy">
              <i className="bi bi-lightning-charge"></i>
              Energy
            </Label>
            <Input
              id="songEnergy"
              type="number"
              step="0.01"
              placeholder="0.0 - 1.0"
              value={formData.energy}
              onChange={(e) => setFormData({ ...formData, energy: e.target.value })}
              disabled={isSubmitting}
              min="0"
              max="1"
            />
            <HelperText>Energy level from 0.0 (low) to 1.0 (high)</HelperText>
          </FormGroup>

          <FormGroup>
            <Label htmlFor="songDanceability">
              <i className="bi bi-soundwave"></i>
              Danceability
            </Label>
            <Input
              id="songDanceability"
              type="number"
              step="0.01"
              placeholder="0.0 - 1.0"
              value={formData.danceability}
              onChange={(e) => setFormData({ ...formData, danceability: e.target.value })}
              disabled={isSubmitting}
              min="0"
              max="1"
            />
            <HelperText>Danceability from 0.0 (not suitable) to 1.0 (very danceable)</HelperText>
          </FormGroup>
        </FormRow>

        <FormGroup>
          <Label htmlFor="songTags">
            <i className="bi bi-tags"></i>
            Tags / Categories
          </Label>
          <Input
            id="songTags"
            placeholder="e.g., Rock, Ballad, Encore"
            value={formData.tags}
            onChange={(e) => setFormData({ ...formData, tags: e.target.value })}
            disabled={isSubmitting}
          />
          <HelperText>Separate multiple tags with commas</HelperText>
        </FormGroup>

        <FormRow>
          <FormGroup>
            <Label htmlFor="songLanguage">
              <i className="bi bi-translate"></i>
              {t("songs.language")}
            </Label>
            <Select
              id="songLanguage"
              value={formData.language}
              onChange={(e) => setFormData({ ...formData, language: e.target.value })}
              disabled={isSubmitting}
            >
              <IsoCodeOptions kind="language" value={formData.language} />
            </Select>
          </FormGroup>

          <FormGroup>
            <Label htmlFor="songCountry">
              <i className="bi bi-globe-americas"></i>
              {t("songs.country")}
            </Label>
            <Select
              id="songCountry"
              value={formData.country}
              onChange={(e) => setFormData({ ...formData, country: e.target.value })}
              disabled={isSubmitting}
            >
              <IsoCodeOptions kind="region" value={formData.country} />
            </Select>
          </FormGroup>
        </FormRow>

        <FormGroup>
          <Label htmlFor="songChords">
            <i className="bi bi-music-note"></i>
            Chords
          </Label>
          <TextArea
            id="songChords"
            rows={4}
            placeholder="Enter chord progression (e.g., C  G  Am  F)"
            value={formData.chords}
            onChange={(e) => setFormData({ ...formData, chords: e.target.value })}
            disabled={isSubmitting}
          />
          <HelperText>Tip: Use spaces or line breaks to organize chord changes</HelperText>
        </FormGroup>

        <FormGroup>
          <Label htmlFor="songLyrics">
            <i className="bi bi-file-text"></i>
            Lyrics
          </Label>
          <TextArea
            id="songLyrics"
            rows={6}
            placeholder="Enter song lyrics..."
            value={formData.lyrics}
            onChange={(e) => setFormData({ ...formData, lyrics: e.target.value })}
            disabled={isSubmitting}
          />
        </FormGroup>

        <FormActions>
          <CancelButton type="button" onClick={() => setIsExpanded(false)} disabled={isSubmitting}>
            {t("common.cancel")}
          </CancelButton>
          <SubmitButton type="submit" disabled={!formData.title.trim() || isSubmitting}>
            {isSubmitting ? (
              <>
                <Spinner />
                {t("common.saving")}
              </>
            ) : (
              <>
                <i className="bi bi-check-circle"></i>
                {t("songs.saveSong")}
              </>
            )}
          </SubmitButton>
        </FormActions>
      </Form>
    </FormCard>
  );
};

// Styled Components

const ExpandButton = styled.button`
  width: 100%;
  background: var(--color-bg-secondary);
  border: 2px dashed var(--color-border);
  color: ${theme.colors.brand.primary};
  padding: ${theme.space[5]} ${theme.space[6]};
  border-radius: ${theme.radius.lg};
  font-size: ${theme.fontSizes.body};
  font-weight: ${theme.fontWeights.semibold};
  cursor: pointer;
  transition: all ${theme.transitions.base} ease;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: ${theme.space[2]};
  margin-bottom: ${theme.space[6]};

  i {
    font-size: ${theme.fontSizes.h3};
  }

  &:hover {
    background: var(--color-bg-tertiary);
    border-color: ${theme.colors.brand.primary};
    border-style: solid;
    transform: translateY(-2px);
  }

  &:active {
    transform: translateY(0);
  }
`;

const FormCard = styled.div`
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.lg};
  padding: ${theme.space[6]};
  margin-bottom: ${theme.space[6]};
  box-shadow: var(--shadow-md);
`;

const FormHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: ${theme.space[5]};
  padding-bottom: ${theme.space[4]};
  border-bottom: 1px solid var(--color-border);
`;

const FormTitle = styled.h3`
  font-size: ${theme.fontSizes.h3};
  font-weight: ${theme.fontWeights.semibold};
  color: var(--color-text-primary);
  margin: 0;
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};

  i {
    color: ${theme.colors.brand.primary};
    font-size: ${theme.fontSizes.h2};
  }
`;

const CloseButton = styled.button`
  background: transparent;
  border: none;
  color: var(--color-text-tertiary);
  width: 32px;
  height: 32px;
  border-radius: ${theme.radius.base};
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all ${theme.transitions.fast} ease;
  font-size: ${theme.fontSizes.h2};

  &:hover {
    background: var(--color-bg-elevated);
    color: var(--color-text-primary);
  }
`;

const Form = styled.form`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[4]};
`;

const FormRow = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: ${theme.space[4]};

  @media (max-width: ${theme.breakpoints.md}) {
    grid-template-columns: 1fr;
  }
`;

const FormGroup = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[2]};
  /* A grid item: without this, a select with long options (country,
     language) keeps the column as wide as its longest option on phones. */
  min-width: 0;
`;

const Label = styled.label`
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.medium};
  color: var(--color-text-primary);
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};

  i {
    color: ${theme.colors.brand.primary};
  }
`;

const Required = styled.span`
  color: ${theme.colors.semantic.error};
`;

const Input = styled.input`
  background: var(--color-bg-primary);
  border: 1px solid var(--color-border);
  color: var(--color-text-primary);
  padding: ${theme.space[3]} ${theme.space[4]};
  border-radius: ${theme.radius.base};
  font-size: ${theme.fontSizes.body};
  transition: all ${theme.transitions.fast} ease;
  font-family: ${theme.fonts.sans};

  &::placeholder {
    color: var(--color-text-tertiary);
  }

  &:focus {
    outline: none;
    border-color: ${theme.colors.brand.primary};
    box-shadow: 0 0 0 3px rgba(139, 92, 246, 0.1);
  }

  &:hover:not(:focus):not(:disabled) {
    border-color: var(--color-border-strong);
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
`;

const Select = styled.select`
  max-width: 100%;
  background: var(--color-bg-primary);
  border: 1px solid var(--color-border);
  color: var(--color-text-primary);
  padding: ${theme.space[3]} ${theme.space[4]};
  border-radius: ${theme.radius.base};
  font-size: ${theme.fontSizes.body};
  transition: all ${theme.transitions.fast} ease;
  font-family: ${theme.fonts.sans};
  cursor: pointer;
  height: 48px;
  line-height: 1.5;
  ${selectChevron()}

  &:focus {
    outline: none;
    border-color: ${theme.colors.brand.primary};
    box-shadow: 0 0 0 3px rgba(139, 92, 246, 0.1);
  }

  &:hover:not(:focus):not(:disabled) {
    border-color: var(--color-border-strong);
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
`;

const TextArea = styled.textarea`
  background: var(--color-bg-primary);
  border: 1px solid var(--color-border);
  color: var(--color-text-primary);
  padding: ${theme.space[3]} ${theme.space[4]};
  border-radius: ${theme.radius.base};
  font-size: ${theme.fontSizes.body};
  transition: all ${theme.transitions.fast} ease;
  font-family: ${theme.fonts.mono};
  resize: vertical;
  min-height: 80px;
  line-height: ${theme.lineHeights.relaxed};

  &::placeholder {
    color: var(--color-text-tertiary);
    font-family: ${theme.fonts.sans};
  }

  &:focus {
    outline: none;
    border-color: ${theme.colors.brand.primary};
    box-shadow: 0 0 0 3px rgba(139, 92, 246, 0.1);
  }

  &:hover:not(:focus):not(:disabled) {
    border-color: var(--color-border-strong);
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
`;

const HelperText = styled.span`
  font-size: ${theme.fontSizes.bodyXs};
  color: var(--color-text-tertiary);
  font-style: italic;
`;

const FormActions = styled.div`
  display: flex;
  gap: ${theme.space[3]};
  margin-top: ${theme.space[2]};

  @media (max-width: ${theme.breakpoints.sm}) {
    flex-direction: column-reverse;
  }
`;

const CancelButton = styled.button`
  flex: 1;
  background: transparent;
  border: 1px solid var(--color-border);
  color: var(--color-text-primary);
  padding: ${theme.space[3]} ${theme.space[6]};
  border-radius: ${theme.radius.base};
  font-size: ${theme.fontSizes.body};
  font-weight: ${theme.fontWeights.medium};
  cursor: pointer;
  transition: all ${theme.transitions.fast} ease;

  &:hover:not(:disabled) {
    background: var(--color-bg-elevated);
    border-color: var(--color-border-strong);
  }

  &:active:not(:disabled) {
    transform: scale(0.98);
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
`;

const SubmitButton = styled.button`
  flex: 2;
  background: ${theme.colors.brand.primary};
  border: none;
  color: white;
  padding: ${theme.space[3]} ${theme.space[6]};
  border-radius: ${theme.radius.base};
  font-size: ${theme.fontSizes.body};
  font-weight: ${theme.fontWeights.semibold};
  cursor: pointer;
  transition: all ${theme.transitions.fast} ease;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: ${theme.space[2]};

  i {
    font-size: ${theme.fontSizes.bodyLg};
  }

  &:hover:not(:disabled) {
    background: ${theme.colors.brand.primaryHover};
    transform: translateY(-1px);
    box-shadow: var(--shadow-md);
  }

  &:active:not(:disabled) {
    transform: translateY(0);
  }

  &:disabled {
    background: var(--color-bg-elevated);
    color: var(--color-text-disabled);
    cursor: not-allowed;
  }
`;

const Spinner = styled.span`
  width: 16px;
  height: 16px;
  border: 2px solid rgba(255, 255, 255, 0.3);
  border-top-color: white;
  border-radius: 50%;
  animation: spin 0.6s linear infinite;

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
`;

const MetadataSection = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${theme.space[2]};
  padding: ${theme.space[4]};
  background: var(--color-bg-primary);
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.base};
`;

const FetchButton = styled.button`
  /* Same look as the edit modal's button (EditSongModal) */
  background: linear-gradient(135deg, ${theme.colors.brand.primary}, ${theme.colors.brand.primaryHover});
  border: none;
  color: white;
  padding: ${theme.space[3]} ${theme.space[4]};
  border-radius: ${theme.radius.base};
  font-size: ${theme.fontSizes.body};
  font-weight: ${theme.fontWeights.semibold};
  cursor: pointer;
  transition: all ${theme.transitions.fast} ease;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: ${theme.space[2]};
  box-shadow: 0 2px 8px rgba(139, 92, 246, 0.2);

  i {
    font-size: ${theme.fontSizes.bodyLg};
  }

  &:hover:not(:disabled) {
    transform: translateY(-1px);
    box-shadow: 0 4px 12px rgba(139, 92, 246, 0.3);
  }

  &:active:not(:disabled) {
    transform: translateY(0);
  }

  &:disabled {
    background: var(--color-bg-elevated);
    color: var(--color-text-disabled);
    cursor: not-allowed;
    opacity: 0.6;
  }
`;

const SuccessMessage = styled.div`
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};
  color: ${theme.colors.semantic.success};
  font-size: ${theme.fontSizes.bodySm};
  padding: ${theme.space[2]} 0;

  i {
    font-size: ${theme.fontSizes.body};
  }
`;

const CheckboxGroup = styled.div`
  background: var(--color-bg-primary);
  border: 1px solid var(--color-border);
  border-radius: ${theme.radius.base};
  padding: ${theme.space[4]};
`;

const CheckboxLabel = styled.label`
  display: flex;
  align-items: center;
  gap: ${theme.space[3]};
  cursor: pointer;
  user-select: none;
`;

const CheckboxInput = styled.input`
  width: 20px;
  height: 20px;
  cursor: pointer;
  accent-color: ${theme.colors.brand.primary};
  flex-shrink: 0;

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
`;

const CheckboxText = styled.span`
  color: var(--color-text-primary);
  font-size: ${theme.fontSizes.body};
  font-weight: ${theme.fontWeights.medium};
  display: flex;
  align-items: center;
  gap: ${theme.space[2]};

  i {
    color: ${theme.colors.brand.primary};
    font-size: ${theme.fontSizes.bodyLg};
  }
`;

const SectionDivider = styled.div`
  font-size: ${theme.fontSizes.bodySm};
  font-weight: ${theme.fontWeights.semibold};
  color: var(--color-text-secondary);
  text-transform: uppercase;
  letter-spacing: ${theme.letterSpacing.wide};
  padding: ${theme.space[3]} 0 ${theme.space[2]} 0;
  border-bottom: 1px solid var(--color-border);
  margin-top: ${theme.space[2]};
`;

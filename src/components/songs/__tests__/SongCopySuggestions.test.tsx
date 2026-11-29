import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { createTestI18n } from "../../../test/i18n";
import { SongCopySuggestions, type CopySuggestion } from "../SongCopySuggestions";

const i18n = createTestI18n();
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

const suggestion = (patch: Partial<CopySuggestion> = {}): CopySuggestion => ({
  id: "s1",
  bandName: "Los Lunes",
  title: "Oye Como Va",
  artist: "Santana",
  key: "Am",
  tempo: 120,
  carries: { lyrics: true, chords: true },
  ...patch,
});

function render(props: Partial<React.ComponentProps<typeof SongCopySuggestions>> = {}) {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <SongCopySuggestions
        suggestions={[]}
        copiedId={null}
        copiedBandName={null}
        duplicate={null}
        loadingId={null}
        disabled={false}
        onUse={() => {}}
        {...props}
      />
    </I18nextProvider>
  );
}

describe("SongCopySuggestions", () => {
  it("renders nothing without suggestions, duplicate or copy", () => {
    expect(render()).toBe("");
  });

  it("lists each suggestion with band, key, BPM, what it carries and Use", () => {
    const html = render({ suggestions: [suggestion()] });
    expect(text(html)).toContain("In your other bands");
    expect(text(html)).toContain("Oye Como Va — Santana Los Lunes · Am · 120 BPM · lyrics · chords Use");
    expect(html).toContain('aria-label="Fill the form with Oye Como Va from Los Lunes"');
  });

  it("omits what the row lacks or hasn't loaded", () => {
    const html = text(
      render({ suggestions: [suggestion({ artist: null, key: null, tempo: null, carries: null })] })
    );
    expect(html).toContain("Oye Como Va Los Lunes Use");
    expect(html).not.toContain("lyrics");

    const onlyLyrics = text(render({ suggestions: [suggestion({ carries: { lyrics: true, chords: false } })] }));
    expect(onlyLyrics).toContain("· lyrics Use");
    expect(onlyLyrics).not.toContain("chords");
  });

  it("shows the used suggestion as copied, with the hint", () => {
    const html = text(
      render({ suggestions: [suggestion(), suggestion({ id: "s2", bandName: "Otra" })], copiedId: "s1", copiedBandName: "Los Lunes" })
    );
    expect(html).toContain("chords Copied");
    expect(html).toContain("Otra · Am · 120 BPM · lyrics · chords Use");
    expect(html).toContain("Filled from Los Lunes. Line timings, sheet music and the backing-track setting aren't copied.");
  });

  it("keeps the hint after the suggestions are gone", () => {
    expect(text(render({ copiedBandName: "Los Lunes" }))).toContain("Filled from Los Lunes.");
  });

  it("disables Use while a row loads or the form is busy", () => {
    const loading = render({ suggestions: [suggestion(), suggestion({ id: "s2" })], loadingId: "s1" });
    expect(loading.match(/disabled=""/g)).toHaveLength(2);
    expect(render({ suggestions: [suggestion()], disabled: true })).toContain('disabled=""');
  });

  it("warns about a duplicate in this band", () => {
    expect(text(render({ duplicate: { title: "Oye Como Va", artist: "Santana" } }))).toBe(
      "Already in this band: Oye Como Va — Santana"
    );
    expect(text(render({ duplicate: { title: "Oye" } }))).toBe("Already in this band: Oye");
  });
});

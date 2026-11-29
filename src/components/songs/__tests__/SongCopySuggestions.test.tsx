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
  gain: { adds: ["chords", "lyrics"], changes: [] },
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

  it("lists each suggestion with band, key, BPM, what it adds (most useful first) and Use", () => {
    const html = render({ suggestions: [suggestion()] });
    expect(text(html)).toContain("In your other bands");
    expect(text(html)).toContain("Oye Como Va — Santana Los Lunes · Am · 120 BPM Adds lyrics, chords Use");
    expect(html).toContain('aria-label="Fill the form with Oye Como Va from Los Lunes"');
  });

  it("shows what it changes, and at most four fields plus a count", () => {
    const html = text(
      render({
        suggestions: [
          suggestion({
            gain: { adds: ["tempo", "album", "duration", "chords", "country", "tags"], changes: ["key"] },
          }),
        ],
      })
    );
    expect(html).toContain("Adds chords, tempo, duration, tags, 2 more · Changes key");
  });

  it("hides suggestions that haven't loaded or bring nothing (§2.13)", () => {
    expect(render({ suggestions: [suggestion({ gain: null })] })).toBe("");
    expect(render({ suggestions: [suggestion({ gain: { adds: [], changes: [] } })] })).toBe("");
    const one = text(
      render({
        suggestions: [suggestion({ gain: { adds: [], changes: [] } }), suggestion({ id: "s2", bandName: "Otra" })],
      })
    );
    expect(one).toContain("Otra");
    expect(one).not.toContain("Los Lunes");
  });

  it("keeps the suggestion just used in the add form, shown as copied, with the hint", () => {
    const html = text(
      render({
        suggestions: [suggestion({ gain: { adds: [], changes: [] } }), suggestion({ id: "s2", bandName: "Otra" })],
        copiedId: "s1",
        copiedBandName: "Los Lunes",
      })
    );
    expect(html).toContain("Oye Como Va — Santana Los Lunes · Am · 120 BPM Copied");
    expect(html).toContain("Otra · Am · 120 BPM Adds lyrics, chords Use");
    expect(html).toContain(
      "Filled from Los Lunes. Line timings, sheet music and the backing-track setting aren't copied."
    );
  });

  it("keeps the hint after the suggestions are gone", () => {
    expect(text(render({ copiedBandName: "Los Lunes" }))).toContain("Filled from Los Lunes.");
  });

  it("disables Use while a row loads or the form is busy", () => {
    const loading = render({ suggestions: [suggestion(), suggestion({ id: "s2" })], loadingId: "s1" });
    expect(loading.match(/disabled=""/g)).toHaveLength(2);
    expect(render({ suggestions: [suggestion()], disabled: true })).toContain('disabled=""');
  });

  it("edit mode: Fill empty fields only when there is something to add", () => {
    const withAdds = render({ mode: "edit", suggestions: [suggestion()] });
    expect(text(withAdds)).toContain("Fill empty fields Replace all");
    expect(withAdds.match(/disabled=""/g)).toBeNull();

    const onlyChanges = render({
      mode: "edit",
      suggestions: [suggestion({ gain: { adds: [], changes: ["chords"] } })],
    });
    expect(text(onlyChanges)).toContain("Changes chords Fill empty fields Replace all");
    expect(onlyChanges.match(/disabled=""/g)).toHaveLength(1);
  });

  it("edit mode drops a used suggestion that has nothing left to bring", () => {
    const html = text(
      render({
        mode: "edit",
        suggestions: [suggestion({ gain: { adds: [], changes: [] } })],
        copiedId: "s1",
        copiedBandName: "Los Lunes",
      })
    );
    expect(html).not.toContain("In your other bands");
    expect(html).toContain("Filled from Los Lunes. Nothing changes until you save");
  });

  it("edit mode: PDFs join the adds and get their own button (§2.15)", () => {
    const html = text(
      render({ mode: "edit", suggestions: [suggestion({ pdfs: 2 })], onCopySheetMusic: () => {} })
    );
    expect(html).toContain("Adds lyrics, chords, 2 PDFs Fill empty fields Replace all Copy sheet music (2)");
    const onlyPdfs = render({
      mode: "edit",
      suggestions: [suggestion({ gain: { adds: [], changes: [] }, pdfs: 1 })],
      onCopySheetMusic: () => {},
    });
    expect(text(onlyPdfs)).toContain("Adds 1 PDF Fill empty fields Replace all Copy sheet music (1)");
    expect(onlyPdfs.match(/disabled=""/g)).toHaveLength(2);
  });

  it("add mode after Use: the used row drops its gain line and the PDF option shows, checked (§2.16)", () => {
    const html = render({
      suggestions: [suggestion({ pdfs: 2 })],
      copiedId: "s1",
      copiedBandName: "Los Lunes",
      sheetMusicOption: { count: 2, checked: true, onChange: () => {} },
    });
    expect(text(html)).toContain("Los Lunes · Am · 120 BPM Copied");
    expect(text(html)).not.toContain("Adds");
    expect(text(html)).toContain("Filled from Los Lunes. Line timings and the backing-track setting aren't copied.");
    expect(text(html)).toContain("Also copy its sheet music (2 PDFs)");
    expect(html).toContain('type="checkbox" checked=""');
  });

  it("warns about a duplicate in this band", () => {
    expect(text(render({ duplicate: { title: "Oye Como Va", artist: "Santana" } }))).toBe(
      "Already in this band: Oye Como Va — Santana"
    );
    expect(text(render({ duplicate: { title: "Oye" } }))).toBe("Already in this band: Oye");
  });
});

import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { createTestI18n } from "../../../test/i18n";
import { ImportReviewRows, ImportSummary } from "../ImportSheetMusicBodies";
import { importRowChip, type ImportRow } from "../../../utils/sheetMusicImport";

const i18n = createTestI18n();
const wrap = (node: React.ReactNode) => renderToStaticMarkup(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ")
    .trim();

const row = (key: string, patch: Partial<ImportRow> = {}): ImportRow => ({
  key,
  file: new File(["%PDF"], `${key}.pdf`, { type: "application/pdf" }),
  songId: "s1",
  match: "matched",
  duplicate: false,
  name: "Bajo",
  nameEdited: false,
  instrument: "bass",
  include: true,
  status: "idle",
  ...patch,
});

const songs = [
  { id: "s1", label: "De música ligera — Soda Stereo" },
  { id: "s2", label: "Persiana americana — Soda Stereo" },
];

const noop = () => {};
function renderRows(rows: ImportRow[], busy = false) {
  return wrap(
    <ImportReviewRows
      rows={rows}
      songs={songs}
      busy={busy}
      onSongChange={noop}
      onNameChange={noop}
      onInstrumentChange={noop}
      onIncludeChange={noop}
    />
  );
}

describe("importRowChip", () => {
  it("prefers the upload state, then duplicate, then the match", () => {
    expect(importRowChip(row("a", { status: "failed", duplicate: true }))).toBe("failed");
    expect(importRowChip(row("a", { duplicate: true, match: "ambiguous" }))).toBe("duplicate");
    expect(importRowChip(row("a", { match: "unmatched", songId: null }))).toBe("unmatched");
  });
});

describe("ImportReviewRows", () => {
  it("shows each file with its chip, the songs and the chosen song", () => {
    const html = renderRows([row("a"), row("b", { match: "ambiguous" }), row("c", { duplicate: true, include: false })]);
    expect(text(html)).toContain("a.pdf");
    expect(text(html)).toContain("Matched");
    expect(text(html)).toContain("Check the song");
    expect(text(html)).toContain("Already uploaded");
    expect(html).toContain("Persiana americana — Soda Stereo");
    expect(html).toMatch(/<option value="s1" selected="">/);
  });

  it("can't include an unmatched row until it has a song", () => {
    const html = renderRows([row("a", { songId: null, match: "unmatched", include: false })]);
    expect(html).toMatch(/aria-label="Upload a\.pdf"[^>]*disabled=""|disabled=""[^>]*aria-label="Upload a\.pdf"/);
    expect(text(html)).toContain("No match");
  });

  it("locks every field while uploading", () => {
    const html = renderRows([row("a")], true);
    expect((html.match(/disabled=""/g) ?? []).length).toBe(4);
  });
});

describe("ImportSummary", () => {
  it("lists uploaded, failed and skipped counts, hiding zeros", () => {
    expect(text(wrap(<ImportSummary uploaded={5} failed={1} skipped={2} />))).toBe(
      "5 PDFs uploaded 1 couldn't be uploaded 2 skipped"
    );
    expect(text(wrap(<ImportSummary uploaded={1} failed={0} skipped={0} />))).toBe("1 PDF uploaded");
  });
});

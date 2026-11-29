import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { createTestI18n } from "../../../test/i18n";
import { UploadQueueRows, type UploadQueueItem } from "../UploadQueueRows";

const i18n = createTestI18n();

const item = (key: string, patch: Partial<UploadQueueItem> = {}): UploadQueueItem => ({
  key,
  file: new File(["%PDF"], `${key}.pdf`, { type: "application/pdf" }),
  name: `Name ${key}`,
  instrument: "bass",
  status: "pending",
  ...patch,
});

function render(items: UploadQueueItem[], busy = false) {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <UploadQueueRows items={items} busy={busy} onChange={() => {}} onRemove={() => {}} />
    </I18nextProvider>
  );
}

describe("UploadQueueRows", () => {
  it("renders one editable row per file with its suggestion and Remove", () => {
    const html = render([item("a"), item("b", { instrument: "" })]);
    expect(html.match(/<li/g)).toHaveLength(2);
    expect(html).toContain("a.pdf");
    expect(html).toContain('value="Name a"');
    expect(html).toContain('aria-label="Remove a.pdf from the list"');
    expect(html).toContain('aria-label="Ready to upload"');
  });

  it("locks uploaded and uploading rows, and everything while busy", () => {
    const html = render([item("a", { status: "done" }), item("b", { status: "uploading" })]);
    expect(html).not.toContain("Remove a.pdf");
    expect(html).not.toContain("Remove b.pdf");
    expect(html).toContain('aria-label="Uploaded"');

    const busy = render([item("c")], true);
    expect(busy).not.toContain("Remove c.pdf");
    expect(busy).toContain("disabled");
  });

  it("marks a failed row and a row without a name", () => {
    const html = render([item("a", { status: "failed", name: "  " })]);
    expect(html).toContain('data-status="failed"');
    expect(html).toContain('aria-label="Upload failed"');
    expect(html).toContain("Remove a.pdf");
  });
});

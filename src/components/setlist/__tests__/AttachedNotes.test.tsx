import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { createTestI18n } from "../../../test/i18n";
import { AttachedNoteRow } from "../AttachedNotes";

const i18n = createTestI18n();
const render = (side: "before" | "after", actions?: React.ReactNode) =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <AttachedNoteRow label="Drop D" side={side} anchorTitle="Bravo" actions={actions} />
    </I18nextProvider>
  );

describe("AttachedNoteRow (setlist-attached-notes §3)", () => {
  it("names the song it travels with, on its side", () => {
    const before = render("before");
    expect(before).toContain('data-side="before"');
    expect(before).toContain("Note before Bravo");
    expect(before).toContain("Drop D");
    expect(before).toContain("bi-link-45deg");
    expect(render("after")).toContain("Note after Bravo");
  });

  it("renders its actions slot only when given", () => {
    expect(render("before", <button type="button">Edit</button>)).toContain("<button");
    expect(render("before")).not.toContain("<button");
  });
});

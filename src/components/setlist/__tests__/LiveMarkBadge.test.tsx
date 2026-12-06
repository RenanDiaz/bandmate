import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { createTestI18n } from "../../../test/i18n";
import { LiveMarkBadge } from "../LiveMarkBadge";

const i18n = createTestI18n();
const render = (mark: Parameters<typeof LiveMarkBadge>[0]["mark"]) =>
  renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <LiveMarkBadge mark={mark} />
    </I18nextProvider>
  );

describe("LiveMarkBadge (perform-play-next AC14)", () => {
  it("says Encore or Added live, with a hint", () => {
    expect(render({ kind: "encore", added_at: "2026-12-06T23:00:00Z" })).toContain("Encore");
    const added = render({ kind: "added", added_at: "2026-12-06T22:00:00Z" });
    expect(added).toContain("Added live");
    expect(added).toContain('title="Added on stage with Play next"');
  });

  it("renders nothing without a mark", () => {
    expect(render(undefined)).toBe("");
  });
});

import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import { createTestI18n } from "../../../test/i18n";
import type { PlayNextGroups, PlayNextSong } from "../../../utils/playNext";
import type { PlayNextLibraryStatus } from "../../../hooks/usePlayNextLibrary";
import { PlayNextSheetBody } from "../PlayNextSheetBody";
import { playNextRowIds, type PlayNextContinueItem } from "../playNextRows";

const i18n = createTestI18n();

const s = (id: string, extra: Partial<PlayNextSong> = {}): PlayNextSong => ({ id, title: `Song ${id}`, ...extra });

const GROUPS: PlayNextGroups = {
  remaining: [{ song: s("c", { artist: "Band", key: "Am", tempo: 120 }), index: 3 }],
  played: [{ song: s("a"), index: 0 }],
  library: [{ song: s("x") }],
};

function render(
  opts: {
    mode?: "queue" | "advance" | "encore";
    groups?: PlayNextGroups;
    continueItem?: PlayNextContinueItem | null;
    playedOpen?: boolean;
    libraryStatus?: PlayNextLibraryStatus;
    query?: string;
    highlighted?: string | null;
  } = {}
) {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <PlayNextSheetBody
        mode={opts.mode ?? "queue"}
        query={opts.query ?? ""}
        onQueryChange={() => {}}
        continueItem={opts.continueItem ?? null}
        groups={opts.groups ?? GROUPS}
        playedOpen={opts.playedOpen ?? false}
        onTogglePlayed={() => {}}
        highlighted={opts.highlighted ?? null}
        onHighlight={() => {}}
        onPickContinue={() => {}}
        onPickSong={() => {}}
        pdfCount={(id) => (id === "c" ? 2 : undefined)}
        libraryStatus={opts.libraryStatus ?? "ready"}
        onRetryLibrary={() => {}}
        onClose={() => {}}
      />
    </I18nextProvider>
  );
}

describe("PlayNextSheetBody (perform-play-next §3.5)", () => {
  it("titles the sheet by mode", () => {
    expect(render()).toContain("Play next");
    expect(render({ mode: "encore" })).toContain("Encore: pick a song");
    expect(render({ mode: "advance" })).toContain("Pick the next song");
  });

  it("lists this setlist's remaining songs with key, tempo and PDFs, then the band library", () => {
    const html = render();
    expect(html).toContain("This setlist");
    expect(html).toContain("Band · Am · 120 BPM");
    expect(html).toContain("2</span>");
    expect(html.indexOf("Song c")).toBeLessThan(html.indexOf("Band library"));
    expect(html.indexOf("Band library")).toBeLessThan(html.indexOf("Song x"));
  });

  it("collapses the songs already played behind a count", () => {
    expect(render()).toContain("Already played (1)");
    expect(render()).not.toContain("Song a");
    const open = render({ playedOpen: true });
    expect(open).toContain("Song a");
    expect(open).toContain("Go back to it");
  });

  it("pins the next item in free order", () => {
    const html = render({ mode: "advance", continueItem: { type: "break", label: "Intermission" } });
    expect(html).toContain("Next in setlist");
    expect(html).toContain("Intermission");
    expect(html.indexOf("Intermission")).toBeLessThan(html.indexOf("This setlist"));
  });

  it("shows the library's loading and error states, and an empty search", () => {
    expect(render({ libraryStatus: "loading" })).toContain("Loading the band");
    expect(render({ libraryStatus: "error" })).toContain("Retry");
    const empty = render({ query: "zzz", groups: { remaining: [], played: [], library: [] } });
    expect(empty).toContain("No songs match.");
  });

  it("marks the highlighted row as selected", () => {
    expect(render({ highlighted: "song:x" })).toMatch(/id="play-next-song:x"[^>]*aria-selected="true"/);
  });
});

describe("playNextRowIds", () => {
  it("orders continue, remaining, library, then played only when open", () => {
    expect(playNextRowIds({ type: "song", label: "c" }, GROUPS, false)).toEqual(["continue", "song:c", "song:x"]);
    expect(playNextRowIds(null, GROUPS, true)).toEqual(["song:c", "song:x", "song:a"]);
  });
});

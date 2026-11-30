import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { I18nextProvider } from "react-i18next";
import type { Show } from "../../../services/showsService";
import type { Rehearsal } from "../../../services/rehearsalsService";
import { mergeUpcomingEvents } from "../../../utils/upcomingEvents";
import type { UpcomingEvent } from "../../../utils/upcomingEvents";
import { createTestI18n } from "../../../test/i18n";
import { EventsToConfirmBody, VISIBLE_TO_CONFIRM } from "../EventsToConfirmBody";

const i18n = createTestI18n();

const show = (id: string, event_date: string, extra: Partial<Show> = {}): Show => ({
  id, band_id: 1, user_id: "u", name: `Gig ${id}`, event_date, status: "upcoming", created_at: "", updated_at: "", ...extra,
});
const rehearsal = (id: string, rehearsal_date: string): Rehearsal => ({
  id, band_id: 1, user_id: "u", name: "", rehearsal_date, status: "scheduled", created_at: "", updated_at: "",
});

function render(events: UpcomingEvent[], expanded = false, busyKey: string | null = null) {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <EventsToConfirmBody
        events={events}
        locale="en-US"
        expanded={expanded}
        onToggleExpanded={() => {}}
        busyKey={busyKey}
        onAnswer={() => {}}
        onOpen={() => {}}
      />
    </I18nextProvider>
  );
}

describe("EventsToConfirmBody (event-completion AC8, AC10)", () => {
  it("renders nothing without events", () => {
    expect(render([])).toBe("");
  });

  it("one row per event with name, type, place and both answers", () => {
    const html = render(mergeUpcomingEvents([show("a", "2026-11-28", { venue: "The Cavern" })], [rehearsal("r", "2026-11-27")]));
    expect(html).toContain("To confirm");
    expect(html.match(/data-testid="to-confirm-row"/g)).toHaveLength(2);
    expect(html).toContain("Gig a");
    expect(html).toContain("The Cavern");
    expect(html.match(/Yes, it happened/g)).toHaveLength(2);
    expect(html.match(/It didn&#x27;t happen/g)).toHaveLength(2);
    // An unnamed rehearsal reads "Rehearsal".
    expect(html).toContain(">Rehearsal</button>");
  });

  it("shows 5, then Show all (N); expanded shows every row", () => {
    const shows = Array.from({ length: 7 }, (_, i) => show(String(i), `2026-11-${String(10 + i).padStart(2, "0")}`));
    const events = mergeUpcomingEvents(shows, []);
    const collapsed = render(events);
    expect(collapsed.match(/data-testid="to-confirm-row"/g)).toHaveLength(VISIBLE_TO_CONFIRM);
    expect(collapsed).toContain("Show all (7)");
    const open = render(events, true);
    expect(open.match(/data-testid="to-confirm-row"/g)).toHaveLength(7);
    expect(open).toContain("Show fewer");
  });

  it("the busy row's answers are disabled", () => {
    const html = render(mergeUpcomingEvents([show("a", "2026-11-28")], []), false, "show-a");
    expect(html.match(/disabled=""/g)).toHaveLength(2);
  });
});

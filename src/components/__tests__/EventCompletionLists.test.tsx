// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import { ShowList } from "../ShowList";
import { RehearsalList } from "../RehearsalList";
import type { Show } from "../../services/showsService";
import type { Rehearsal } from "../../services/rehearsalsService";
import { getLocalToday } from "../../lib/dateUtils";
import { bandContext, renderApp } from "../../test/renderApp";

/** Event-completion spec, PR 1.1: AC1–AC3 on the list cards. */

function shiftDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const TODAY = getLocalToday();
const YESTERDAY = shiftDays(TODAY, -1);
const NEXT_WEEK = shiftDays(TODAY, 7);

const show = (id: string, name: string, event_date: string, status: Show["status"] = "upcoming") =>
  ({ id, band_id: 7, user_id: "u", name, event_date, status, created_at: "", updated_at: "" }) as Show;
const rehearsal = (id: string, name: string, rehearsal_date: string, status: Rehearsal["status"] = "scheduled") =>
  ({ id, band_id: 7, user_id: "u", name, rehearsal_date, status, created_at: "", updated_at: "" }) as Rehearsal;

const card = (name: string) => {
  // The card is the closest ancestor holding the name and its actions.
  let el: HTMLElement | null = screen.getByText(name);
  while (el && !within(el).queryByTitle(/Edit/)) el = el.parentElement;
  if (!el) throw new Error(`no card for ${name}`);
  return within(el);
};

describe("ShowList", () => {
  it("past open: Mark completed + Cancel + To confirm; today: both; future: Cancel only (AC1–AC3)", () => {
    renderApp(
      <ShowList
        shows={[show("a", "Past gig", YESTERDAY), show("b", "Tonight", TODAY), show("c", "Later", NEXT_WEEK)]}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onReload={vi.fn()}
        canEdit
      />,
      { ctx: bandContext() },
    );
    expect(card("Past gig").queryByTitle("Mark as completed")).not.toBeNull();
    expect(card("Past gig").queryByTitle("Cancel show")).not.toBeNull();
    expect(card("Past gig").queryByText("To confirm")).not.toBeNull();
    expect(card("Tonight").queryByTitle("Mark as completed")).not.toBeNull();
    expect(card("Tonight").queryByText("To confirm")).toBeNull();
    expect(card("Later").queryByTitle("Mark as completed")).toBeNull();
    expect(card("Later").queryByTitle("Cancel show")).not.toBeNull();
  });

  it("a completed past show has neither button and no To confirm", () => {
    renderApp(
      <ShowList shows={[show("a", "Done", YESTERDAY, "completed")]} onEdit={vi.fn()} onDelete={vi.fn()} onReload={vi.fn()} canEdit />,
      { ctx: bandContext() },
    );
    expect(card("Done").queryByTitle("Mark as completed")).toBeNull();
    expect(card("Done").queryByText("To confirm")).toBeNull();
  });
});

describe("RehearsalList", () => {
  it("a past scheduled rehearsal keeps its buttons and reads To confirm (AC1, AC3)", () => {
    renderApp(
      <RehearsalList
        rehearsals={[rehearsal("a", "Last week", YESTERDAY), rehearsal("b", "Next", NEXT_WEEK)]}
        filter="all"
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onMarkCompleted={vi.fn()}
        onMarkCancelled={vi.fn()}
        canEdit
      />,
      { ctx: bandContext() },
    );
    expect(card("Last week").queryByTitle("Mark as completed")).not.toBeNull();
    expect(card("Last week").queryByTitle("Cancel rehearsal")).not.toBeNull();
    expect(card("Last week").queryByText("To confirm")).not.toBeNull();
    expect(card("Next").queryByTitle("Mark as completed")).toBeNull();
    expect(card("Next").queryByTitle("Cancel rehearsal")).not.toBeNull();
  });
});

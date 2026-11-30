// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Show } from "../../../services/showsService";
import type { Rehearsal } from "../../../services/rehearsalsService";
import * as showsService from "../../../services/showsService";
import * as rehearsalsService from "../../../services/rehearsalsService";
import { PermissionError } from "../../../services/permissionError";
import { bandContext, renderApp } from "../../../test/renderApp";
import { EventsToConfirm } from "../EventsToConfirm";

/** Event-completion spec, Phase 2: AC8, AC9, AC11. */

vi.mock("../../../services/showsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../services/showsService")>()),
  getShowsToConfirm: vi.fn(),
  markShowCompleted: vi.fn(),
  markShowCancelled: vi.fn(),
}));
vi.mock("../../../services/rehearsalsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../services/rehearsalsService")>()),
  getRehearsalsToConfirm: vi.fn(),
  markRehearsalCompleted: vi.fn(),
  markRehearsalCancelled: vi.fn(),
}));

const gig: Show = {
  id: "s1", band_id: 7, user_id: "u", name: "Bar gig", event_date: "2026-11-28", status: "upcoming",
  created_at: "", updated_at: "",
};
const practice: Rehearsal = {
  id: "r1", band_id: 7, user_id: "u", name: "Practice", rehearsal_date: "2026-11-29", status: "scheduled",
  created_at: "", updated_at: "",
};

const rowOf = (name: string) => within(screen.getByText(name).closest('[data-testid="to-confirm-row"]') as HTMLElement);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(showsService.getShowsToConfirm).mockResolvedValue([gig]);
  vi.mocked(rehearsalsService.getRehearsalsToConfirm).mockResolvedValue([practice]);
  vi.mocked(showsService.markShowCompleted).mockResolvedValue({ ...gig, status: "completed" });
  vi.mocked(showsService.markShowCancelled).mockResolvedValue({ ...gig, status: "cancelled" });
  vi.mocked(rehearsalsService.markRehearsalCancelled).mockResolvedValue({ ...practice, status: "cancelled" });
});

describe("EventsToConfirm", () => {
  it("lists the band's open past events, newest first (AC8)", async () => {
    renderApp(<EventsToConfirm bandId={7} />, { ctx: bandContext() });
    await screen.findByText("Bar gig");
    expect(showsService.getShowsToConfirm).toHaveBeenCalledWith(7);
    const names = screen.getAllByTestId("to-confirm-row").map((row) => within(row).getAllByRole("button")[0].textContent);
    expect(names).toEqual(["Practice", "Bar gig"]);
  });

  it("Yes completes, No cancels through the row (silent path); each row leaves with a toast (AC9)", async () => {
    const user = userEvent.setup();
    renderApp(<EventsToConfirm bandId={7} />, { ctx: bandContext() });
    await screen.findByText("Bar gig");

    await user.click(rowOf("Bar gig").getByRole("button", { name: /Yes, it happened/ }));
    expect(showsService.markShowCompleted).toHaveBeenCalledWith("s1");
    await waitFor(() => expect(screen.queryByText("Bar gig")).toBeNull());
    expect(await screen.findByText(/“Bar gig” marked as completed/)).toBeTruthy();

    await user.click(rowOf("Practice").getByRole("button", { name: /didn't happen/ }));
    // The whole row goes to the service, which picks cancel_past_event by date.
    expect(rehearsalsService.markRehearsalCancelled).toHaveBeenCalledWith(practice);
    await waitFor(() => expect(screen.queryByTestId("events-to-confirm")).toBeNull());
  });

  it("a refused answer keeps the row and toasts no permission", async () => {
    vi.mocked(showsService.markShowCancelled).mockRejectedValue(new PermissionError("shows.cancel"));
    const user = userEvent.setup();
    renderApp(<EventsToConfirm bandId={7} />, { ctx: bandContext() });
    await screen.findByText("Bar gig");
    await user.click(rowOf("Bar gig").getByRole("button", { name: /didn't happen/ }));
    expect(await screen.findByText(/permission/i)).toBeTruthy();
    expect(screen.getByText("Bar gig")).toBeTruthy();
  });

  it("nothing to confirm or a failed load renders nothing, without a toast (AC11)", async () => {
    vi.mocked(showsService.getShowsToConfirm).mockRejectedValue(new Error("network"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = renderApp(<EventsToConfirm bandId={7} />, { ctx: bandContext() });
    await waitFor(() => expect(err).toHaveBeenCalled());
    expect(container.querySelector('[data-testid="events-to-confirm"]')).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    err.mockRestore();
  });
});

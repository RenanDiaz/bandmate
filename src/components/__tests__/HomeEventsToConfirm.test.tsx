// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import type { BandRole } from "../../services/bandMembersService";
import { bandContext, renderApp, testBand } from "../../test/renderApp";
import Home from "../Home";

/** Event-completion AC8 / AC11: the card shows for roles that manage events, never for a guest. */

vi.mock("../../services/songsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/songsService")>()),
  getBandSongs: vi.fn(async () => []),
}));
vi.mock("../../services/setlistsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/setlistsService")>()),
  getBandSetlists: vi.fn(async () => []),
}));
vi.mock("../../services/showsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/showsService")>()),
  getUpcomingShows: vi.fn(async () => []),
  getShowsToConfirm: vi.fn(async () => [
    { id: "s1", band_id: 7, user_id: "u", name: "Bar gig", event_date: "2026-11-28", status: "upcoming", created_at: "", updated_at: "" },
  ]),
}));
vi.mock("../../services/rehearsalsService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/rehearsalsService")>()),
  getUpcomingRehearsals: vi.fn(async () => []),
  getRehearsalsToConfirm: vi.fn(async () => []),
}));
vi.mock("../../services/bandMembersService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/bandMembersService")>()),
  getMyInvitations: vi.fn(async () => []),
}));
vi.mock("../../services/offlineSetlistService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/offlineSetlistService")>()),
  getSchemaWipeNotice: vi.fn(async () => null),
  subscribe: vi.fn(() => () => {}),
}));

function renderHome(role: BandRole) {
  const band = { ...testBand(7, "The Band"), user_role: role };
  return renderApp(<Home />, { ctx: bandContext({ selectedBand: band, bands: [band] }) });
}

describe("Home: To confirm card", () => {
  it.each(["owner", "admin", "member"] as const)("%s sees it", async (role) => {
    renderHome(role);
    expect(await screen.findByText("Bar gig")).toBeTruthy();
    expect(screen.getByTestId("events-to-confirm")).toBeTruthy();
  });

  it("a guest doesn't", async () => {
    renderHome("guest");
    await screen.findByText("Welcome back!");
    expect(screen.queryByTestId("events-to-confirm")).toBeNull();
  });
});

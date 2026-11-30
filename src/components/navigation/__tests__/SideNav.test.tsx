// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SideNav } from "../SideNav";
import { SIDEBAR_COLLAPSED_KEY } from "../../../lib/sidebarPreference";
import { bandContext, renderApp, testBand } from "../../../test/renderApp";

vi.mock("../../../services/bandMembersService", () => ({
  getMyInvitations: vi.fn(async () => []),
  acceptInvitation: vi.fn(),
  declineInvitation: vi.fn(),
}));
vi.mock("../../../services/offlineSetlistService", () => ({ wipeAll: vi.fn(async () => {}) }));
vi.mock("../../../lib/authSession", () => ({ signOutEverywhereOrLocally: vi.fn(async () => {}) }));
vi.mock("../../../lib/pwaUpdates", () => ({
  getPwaUpdater: () => ({ checkForUpdate: vi.fn(async () => "up-to-date"), applyUpdate: vi.fn() }),
}));

const BAND = testBand(7, "Los Guardianes del Ritmo Eterno");
const signedIn = bandContext({
  user: { id: "user-a", email: "ana@example.com" },
  selectedBand: BAND,
  bands: [BAND],
});

/** matchMedia answering `wide` for the sidebar's (min-width: 1280px) query. */
function setScreen(wide: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: wide && query.includes("1280px"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

afterEach(() => {
  delete (window as { matchMedia?: unknown }).matchMedia;
  localStorage.clear();
});

const renderSideNav = (path = "/setlists/abc") =>
  renderApp(<SideNav mode="dark" onToggleMode={vi.fn()} />, { ctx: signedIn, path });

describe("SideNav (app-navigation AC10)", () => {
  it("lists the six sections with labels and marks the current one", () => {
    setScreen(true);
    renderSideNav();

    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => [a.getAttribute("href"), a.textContent?.trim()])).toEqual([
      ["/", "Home"],
      ["/songs", "Songs"],
      ["/setlists", "Setlists"],
      ["/shows", "Shows"],
      ["/rehearsals", "Rehearsals"],
      ["/requests", "Requests"],
    ]);
    expect(links.filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.getAttribute("href"))).toEqual([
      "/setlists",
    ]);
    expect(screen.getByRole("button", { name: "Switch Band" }).textContent).toContain(BAND.name);
    expect(screen.getByRole("button", { name: "User menu" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Light Mode/ })).toBeTruthy();
  });

  it("wide screen: expanded by default; Collapse makes it the rail and is remembered", async () => {
    setScreen(true);
    renderSideNav();
    const side = screen.getByTestId("side-nav");
    expect(side.dataset.expanded).toBe("true");

    await userEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(side.dataset.expanded).toBe("false");
    expect(localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBe("true");
    // The rail keeps every label under its icon (no hover on touch screens).
    expect(within(screen.getByRole("navigation", { name: "Main navigation" })).getByText("Rehearsals")).toBeTruthy();
    // The band shows as its avatar, named by its title.
    expect(screen.getByRole("button", { name: "Switch Band" }).getAttribute("title")).toBe(BAND.name);

    await userEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(side.dataset.expanded).toBe("true");
    expect(localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBeNull();
  });

  it("under 1280 px it is always the rail, with no collapse button", () => {
    setScreen(false);
    renderSideNav();
    expect(screen.getByTestId("side-nav").dataset.expanded).toBe("false");
    expect(screen.queryByRole("button", { name: /sidebar/ })).toBeNull();
    // Theme toggle named for screen readers without its label.
    expect(screen.getByRole("button", { name: "Light Mode" })).toBeTruthy();
  });

  it("opens the band switcher and the account menu (AC11)", async () => {
    setScreen(true);
    renderSideNav();
    await userEvent.click(screen.getByRole("button", { name: "Switch Band" }));
    expect(await screen.findByText("My Bands")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "User menu" }));
    expect(screen.getByRole("menu")).toBeTruthy();
  });
});

// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppNavbar } from "../AppNavbar";
import { NAV_LINKS, activeBottomTab, hidesBottomNav, isNavLinkActive } from "../navLinks";
import { bandContext, renderApp, testBand } from "../../test/renderApp";

vi.mock("../../services/bandMembersService", () => ({
  getMyInvitations: vi.fn(async () => []),
  acceptInvitation: vi.fn(),
  declineInvitation: vi.fn(),
}));
vi.mock("../../services/offlineSetlistService", () => ({ wipeAll: vi.fn(async () => {}) }));
vi.mock("../../lib/authSession", () => ({ signOutEverywhereOrLocally: vi.fn(async () => {}) }));
vi.mock("../../lib/pwaUpdates", () => ({
  getPwaUpdater: () => ({ checkForUpdate: vi.fn(async () => "up-to-date"), applyUpdate: vi.fn() }),
}));

const BAND = testBand(7, "Los Guardianes del Ritmo Eterno");
const signedIn = bandContext({
  user: { id: "user-a", email: "ana@example.com" },
  selectedBand: BAND,
  bands: [BAND],
});

const activeLinks = (pathname: string) =>
  NAV_LINKS.filter((link) => isNavLinkActive(link, pathname)).map((link) => link.to);

describe("isNavLinkActive (AC1)", () => {
  it("marks one section per path", () => {
    expect(activeLinks("/setlists/abc")).toEqual(["/setlists"]);
    expect(activeLinks("/")).toEqual(["/"]);
    expect(activeLinks("/songs/print")).toEqual(["/songs"]);
    expect(activeLinks("/about")).toEqual([]);
  });
});

const navLists = () => Array.from(document.querySelectorAll<HTMLElement>("ul.navbar-nav"));
const linkTargets = (list: HTMLElement) =>
  within(list)
    .getAllByRole("link", { hidden: true })
    .map((a) => [a.getAttribute("href"), a.textContent?.trim()]);

describe("AppNavbar (AC2)", () => {
  it("desktop lists the five sections; the offcanvas adds Home first; neither has About", async () => {
    renderApp(<AppNavbar mode="dark" onToggleMode={vi.fn()} />, { ctx: signedIn, path: "/setlists/abc" });

    const [desktop] = navLists();
    expect(navLists()).toHaveLength(1);
    const sections = [
      ["/songs", "Songs"],
      ["/setlists", "Setlists"],
      ["/shows", "Shows"],
      ["/rehearsals", "Rehearsals"],
      ["/requests", "Requests"],
    ];
    expect(linkTargets(desktop)).toEqual(sections);

    // Hidden in jsdom: it has no viewport, so the "below lg" media query never applies.
    await userEvent.click(screen.getByLabelText("Toggle navigation"));
    const lists = navLists();
    expect(lists).toHaveLength(2);
    const offcanvas = lists.find((list) => list !== desktop)!;
    expect(linkTargets(offcanvas)).toEqual([["/", "Home"], ...sections]);

    // The only About left is the account rows' (user menu), not a nav link.
    const abouts = screen.getAllByRole("link", { name: "About", hidden: true });
    expect(abouts).toHaveLength(1);
    expect(screen.getByTestId("account-panel").contains(abouts[0])).toBe(true);
  });

  it("the desktop user button is compact: no email in the trigger", () => {
    renderApp(<AppNavbar mode="dark" onToggleMode={vi.fn()} />, { ctx: signedIn });

    const trigger = screen.getByRole("button", { name: "User menu" });
    expect(trigger.textContent).not.toContain("ana@example.com");
    expect(screen.getByRole("button", { name: "Switch Band" }).textContent).toContain(BAND.name);
  });
});

describe("activeBottomTab (app-navigation AC1)", () => {
  it("marks a tab's own routes and sends every other route to More", () => {
    expect(activeBottomTab("/")).toBe("/");
    expect(activeBottomTab("/songs/abc")).toBe("/songs");
    expect(activeBottomTab("/setlists/x/edit")).toBe("/setlists");
    expect(activeBottomTab("/shows/3")).toBe("/shows");
    for (const path of ["/rehearsals", "/requests/2", "/bands/7/settings", "/offline", "/about"]) {
      expect(activeBottomTab(path)).toBe("more");
    }
  });
});

describe("hidesBottomNav (app-navigation AC2)", () => {
  it("hides the bar in performance mode, print views and the setlist editor only", () => {
    for (const path of [
      "/setlists/x/perform",
      "/songs/x/perform",
      "/setlists/x/print",
      "/songs/print",
      "/setlists/x/edit",
    ]) {
      expect(hidesBottomNav(path)).toBe(true);
    }
    for (const path of ["/setlists/x", "/", "/songs", "/shows/3", "/rehearsals"]) {
      expect(hidesBottomNav(path)).toBe(false);
    }
  });
});

describe("AppNavbar bottom bar (app-navigation AC3)", () => {
  const bar = () => screen.queryByTestId("bottom-nav");

  it("lists Home, Songs, Setlists, Shows and More, with one current tab", () => {
    renderApp(<AppNavbar mode="dark" onToggleMode={vi.fn()} />, { ctx: signedIn, path: "/shows/3" });

    const nav = within(bar()!);
    expect(nav.getAllByRole("link").map((a) => [a.getAttribute("href"), a.textContent?.trim()])).toEqual([
      ["/", "Home"],
      ["/songs", "Songs"],
      ["/setlists", "Setlists"],
      ["/shows", "Shows"],
    ]);
    expect(nav.getByRole("button", { name: "More" })).toBeTruthy();
    const current = bar()!.querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0].getAttribute("href")).toBe("/shows");
    expect(document.documentElement.getAttribute("data-app-nav")).toBe("bottom");
  });

  it("More opens the drawer with what the tabs don't cover; the hamburger keeps every link", async () => {
    renderApp(<AppNavbar mode="dark" onToggleMode={vi.fn()} />, { ctx: signedIn, path: "/rehearsals" });

    const more = within(bar()!).getByRole("button", { name: "More" });
    await userEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("true");
    const [, drawerList] = navLists(); // [0] is the desktop list
    expect(linkTargets(drawerList)).toEqual([
      ["/rehearsals", "Rehearsals"],
      ["/requests", "Requests"],
    ]);
    expect(screen.getByTestId("account-panel")).toBeTruthy();

    // Closing from More, then the hamburger: the full list.
    await userEvent.click(more);
    await userEvent.click(screen.getByLabelText("Toggle navigation"));
    const [, full] = navLists();
    expect(linkTargets(full).map(([href]) => href)).toEqual(NAV_LINKS.map((link) => link.to));
  });

  it("is not rendered without a user, or in the editor; the attribute goes with it", () => {
    renderApp(<AppNavbar mode="dark" onToggleMode={vi.fn()} />, { ctx: bandContext({ user: null }) });
    expect(bar()).toBeNull();
    expect(document.documentElement.hasAttribute("data-app-nav")).toBe(false);
    cleanup();

    renderApp(<AppNavbar mode="dark" onToggleMode={vi.fn()} />, { ctx: signedIn, path: "/setlists/x/edit" });
    expect(bar()).toBeNull();
    expect(document.documentElement.hasAttribute("data-app-nav")).toBe(false);
  });
});

describe("AppNavbar header height (app-navigation PR 2.1)", () => {
  it("writes --app-top-nav while mounted and removes it on unmount", () => {
    const { unmount } = renderApp(<AppNavbar mode="dark" onToggleMode={vi.fn()} />, { ctx: signedIn });
    // jsdom has no layout: the value is 0px, but it is the measured one.
    expect(document.documentElement.style.getPropertyValue("--app-top-nav")).toBe("0px");
    unmount();
    expect(document.documentElement.style.getPropertyValue("--app-top-nav")).toBe("");
  });
});

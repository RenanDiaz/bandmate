/**
 * One list for the desktop nav and the offcanvas (spec app-header.md §3.1):
 * adding a link is one line and the two lists cannot drift. Home is only in
 * the offcanvas; on desktop the logo is the home link. About is not a nav
 * link: it lives in the footer and the user menu.
 */
export interface NavLinkDef {
  to: "/" | "/songs" | "/setlists" | "/shows" | "/rehearsals" | "/requests";
  labelKey: string;
  /** Bootstrap icon class, rendered in the offcanvas only. */
  icon: string;
  match: "exact" | "prefix";
  offcanvasOnly?: boolean;
  /** One of the phone bottom bar's tabs (app-navigation.md §1.3); the others live in More. */
  bottomTab?: boolean;
}

export const NAV_LINKS: readonly NavLinkDef[] = [
  { to: "/", labelKey: "nav.home", icon: "bi-house-door", match: "exact", offcanvasOnly: true, bottomTab: true },
  { to: "/songs", labelKey: "nav.songs", icon: "bi-music-note-list", match: "prefix", bottomTab: true },
  { to: "/setlists", labelKey: "nav.setlists", icon: "bi-collection", match: "prefix", bottomTab: true },
  { to: "/shows", labelKey: "nav.shows", icon: "bi-calendar-event", match: "prefix", bottomTab: true },
  { to: "/rehearsals", labelKey: "nav.rehearsals", icon: "bi-calendar-check", match: "prefix" },
  { to: "/requests", labelKey: "nav.requests", icon: "bi-lightbulb", match: "prefix" },
];

/** The one place the active rule lives: exact for `/`, prefix for sections. */
export function isNavLinkActive(link: NavLinkDef, pathname: string): boolean {
  return link.match === "exact" ? pathname === link.to : pathname.startsWith(link.to);
}

/** The phone bottom bar's tabs, in bar order (spec app-navigation.md §2.1). */
export const BOTTOM_TABS: readonly NavLinkDef[] = NAV_LINKS.filter((link) => link.bottomTab);

export type BottomTab = NavLinkDef["to"] | "more";

/** The highlighted bottom-bar tab: a tab's own routes, else More (rehearsals, requests, band settings, …). */
export function activeBottomTab(pathname: string): BottomTab {
  return BOTTOM_TABS.find((link) => isNavLinkActive(link, pathname))?.to ?? "more";
}

/**
 * Routes without the bottom bar (decision 4): performance mode covers the
 * screen, print views print, and the setlist editor has its own Save footer
 * and asks before discarding changes, which a tab bar would bypass.
 */
export function hidesBottomNav(pathname: string): boolean {
  return (
    /^\/(setlists|songs)\/[^/]+\/perform\/?$/.test(pathname) ||
    /^\/setlists\/[^/]+\/(print|edit)\/?$/.test(pathname) ||
    /^\/songs\/print\/?$/.test(pathname)
  );
}

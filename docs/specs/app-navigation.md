# Spec: Side and bottom navigation

> **Status:** implemented (Phases 1–2, PRs 1.1, 2.1, 2.2); device
> validation pending (AC4–AC6 on an iPhone, AC13 on iPads) · **Created:** 2026-11-29 · **Owner:** Renán Díaz
> **Origin:** "¿Cómo verías mover el navbar a un menú lateral a la
> izquierda? … ¿Cómo quedaría en mobile? … ¿Cómo quedaría para el iPad, sobre
> todo en portrait?"
> **Scope:** the signed-in app's navigation by width: a bottom tab bar on
> phones, a left rail on tablets and small laptops, a left sidebar on wide
> screens; the top header stays only for the logged-out pages. Two phases,
> three PRs (§9). Phase 1 can ship alone; Phase 2 can be postponed or dropped
> without undoing it.

## Changelog

- **2026-11-29 — PR 1.1, choices made while implementing.**
  1. *More vs hamburger.* The drawer remembers which button opened it:
     More lists only the links the tabs don't cover (Rehearsals, Requests);
     the hamburger keeps every link. The hamburger is hidden below `md` only
     while the bar shows, so the editor and print routes on a phone still
     have it.
  2. *Breakpoint.* `theme.breakpoints.mdDown` (`767.98px`) is new, for the
     phone-only queries; the bar itself hides with `min-width: md`.
  3. *Room for the bar.* `AppWrapper` (not `MainContent`) pads by
     `--app-bottom-nav`, so the footer on `/about` clears the bar too.
     `index.html` has no `viewport-fit=cover`, so the safe-area inset is 0
     today; the `env()` term stays for when it is added.
  4. *Tests.* AC1–AC3 live in `src/components/__tests__/AppNavbar.test.tsx`
     (next to the drawer they check), not in separate `navLinks` /
     `BottomNav` files (§5).
- **2026-11-30 — PR 2.1, choices made while implementing.**
  1. *`--app-top-nav` is measured, not a constant.* The header is 71 px on
     desktop, 65 px with the hamburger (768–991) and 53 px on a phone with
     the bottom bar, so `AppNavbar` writes its real height with a
     ResizeObserver (and removes it on unmount, which is how Phase 2 will
     zero it). `ReorderToolbar`'s hard-coded 72 px goes.
  2. *`--app-page-min-height`* = `100vh − --app-top-nav − --app-bottom-nav`
     replaces the fifteen `calc(100vh - 80px)` (§0 counted nine; About,
     Privacy, Terms, BandSettings, BandSelector and the printable setlist
     had it too). On phones it also ends the 56 px of needless scroll
     Phase 1 added to short pages. The editor's panel keeps its old room:
     `100vh − --app-top-nav − 208px` (was `100vh − 280px` with a 72 px header).
  3. *No container query in the editor (decision 10, changed).* `wide` is
     JS state too (inline picker vs `PickerSheet`), so CSS alone could
     disagree with what is rendered; and `container-type` makes the element
     a containing block for `position: fixed` children (dnd-kit's
     `DragOverlay` sits inside). Instead `useInputCapabilities(pageElement)`
     measures the page with a ResizeObserver before paint and the editor
     writes the result as `data-layout`; its styles use
     `[data-layout="narrow"] &`. Without ResizeObserver (jsdom) it falls back
     to the viewport query. The threshold stays 992 px of page width, so
     nothing changes without a side navigation (checked at 991, 992 and
     1280); whether ≈ 950 px of content (iPad Pro 13" portrait with the
     rail) deserves two columns is decided in PR 2.2, where it can be seen.
- **2026-11-30 — PR 2.2, choices made while implementing.**
  1. *Editor threshold: 940 px of page width.* With the rail, a 1024 px
     window leaves 944 px: two 448 px columns fit with nothing overflowing,
     so laptops at 1024 and 13" iPads in portrait (1024–1032) keep the
     picker beside the setlist. `useInputCapabilities(element, minWidth)`
     takes the threshold; the viewport fallback stays `lg`.
  2. *The header hides while auth resolves* (from `md` up), not only with
     a user: otherwise a signed-in user saw it for up to 750 ms before the
     side navigation. Logged out, it appears once auth answers (a local
     read without `last-user`).
  3. *Rail account button = the avatar alone* (`compact` + `placement
     "above"` drops the chevron): avatar + chevron was 74 px in a 64 px
     column.
  4. *Only the links scroll.* The sidebar itself has no `overflow`, so the
     band switcher (beside) and the account menu (above) aren't clipped.
  5. *`SideNav` shows by default and hides below `md`* (a `max-width`
     query), so jsdom, which ignores media queries, renders it for tests.
  6. *No band settings button* in the side navigation, same as the old
     desktop header; the band switcher's gear and the dashboard reach it.
- **2026-11-30 — Account section in the sidebar (after PR 2.2).** On a
  tall window the expanded sidebar had ≈ 320 px of empty space between the
  links and the account button, while everyday settings sat one click away
  in the account menu. Expanded and at least 800 px tall, the sidebar now
  shows them as a section of its own above the account button ("Account":
  offline setlists, notifications, language, theme, About, check for
  updates), in 13 px dimmer rows with no active background so it doesn't
  read as navigation, and the menu keeps who is signed in, Your name and
  Sign out. Sign out stays behind the menu on purpose: it wipes the offline
  copies. The rail, a collapsed sidebar and windows under 800 px tall
  (a 1366 × 768 laptop) keep everything in the menu.
- **2026-11-30 — Fix after the first iPhone check (AC4).** The bar sat
  under the home indicator and looked short: `index.html` lacked
  `viewport-fit=cover`, so iOS reported `env(safe-area-inset-bottom)` as 0
  and the bar never added the inset (nor did the editor's footer, the
  picker or performance mode, which already asked for it). With `cover` the
  page also runs under the notch in landscape, so `App`'s wrapper pads by
  the left/right insets (and the bottom one where there is no bar), and
  performance mode, `PickerSheet` and the drawer pad themselves.

This is a design, not code. Signatures are the contract; no bodies here.
It replaces the signed-in layout of [app-header.md](app-header.md) (one-line
top header) in Phase 2; that spec's decisions on About, `NAV_LINKS` and
`AuthButton` still hold.

## 0. Where we are

`AppNavbar` (`src/components/AppNavbar.tsx`) is a sticky top bar, ≈ 72 px
tall, for every route except performance mode (a fixed overlay at
`zIndex.modal` covers it) and print (`@media print`).

| Width | Today |
|-------|-------|
| ≥ 992 px (`lg`) | Logo · band name ▾ ‖ Songs · Setlists · Shows · Rehearsals · Requests ‖ ☀/☾ · avatar ▾ |
| < 992 px | Icon logo · band name ▾ · hamburger → `CustomOffcanvas` (band + settings, Home and the five links with icons, theme toggle, `AuthButton variant="inline"`) |

So every phone and **every iPad in portrait** (744–1032 px) gets the
hamburger: two taps to change section, and the links sit at the far top
right, the hardest corner to reach with one hand.

The header's height leaks into pages: `ReorderToolbar` hard-codes
`NAVBAR_HEIGHT = "72px"` for its sticky offset, and nine views use
`min-height: calc(100vh - 80px)`. Content is centred at `max-width: 1200px`
(lists), 900 px (setlist detail) or 1400 px (editor). Bottom-fixed things
today: toasts and `PwaReloadPrompt` (`bottom: space[4]`), the editor's
sticky Save footer (narrow), `PickerSheet` (full screen, z 1045) and the
`BandSwitcher` sheet on phones.

## 1. Decisions

1. **Navigation follows width, in three layouts.**

   | CSS width | Layout | Who gets it |
   |-----------|--------|-------------|
   | < 768 px (`md`) | Slim top bar (icon logo · band ▾) + **bottom tab bar** | Phones; iPad mini in portrait (744); narrow Split View |
   | 768–1279 px | **Rail** on the left, 80 px: icon + short label per link, no top bar | iPad portrait (820–1032), iPad landscape up to 11" (1133–1210), phones in landscape, small laptops |
   | ≥ 1280 px | **Sidebar** on the left, 240 px, collapsible to the rail | Laptops and desktops, 13" iPads in landscape (1366–1376) |

   Width decides, not the device or the user agent (same rule as
   `useInputCapabilities`).
2. **iPad in portrait gets the rail, not the bottom bar and not the
   hamburger.** At 820 px a bottom bar spreads five targets over the whole
   width, far from the hands holding the iPad at its sides; a hamburger hides
   the sections. An 80 px rail leaves ≥ 740 px of content, about what the
   pages get today on a 768 px tablet once their padding is taken. The rail shows a **label under each icon**: there is no hover on
   a touch screen, so icon-only with tooltips would be guesswork.
3. **Phone bottom bar: Home · Songs · Setlists · Shows · More.** Four
   sections plus "More", which opens the drawer that exists today, minus the
   four tab links: band block (name, settings), Rehearsals, Requests, theme
   toggle, account rows. "More" is active on any route the tabs don't cover
   (`/rehearsals`, `/requests`, `/bands/…`, `/offline`, `/about`).
   The fourth tab is Shows (Q1, decided 2026-11-29).
4. **No bottom bar where it would get in the way.** Hidden on performance
   mode (both routes), print routes and the **setlist editor**
   (`/setlists/:id/edit`): the editor has its own sticky Save footer and its
   Cancel asks before discarding changes; a tab bar there would sit on the
   footer and let the user leave without that question. The editor keeps
   its back arrow.
5. **Room for the bars is one CSS variable each, on `:root`.**
   `--app-bottom-nav` (bar height + `env(safe-area-inset-bottom)`, else 0)
   and, in Phase 2, `--app-top-nav` (the top bar's height, 0 with rail or
   sidebar). The main content pads by them, toasts and `PwaReloadPrompt` sit
   above them, `ReorderToolbar` and the `calc(100vh - 80px)` views read them.
   No component measures the DOM.
6. **The sidebar replaces the top header, it doesn't sit under it.** Top to
   bottom: logo (home link), band switcher, the six links with icons (Home
   included), a spacer, theme toggle, account. The rail is the same list:
   band as its avatar (`BandAvatar`), links as icon + label, account as the
   avatar. The account menu opens **upwards** from the bottom of the sidebar
   (`AuthButton` gains a placement), the band switcher opens to the right.
7. **Collapse is a per-device preference, ≥ 1280 px only.**
   `bandmate_sidebar_collapsed` in `localStorage`, read and written in
   `try/catch` (default expanded). Between 768 and 1279 it is always the
   rail; no overlay expansion.
8. **Logged-out pages keep the top header.** Landing (prerendered: SSR must
   not change), `/login`, `/about`, `/privacy`, `/terms` without a user and
   `session-lost` render today's `AppNavbar` and `Footer`. The new layouts are
   for a known user (`session` or `offline-cached`).
9. **One list of links still.** Bottom bar, rail, sidebar and the drawer all
   render from `NAV_LINKS`; placement is a field on the entry, and the
   active rule stays in `isNavLinkActive` plus one pure function for the
   bottom bar.
10. **The setlist editor's two-column layout follows its own width.** With a
    rail, a 1024 px viewport leaves ≈ 944 px of content, under the editor's
    `lg` breakpoint measured on the viewport. Its `narrow` query becomes a
    container query on the page (`container-type: inline-size`, Safari
    16+), threshold decided in PR 2.1 against the iPad widths (§2.3).

Not doing: a merged "Agenda" tab (needs a new page; its own spec), hiding
the offline-unavailable sections, swipe gestures between tabs, a bottom
sheet for "More" (the drawer works and is tested), a hover-expand rail.

## 2. UX

### 2.1 Phone (< 768 px, Phase 1)

- **Top bar** (≈ 56 px): icon logo (home) · band name ▾ (the same
  `BandSwitcher` sheet). No hamburger, no avatar: account lives in More.
- **Bottom bar** (56 px + safe area), fixed, `zIndex.fixed`: five equal
  targets, icon over a short label (11–12 px), active = brand colour +
  `aria-current="page"`. `<nav aria-label={t("nav.main")}>`.
- **More** → the drawer (`CustomOffcanvas`, from the right as today):
  band block, Rehearsals, Requests, theme, account rows. Closing rules as
  today.
- Toasts and the update prompt float above the bar; the last row of any
  list scrolls clear of it.
- Hidden: perform, print, editor (decision 4). There the page uses the whole
  height as today.

### 2.2 Rail and sidebar (≥ 768 px, Phase 2)

```
 ≥ 1280 expanded (240)            768–1279 rail (80)
┌───────────────────┬──────┐     ┌──────┬──────────────┐
│ ▣ Bandmate         │      │     │  ▣   │              │
│ (●) Band name   ▾  │      │     │ (●)  │              │
│ ───────────────    │ page │     │ ───  │    page      │
│ ⌂  Home            │      │     │  ⌂   │              │
│ ♫  Songs           │      │     │ Home │              │
│ ☰  Setlists        │      │     │  ♫   │              │
│ ▦  Shows           │      │     │ Songs│              │
│ ✓  Rehearsals      │      │     │  …   │              │
│ 💡 Requests        │      │     │      │              │
│                    │      │     │      │              │
│ ☀  Light mode      │      │     │  ☀   │              │
│ (◉) Ana López   ⌃  │      │     │ (◉)  │              │
│ «  Collapse        │      │     │      │              │
└───────────────────┴──────┘     └──────┴──────────────┘
```

- Sticky, full height (`100dvh`), its own scroll if the window is short
  (phone landscape).
- Band switcher: expanded = avatar + name + chevron; rail = band avatar.
  Both open `BandSwitcher` as a popover beside the sidebar.
- Account: expanded = avatar (Google photo) + name; rail = avatar. The menu
  opens upwards, fully inside the viewport, same items as today.
- The page area keeps its own `max-width` and centres in what is left.

### 2.3 iPad, by model (CSS points)

| iPad | Portrait | Landscape |
|------|----------|-----------|
| mini (6th, 7th) | 744 → **bottom bar** (Q2) | 1133 → rail |
| iPad (10th, A16), Air 11" | 820 → rail | 1180 → rail |
| Pro 11" (M4) | 834 → rail | 1210 → rail |
| Air 13" | 1024 → rail | 1366 → sidebar |
| Pro 13" (M4) | 1032 → rail | 1376 → sidebar |

Split View and Stage Manager give other widths; the layout follows the
window. Performance mode (the iPad's main use on stage) covers everything,
as today.

## 3. Contract

### 3.1 Links (both phases)

```ts
// src/components/navLinks.ts
export interface NavLinkDef {
  // …existing fields
  /** Phone bottom bar (Phase 1): Home, Songs, Setlists, Shows. */
  bottomTab?: boolean;
}
export type BottomTab = NavLinkDef["to"] | "more";
/** The highlighted tab; "more" for any signed-in route no tab covers. */
export function activeBottomTab(pathname: string): BottomTab;
/** Perform, print and the setlist editor: no bottom bar. */
export function hidesBottomNav(pathname: string): boolean;
```

`offcanvasOnly` (Home) keeps meaning "not in the top header" until Phase 2
removes the signed-in top header; then it goes.

### 3.2 Phase 1 components

```ts
// src/components/navigation/BottomNav.tsx
interface BottomNavProps { onMore: () => void; moreOpen: boolean; }
export const BottomNav: FC<BottomNavProps>;
```

`AppNavbar` renders `BottomNav` below `md` for a known user (unless
`hidesBottomNav`), drops the hamburger there, and filters `bottomTab` links
out of the drawer at that width. It sets `data-app-nav="bottom"` on
`document.documentElement` while the bar is shown (an effect, like
`data-bs-theme`); `src/styles/` defines `--app-bottom-nav` for that
attribute, `0px` otherwise. `MainContent`, `ToastContainer` and
`PwaReloadPrompt` use it.

### 3.3 Phase 2 components

```ts
// src/components/navigation/SideNav.tsx
interface SideNavProps { mode: "light" | "dark"; onToggleMode: () => void; }
export const SideNav: FC<SideNavProps>;   // rail or sidebar by width + preference

// src/lib/sidebarPreference.ts
export function readSidebarCollapsed(): boolean;            // false on any error
export function writeSidebarCollapsed(value: boolean): void; // swallows errors

// src/AuthButton.tsx
interface AuthButtonProps { /* … */ placement?: "below" | "above"; }

// src/components/BandSwitcher.tsx
interface BandSwitcherProps { /* … */ placement?: "below" | "beside"; }
```

`App` lays out `SideNav` + `MainContent` in a row from `md` for a known
user; `AppNavbar` renders only below `md` or without a user.
`--app-top-nav` replaces `ReorderToolbar`'s `NAVBAR_HEIGHT` and the nine
`calc(100vh - 80px)`.

### 3.4 i18n

New keys in `en.json` and `es.json`: `nav.main` (Main navigation /
Navegación principal), `nav.more` (More / Más), `nav.collapseSidebar`,
`nav.expandSidebar`. Rail labels reuse `nav.*`; if "Rehearsals" doesn't fit
in 80 px, a `nav.short.*` set is added in PR 2.2.

## 4. Acceptance criteria

`[unit]` Vitest, `[UI]` dev server / devices.

Phase 1:

- AC1 `[unit]` `activeBottomTab`: `/` → `/`; `/songs/abc` → `/songs`;
  `/setlists/x/edit` → `/setlists`; `/shows/3` → `/shows`; `/rehearsals`,
  `/requests/2`, `/bands/7/settings`, `/offline`, `/about` → `more`.
- AC2 `[unit]` `hidesBottomNav`: true for `/setlists/x/perform`,
  `/songs/x/perform`, `/setlists/x/print`, `/songs/print`,
  `/setlists/x/edit`; false for `/setlists/x` and `/`.
- AC3 `[unit]` `BottomNav` renders Home, Songs, Setlists, Shows and More in
  that order, `aria-current="page"` on exactly one; More calls `onMore`.
  The drawer (phone) lists Rehearsals and Requests and none of the four tab
  links.
- AC4 `[UI]` iPhone widths (375, 393, 430), installed app and Safari tab:
  bar above the home indicator, no content hidden under it at the end of
  Songs and Setlists, a toast and the update prompt above it.
- AC5 `[UI]` Editor on a phone: no bar, Save footer at the bottom, Cancel
  with changes still asks. Perform and print: no bar.
- AC6 `[UI]` A search field focused on iOS: the bar does not cover the field
  or ride on top of the keyboard.
- AC7 `[UI]` 768–991 and ≥ 992 px unchanged (hamburger / one-line header);
  logged out unchanged.
- AC8 `npm run lint`, `npm run build`, `npm test` pass.

Phase 2:

- AC9 `[unit]` `readSidebarCollapsed` returns false when `localStorage`
  throws or holds garbage; write then read round-trips.
- AC10 `[unit]` `SideNav` lists the six links with icons and labels,
  `aria-current` on the active one, theme toggle and account; collapsed
  renders the same links with labels under the icons.
- AC11 `[unit]` `AuthButton placement="above"` and `BandSwitcher
  placement="beside"` render their menus (positioning is checked in UI).
- AC12 `[UI]` 1280 and 1440 px: sidebar, collapse survives a reload; 1024
  and 1180 px: rail; no top header; `ReorderToolbar` sticks at the top of
  the page area.
- AC13 `[UI]` iPad Air 11" (simulator or device, installed app), portrait
  and landscape: rail with labels, every link navigates, band switcher from
  the avatar, account menu opens upwards fully visible. iPad Pro 13"
  simulator, portrait: rail; landscape: sidebar.
- AC14 `[UI]` Setlist editor at 1024 and 1032 px with the rail: the layout
  the container query picks has no horizontal overflow; record which.
- AC15 `[UI]` Logged out, `/login` and `session-lost`: today's top header
  and footer; landing prerender unchanged (`index.html` markup diff empty
  apart from hashes). `offline-cached`: rail/sidebar with the offline
  screens.
- AC16 `[UI]` Performance mode and print views as today.
- AC17 `npm run lint`, `npm run build`, `npm test` pass.

## 5. Tests

- `src/components/__tests__/navLinks.test.ts` — AC1, AC2.
- `src/components/navigation/__tests__/BottomNav.test.tsx` — AC3
  (`renderToStaticMarkup` for the bar; the drawer filter in
  `AppNavbar.test.tsx`).
- `src/lib/__tests__/sidebarPreference.test.ts` — AC9.
- `src/components/navigation/__tests__/SideNav.test.tsx` — AC10.
- `src/__tests__/AuthButton.test.tsx`, a `BandSwitcher` test — AC11.
- Manual: AC4–AC7, AC12–AC16 in the PR descriptions with devices and widths.

## 6. Risks

- **jsdom has no layout.** Which layout shows is CSS (media / container
  queries), so unit tests cover lists, active state and placements; widths
  are checked by hand (AC4, AC12–AC14).
- **iOS keyboard and fixed bars.** Safari keeps `position: fixed; bottom: 0`
  at the layout viewport, so the keyboard usually covers the bar; if it
  rides on top instead (some versions, the installed app), hide the bar
  while a text field has focus (`focusin` / `focusout` on the document).
  AC6 decides.
- **Leaving the editor through the navigation** skips "Discard your
  changes?". Phones are safe (decision 4); with the rail or sidebar it is
  the same as today's top header. A router blocker would fix both; out of
  scope here.
- **The editor's breakpoint move** (decision 10) changes behaviour at
  992–1100 px on desktops too, where the content is now narrower. AC14 and
  the PR 2.1 screenshots cover it.
- **`zIndex` stack.** Bar at `fixed` (1030): under `PickerSheet` (1045),
  modals, the `BandSwitcher` sheet and performance mode, over sticky
  toolbars (1000–1020). Keep it there.

## 7. Out of scope

An "Agenda" page joining shows and rehearsals; badges or counts on tabs;
offline-aware greying of sections; the landing's header; a router blocker
for unsaved changes; changing the account menu's items.

## 8. Files touched (expected)

```
src/components/navLinks.ts                        bottomTab, activeBottomTab, hidesBottomNav
src/components/navigation/BottomNav.tsx           new (Phase 1)
src/components/navigation/SideNav.tsx             new (Phase 2)
src/components/AppNavbar.tsx                      phone top bar without hamburger; < md or no user only (Phase 2)
src/App.tsx                                       SideNav + main in a row (Phase 2)
src/styles/…                                      --app-bottom-nav, --app-top-nav
src/components/ToastContainer.tsx, PwaReloadPrompt.tsx   above the bar
src/components/setlist/ReorderToolbar.tsx         --app-top-nav
src/components/SetlistEditor.tsx                  container query (PR 2.1)
src/components/{Setlists,Requests,Rehearsals,…}View.tsx  calc(100vh - var(--app-top-nav))
src/AuthButton.tsx, src/components/BandSwitcher.tsx      placement
src/lib/sidebarPreference.ts                      new (Phase 2)
src/i18n/locales/{en,es}.json                     §3.4
CLAUDE.md                                         "Header" → "Navigation"; directory tree
README.md                                         Documentation list
```

## 9. Phases and PRs

### Phase 1 — bottom tab bar on phones

**Goal:** on a phone every main section is one tap away at the bottom of the
screen; nothing changes from 768 px up. **Closes:** AC1–AC8.
**Validate (manual):** AC4–AC7 on an iPhone (installed app and Safari tab)
and the desktop browser at 800 and 1280 px.

- **PR 1.1 — the whole phase.** `navLinks` additions, `BottomNav`, the
  phone top bar, the drawer filter, `--app-bottom-nav` and its users,
  i18n, tests.

### Phase 2 — rail and sidebar from 768 px

**Goal:** from 768 px the app has no top header: a rail up to 1279 px
(iPads in portrait among them), a collapsible sidebar from 1280.
**Closes:** AC9–AC17. **Validate (manual):** AC12–AC16 at 1024, 1180, 1280
and 1440 px and on iPad simulators (Air 11", Pro 13") in both orientations.

- **PR 2.1 — room for chrome, no visible change.** `--app-top-nav`
  replaces the hard-coded header heights; the editor's container query
  (decision 10) with screenshots at 992, 1024 and 1280 px.
- **PR 2.2 — `SideNav`.** Rail and sidebar, collapse preference, `AuthButton`
  / `BandSwitcher` placements, `App` layout, CLAUDE.md "Navigation" section.

Definition of done: the `CLAUDE.md` checklist; each phase is done when its
last PR merges with the manual checklist recorded in its description.

## 10. Open questions

- **Q1 — fourth tab: Shows or Rehearsals?** *Decided 2026-11-29: Shows*
  (they carry the setlist and the date that matters). Rehearsals is in
  More; swapping is one `bottomTab` flag. An "Agenda" tab would join them
  but needs its own page (§7).
- **Q2 — iPad mini in portrait (744 px).** With `md` it gets the phone
  layout. Moving the phone/rail boundary to 700 px would give it the rail at
  the cost of a breakpoint the theme doesn't have. Recommendation: keep
  `md`.

# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build & Development Commands

```bash
npm run dev      # Start dev server at http://localhost:5173
npm run build    # tsc -b, SSR pass, client build, precache check (see below)
npm run lint     # ESLint check
npm test         # Vitest unit tests (node + fake-indexeddb)
npm run preview  # Preview production build locally
npm run og       # Regenerate public/og-image.png (needs sharp)
npm run icons    # Regenerate the PWA icons (needs sharp)
npm run vapid-keys # Print a new VAPID key pair for push (docs/setup/push-notifications.md)
```

`postinstall` runs `patch-package`, which applies `patches/` on every
install (local, CI, Cloudflare Workers Builds). Today there is one patch,
`patches/reactstrap++react-popper+2.3.0.patch`: react-popper 2.3's `Manager`
dropped the toggle's ref after StrictMode's simulated unmount (React 19
re-attaches refs), so every reactstrap `Dropdown` menu opened at (0,0) in
`npm run dev` (production was fine). The patch removes that guard. Tested by
`src/lib/__tests__/reactstrapDropdownStrictMode.test.tsx`. If reactstrap or
react-popper changes version, patch-package warns (or fails the install when
the patch no longer applies): redo or drop the patch, and the test tells you
whether it is still needed.

Node: 22 (`.nvmrc`), for `nvm use` and for the Cloudflare Workers Builds
image, which reads it. The deployed site is static, so Node only builds it.

**Hosting** ([docs/setup/cloudflare-deploy.md](docs/setup/cloudflare-deploy.md)):
a Cloudflare Worker with static assets only (`wrangler.jsonc`: `dist/`, SPA
fallback, custom domain `bandmate.party`), built and deployed by Workers
Builds on every push to main (`npm run build`, `npx wrangler deploy`); other
branches get `*.workers.dev` previews. `public/_headers` gives `/assets/*` a
year of `immutable` cache (everything else keeps Cloudflare's
`max-age=0, must-revalidate`, which `sw.js` and `index.html` need). `VITE_*`
values are **build** variables of the Worker. www → apex is a Redirect Rule in
the zone. The old domain (`bandmate.space`, Vercel) is `legacy-domain/`: a
redirect to bandmate.party for every path but `/sw.js`, a retirement worker
that clears the old origin's caches, unregisters and sends open windows to
the new domain (installed apps run from the precache and would never see the
redirect). Deployed from that folder with the Vercel CLI; keep it.

`npm run build` runs four steps: `tsc -b`, an SSR build of
`src/entry-server.tsx` into `dist-ssr/`, the client build, which injects the
prerendered landing into `index.html`, and `scripts/check-precache.mjs`. Use
`npm run build` rather than a bare `vite build` — the latter still succeeds but
ships an empty shell. See [docs/guides/landing-seo.md](docs/guides/landing-seo.md).

`scripts/check-precache.mjs` fails the build when any `.js`/`.mjs`/`.css`/`.html`
file in `dist/` is missing from the service worker's precache manifest (the
app would not start offline). If it fires, look at `globPatterns`,
`globIgnores` and `maximumFileSizeToCacheInBytes` (5 MiB; the main bundle is
≈2 MB) in `vite.config.ts` — don't delete the check.

## Project Overview

**Bandmate** is a band management web application that helps musicians manage songs, setlists, shows, rehearsals and collaborate with band members. Built as a PWA for offline support. Deployed on Cloudflare (Workers static assets) at `bandmate.party`.

**Tech Stack**:
- React 19 + TypeScript
- Vite 6 with PWA support (vite-plugin-pwa/Workbox)
- Supabase (auth, database, real-time, storage, Edge Functions)
- Bootstrap 5 + Reactstrap + Styled Components
- React Router v7
- i18next for internationalization (English/Spanish)
- dnd-kit for drag-and-drop

## Architecture Overview

### Directory Structure

```
src/
├── components/        # React components (views, modals, forms); AppNavbar = the header, navigation/BottomNav = the phone tab bar, navigation/SideNav = the rail / sidebar (see "Header")
├── context/           # React Context: BandContext (global state), ToastContext (notifications; context + types in `toast.ts`, value stable so `useToast()` is safe in effect deps), offlineAuthController (auth modes), offlineDownloadController (running offline download + results)
├── hooks/             # Custom hooks (useSetlistPerformanceData + performanceDataController, performanceTarget, performanceDataSource, snapshotPerformanceDataSource, songPerformanceDataSource, usePerformItems, playNextController, playNextCopy, usePlayNextLibrary, usePlayNextOtherBands; useShowClock, usePerformanceSync, useLocalBackingTracks, useOnlineStatus, useOfflineDownload, useOfflineStartup, useOfflineUpdateCheck, useSetlistTextExport, useInputCapabilities, usePickerState, useSortableSensors, useOpenInBand, useBandFromQuery, useLatest, useSheetSwipe, useOtherBandsSongMatches, usePlaceSuggestions, useMediaQuery, useAccountActions)
├── i18n/              # i18next setup + locales/{en,es}.json
├── lib/               # Utilities (analytics, supabaseClient, authSession, networkErrors, backingTrackEngine, offlineStore, offlineDownloadUi, platform, pwaUpdates, pushSupport, wakeLock, performPosition, sidebarPreference, showClock, isoCodes, pdfWorker, BandStorage, siteConfig, transposition, dates, calendar export)
├── services/          # Supabase + external API data access layer
├── styles/            # CSS design tokens
├── test/              # Vitest setup and fixtures (tests live next to code in __tests__/)
├── utils/             # Pure helpers (songFilters, songSignals, setlistInsert, setlistMove, setlistGroups, deepEqual, performItems, playNext, setlistText, upcomingEvents, bandColors, bandSwitch, pdfPages, sheetSwipe, memberNames, pageTimings, sheetMusicNames, sheetMusicMatch, sheetMusicImport, songMatch, songCopy, sheetMusicCopy, placeSuggestions, eventStatus)
├── theme.ts           # Styled Components theme
├── entry-server.tsx   # Build-time SSR entry for the landing page
├── App.tsx            # Root component: providers, theme attribute, invite redirect, <AppNavbar />, footer
├── AppMain.tsx        # Auth/band gates and <Routes> (offline screens, §7.3)
└── main.tsx           # Entry point
supabase/
├── functions/         # Edge Functions (Deno)
└── migrations/        # Supabase CLI migrations (new migrations go here)
migrations/            # Legacy SQL, applied manually — historical reference
legacy-domain/         # bandmate.space on Vercel: redirect to bandmate.party + retirement sw.js
```

### Key Architectural Patterns

**State Management**: Uses React Context (`BandContext`) as the central state store. Access via `useBandContext()` hook. The context manages:
- Authentication state (user)
- Selected band and band list
- Band selector visibility

**Service Layer** (`src/services/`): All Supabase interactions go through service modules. Components should not call `supabase` directly.

| Service | Domain |
|---------|--------|
| `bandsService.ts` | Bands; membership via the `band_members` join table |
| `bandMembersService.ts` | Member invitations and roles (owner/admin/member/guest); `sendSignInHelpEmail(bandId, memberUserId, locale)` (→ `send-sign-in-help`, never throws, returns a `SignInHelpResult`); `setMemberNickname(bandId, userId, nickname)` (→ `set_band_member_nickname`, 42501 → `PermissionError`); `getBandMemberNames(bandId, userIds)` (→ `get_band_member_names`, one call; used for request authors and the sync host) |
| `accountService.ts` | `updateAccountName(name)`: the signed-in email account's own name (`user_metadata.full_name`) |
| `bandAvatarStorageService.ts` | Band avatar uploads (Supabase Storage) |
| `songsService.ts` | Songs scoped to bands; `getSongsByIds(ids)` fetches only the given songs (performance mode); `getSongTimestamps(ids)` (`id, updated_at`, offline update check); `getSongsForBands(bandIds)` (light rows `id, band_id, title, artist, key, tempo` of several bands in one `.in()` query) feeds the new-song form's "In your other bands" suggestions: `findSongMatches` / `findDuplicateSong` (`src/utils/songMatch.ts`, title ≥ 0.85) and `fillFormFromSong` / `originalKeyToSave` (`src/utils/songCopy.ts`; never copies `timing_data`, sheet music or `has_backing_tracks`); `createSongs(inputs)` (one insert, user from `getSessionUser()`, 42501 → `PermissionError`) backs **Copy from another band** in `/songs` (`CopySongsFromBandModal`, `src/components/songs/`: pick one of your other bands, check songs, those already in this band marked, `songCopyInput`). The edit modal (`EditSongModal`, from the library, setlist detail and editor) shows the same panel (`useOtherBandsSongMatches`, `src/hooks/`, shared with the new-song form) with **Fill empty fields** / **Replace all** (`fillFormFromSong(…, { onlyEmpty })`); the song stays the same row (setlists, sheet music, timings kept), each suggestion lists what it adds / changes (`copyGain`) and one that brings nothing isn't shown; `originalKeyOnEdit` writes or clears `original_key` (`UpdateSongInput.original_key: string \| null`) only when the copy changed the key |
| `songSheetMusicService.ts`, `sheetMusicStorageService.ts` | Sheet music PDFs per song (table + Storage), band-wide order via `position`; `addSheetMusic(file, …)` uploads first, then inserts the row (no row with an empty `file_url`); `updateSheetMusicDetails` (name, instrument); `replaceSheetMusicFile` keeps the row (position, timings that fit, preferences) and writes the file to a **new path** (`sheetMusicPath(…, version)`) so offline copies go outdated — never overwrite a path in place; the add modal takes several PDFs at once (`UploadQueueRows`, one `addSheetMusic` at a time, failed rows stay for Retry) with name and instrument suggested by `src/utils/sheetMusicNames.ts`; `/songs` has **Import sheet music** (`ImportSheetMusicModal`, `src/components/sheet-music/`, editors): many PDFs or a folder, each matched to a song by title (`sheetMusicMatch.ts`), reviewed (`sheetMusicImport.ts` rows: matched / ambiguous / unmatched / already uploaded by name) and uploaded one at a time; `getSheetMusicSummary(bandId)` (one query, `songs!inner(band_id)`) gives each song's PDF count and instruments for the library's badge and sheet-music filters and the setlist detail's PDF badge (`filterBySheetMusic` in `songFilters.ts`; a failed load hides both, no toast); `getSheetMusicForSongs(ids)` loads several songs in one `.in()` query, grouped by song; `listSheetMusicFolderSizes` / `createSheetMusicDownloadUrl` size and fetch files for offline downloads; `getSheetMusicFingerprintRows(songIds)` (offline update check); `copySheetMusicToSong(sourceSongId, { songId, bandId })` copies another band's PDFs into a song as this band's own files (`copySheetMusicFile` = `storage.copy`, server-side; skips name + instrument duplicates via `sheetMusicToCopy`; no page timings; a failed insert removes the copied object), from the edit modal's **Copy sheet music (N)** (asks first; written at once, not on Save) and, after the song is created, from "Also copy its / their sheet music" in the new-song form and the bulk copy (`pairCopies` in `songCopy.ts` pairs each source with its new row) |
| `sheetMusicPreferencesService.ts` | Per-user preferred PDF per song (`user_sheet_music_preferences`) + device-local preferred instrument |
| `setlistsService.ts` | Setlists with embedded song references (JSONB `songs` column, no foreign key); `getSetlistFingerprintRows(ids)` (`id, updated_at, songs`, offline update check); `withoutMissingSongs(items, hasSong)` drops song items whose song was deleted (renumbers, `normalizeMedleys`, same array when nothing is missing) — the editor, the detail view and `useSetlistPerformanceData` apply it once the songs have loaded (performance mode used to show such an item as an empty note), so the editor's next Save writes the setlist without it; `removeSongFromSetlists(bandId, songId)`, called by `deleteSong` after the delete (a failure only logs), takes a deleted song out of every setlist of its band; `removeSongsWithNotes(items, songIds)` removes songs with their attached notes (see "Attached notes"); `updateSetlistItemsIfUnchanged(setlist, items)` (Play next) writes only if `updated_at` still matches (zero rows → `SetlistConflictError`, 42501 → `PermissionError`, user from `getSessionUser()`) |
| `showsService.ts` | Show/gig scheduling; `getUpcomingShowsForBands(ids)` loads several bands' upcoming shows in one `.in("band_id")` query (`[]` without a round-trip for no ids); `getShowVenueHistory(bandId)` (`venue, venue_address, event_date`, newest first) feeds the venue suggestions (see "Venue suggestions"); `UpdateShowInput.venue` / `venue_address` take `null` to clear (an `undefined` field is dropped from the update); `markShowCancelled(show)` takes the row: dated before today → `cancel_past_event` (no push), else a plain update; `reopenShow(id)` → `upcoming`; `getShowsToConfirm(bandId)` (open, dated in the last 30 days before today, newest first) ([docs/specs/event-completion.md](docs/specs/event-completion.md)) |
| `rehearsalsService.ts` | Rehearsal scheduling; `getUpcomingRehearsalsForBands(ids)`, same shape; `getRehearsalLocationHistory(bandId)` feeds the location suggestions; `UpdateRehearsalInput.location` takes `null` to clear; `markRehearsalCancelled(rehearsal)` / `reopenRehearsal(id)` / `getRehearsalsToConfirm(bandId)`, same rules as shows |
| `eventStatusService.ts` | `cancelPastEvent(kind, id)` → `cancel_past_event` RPC (42501 → `PermissionError`); call it through `markShowCancelled` / `markRehearsalCancelled` |
| `requestsService.ts` | Band requests/proposals with comments and votes |
| `reportsService.ts` | Band reports/statistics |
| `calendarSubscriptionService.ts` | Per-user iCal feed subscriptions (served by the `calendar-feed` Edge Function): shows/rehearsals toggles, time zone, one-tap subscribe links (`webcal://`, Google, Outlook.com) |
| `performanceSessionService.ts` | Real-time sync sessions using Supabase Realtime; `updateSongIndex(sessionId, index, { itemKey, itemsUpdatedAt }?)` also writes the host's item key and setlist version, and falls back to the index alone (for the page's life) when the columns are missing (`PGRST204`, migration not applied) |
| `pushSubscriptionService.ts` | Push notifications: this browser's subscription row (`savePushSubscription` → `register_push_subscription` RPC, `deletePushSubscription`, `hasPushSubscription`, `updatePushSubscriptionLocale`) and per-band mutes (`getMutedBandIds`, `setBandMuted`). Browser side: `src/lib/pushSupport.ts`, see "Push notifications" |
| `offlineSetlistService.ts` | Offline copies of setlists in IndexedDB (via `src/lib/offlineStore.ts`): reads filtered by the current user (`prefetchOfflineReads` warms the list during the A6 race), `confirmSignedInUser`, `wipeAll`, schema-wipe notice, events; downloads (`planDownload`, `downloadSetlist`, `resumeInterruptedDownloads`, `cancelDownload`, `removeSnapshot`, `collectGarbage`, `requestPersistence`, `listInterruptedDownloads`, `getStorageUsage`). perform mode (PR 2.4): `refreshSnapshotRows`, `patchSnapshotSetlist`, `patchSnapshotPreference`, `recordLocalPreference`, `flushLocalPreferences`, `markSnapshotFileMissing`. Update check (PR 3.1): `checkForUpdates`, `verifySnapshot`. See "Offline store", "Offline downloads", "Offline update check" and "Offline download UI" below |
| `groqService.ts`, `aiSetlistService.ts` | AI setlist generation/optimization (Groq) through the `groq-chat` Edge Function; `groqService.isConfigured()` is the public `VITE_AI_FEATURES === "true"` flag |
| `spotifyService.ts`, `musicBrainzService.ts`, `metadataService.ts`, `lyricsService.ts`, `youtubeService.ts` | External metadata/lyrics integrations; Spotify through the `spotify-metadata` Edge Function (null on any failure) |

**Routing Pattern**: Protected routes show `BandSelector` overlay when user is logged in but no band is selected.

| Route | Description |
|-------|-------------|
| `/` | Landing (logged out) / dashboard (logged in), plus My upcoming events across bands when in 2+ bands |
| `/login` | Login |
| `/songs` | Song library (requires auth + band) |
| `/songs/print` | Printable songbook |
| `/songs/:songId/perform` | Performance mode for one song (online only) |
| `/setlists` | Setlist management |
| `/setlists/:setlistId` | Setlist detail view |
| `/setlists/:setlistId/edit` | Setlist editor with drag-drop |
| `/setlists/:setlistId/perform` | Performance mode (fullscreen lyrics) |
| `/setlists/:setlistId/print` | Printable setlist |
| `/shows` | Show scheduling |
| `/shows/:showId` | Show detail view |
| `/rehearsals` | Rehearsal scheduling |
| `/rehearsals/:rehearsalId` | Rehearsal detail view |
| `/requests` | Band requests/proposals |
| `/requests/:requestId` | Request detail (comments, votes) |
| `/bands/:bandId/settings` | Band settings/members panel |
| `/invite/accept` | Invitation acceptance flow |
| `/offline` | Offline setlists: this device's copies across bands (works offline, no band needed) |
| `/about` | About page |
| `/privacy` | Privacy policy |
| `/terms` | Terms of service |

Unknown paths redirect to `/`. The source of truth is the `<Routes>` block in `src/AppMain.tsx`. Offline, most
routes render a fallback instead (see "Offline screens").

**Navigation by width** ([docs/specs/app-navigation.md](docs/specs/app-navigation.md)).
Logged out (and while auth resolves below `md`): the top header everywhere.
Signed in (`session` or `offline-cached`): below `md` the header + the phone
bottom bar; from `md` the **side navigation** (`SideNav`, below) and no
header. `App` lays out `<AppNavbar />` then a row of `SideNav` (only with a
user) and the page column (`AppColumn`, `min-width: 0`).

**Header** (`src/components/AppNavbar.tsx`,
[docs/specs/app-header.md](docs/specs/app-header.md)). Hidden from `md` up
when there is a user or auth is still resolving (no flash of the header
before the side navigation); its measured height then drops to 0. Desktop and offcanvas
render from one `NAV_LINKS` array (`src/components/navLinks.ts`); the active
rule lives only in `isNavLinkActive`. The desktop layout starts at `lg`
(992 px): its `max-width` queries use `theme.breakpoints.lgDown` (991.98 px),
never `lg`, or both layouts apply at exactly 992 px. Home is offcanvas-only
(the logo is the home link on desktop). About is not a nav link: it is
reached from the footer and the user menu.

**Phone bottom bar** (`src/components/navigation/BottomNav.tsx`,
[docs/specs/app-navigation.md](docs/specs/app-navigation.md) Phase 1): below
`md` (768 px), for a known user (`session` or `offline-cached`), Home ·
Songs · Setlists · Shows (the `bottomTab` entries of `NAV_LINKS`) · More.
`activeBottomTab(pathname)` picks the highlighted tab (any other route →
More); More opens the same drawer with only the non-tab links, band, theme
and account (the hamburger, hidden below `md` while the bar shows, opens it
with every link). `hidesBottomNav(pathname)` drops the bar on perform, print
and the setlist editor (its Save footer, and Cancel's "Discard your
changes?"). While it shows, `AppNavbar` sets `data-app-nav="bottom"` on
`<html>`, which gives `--app-bottom-nav` (bar + safe area, else `0px`,
`src/styles/design-tokens.css`) a value: `App`'s wrapper pads by it and
toasts and `PwaReloadPrompt` float above it. Anything new fixed to the
bottom of the screen uses the same variable. The viewport has
`viewport-fit=cover` (`index.html`; without it iOS reports every
`env(safe-area-inset-*)` as 0 and the bar sat under the home indicator), so
the page runs under the home indicator and, in landscape, the notch: `App`'s
wrapper pads by the left/right insets (and the bottom one without the bar),
and a full-screen fixed layer (performance mode, `PickerSheet`, the drawer)
pads itself by the insets it touches. The top inset (status bar / notch of
the installed app): the header pads its top by it (so `--app-top-nav`
includes it), the side navigation too, and with the side navigation `App`
pads the page column and draws `StatusBarBackdrop` (a fixed strip, `md` up)
over it. Sticky offsets and heights use `--app-top-chrome` (`max` of
`--app-top-nav` and the inset), not `--app-top-nav`.
**Known iOS 26 limitation:** in the installed app, iOS blurs a strip below
the status bar that reaches ≈15–20 pt past `safe-area-inset-top`, so the
phone header's first row (band switcher) looks soft. It is drawn by the
system, not by the header's `backdrop-filter`. Tried and reverted (#228,
#229): extra header padding (the gap needed looks wrong),
`apple-mobile-web-app-status-bar-style="black"` (no effect) and a fixed
solid strip under the status bar (no effect). Dropping `viewport-fit=cover`
is not worth it (the bottom bar would sit under the home indicator).

**Side navigation** (`src/components/navigation/SideNav.tsx`, Phase 2):
sticky, full height, `zIndex.sticky`; hidden below `md` (`mdDown`) and in
print; performance mode covers it. 768–1279 px: the **rail** (80 px, icon
over a short label for every `NAV_LINKS` entry, band as its `BandAvatar`,
theme icon, account avatar). From 1280 px (`useMediaQuery`): the
**sidebar** (240 px: logo, band name, labels beside icons, "Collapse
sidebar"), collapsible to the rail per device (`bandmate_sidebar_collapsed`,
`src/lib/sidebarPreference.ts`, read/written in try/catch; `wipeAll()`
leaves it). Only the links scroll: the band switcher (`BandSwitcher
placement="beside"`) and the account menu (`AuthButton placement="above"`)
must stay outside any scroll container or their popovers get clipped.
Expanded and at least 800 px tall (`ACCOUNT_SECTION_MIN_HEIGHT`), the
sidebar shows the user menu's everyday rows as an **account section** above
the account button (`AccountShortcuts`, same folder: offline setlists,
notifications, language, theme, About, check for updates; smaller and
dimmer than the links) and passes `hideShortcuts` to `AuthButton`, whose
menu then keeps who is signed in, Your name and Sign out (never one click
away: it wipes the offline copies). Language and the update check live in
`useAccountActions` (`src/hooks/`), shared by both.
Phone-only max-width queries
use `theme.breakpoints.mdDown` (767.98 px), like `lgDown`.
The top header's height is `--app-top-nav`, **measured** by `AppNavbar`
(ResizeObserver: 71 px desktop, 65 px with the hamburger, 53 px on a phone;
removed on unmount): sticky offsets below it (`ReorderToolbar`) use `--app-top-chrome` (it or the status-bar inset), and a
page that fills the screen uses `min-height: var(--app-page-min-height)`
(100vh minus both bars). Never hard-code the header height again.

### Data Flow

1. User authenticates with Google (OAuth) or email and password through Supabase Auth
2. `BandContext` loads user's bands via `band_members` table (not `bands.owner_id`)
3. Selected band ID persists to localStorage via `BandStorage` utility
4. Components fetch band-scoped data (songs, setlists, shows) using the selected band ID

**Opening a page of another band** (`useOpenInBand()`, `src/hooks/`): the
detail views take role and header from `selectedBand`, so a link into band B
while A is selected must switch first. The hook calls `setSelectedBand(B)`
(only when it differs), then `navigate(path)` in the same handler (one React
batch; never move the navigate into an effect), then an info toast
`home.switchedToBand`. An unknown band id navigates without switching.
Upcoming shows and rehearsals are merged and sorted by `mergeUpcomingEvents`
(`src/utils/upcomingEvents.ts`: date, then time with no time last, then band
name, then name; date strings compared as strings, never through
`new Date()`), with `eventPath` / `eventLink` for their routes. The dashboard's
row is `UpcomingEventRow` (`src/components/home/`): two lines, a date block
(weekday, day, month) and one meta line (band · type · place · time ·
countdown, amber only within `SOON_DAYS`), the Setlist / Show chip on the
right (under the meta line below `md`). In `MyUpcomingEvents` the date block
takes the band's colour (`bandColorMap`, `src/utils/bandColors.ts`: one
`BAND_COLORS` entry per band by ascending id, wrapping after eight); without
`bandColor` it is purple for a show, cyan for a rehearsal. `Home` renders the greeting first,
then, with two or more bands, `MyUpcomingEvents` (same folder), then the band
section headed by the band's name, which opens with `EventsToConfirm` (same
folder, only with `canManageEvents`): the band's open shows and rehearsals
of the last 30 days, "Yes, it happened" / "It didn't happen" per row, 5 then
"Show all (N)"; a failed load renders nothing (no toast, no
`reportNetworkFailure()`). Presentational part: `EventsToConfirmBody`. `MyUpcomingEvents` has its own effect keyed by
the sorted band ids (a `refreshBands()` with the same bands doesn't refetch),
both `ForBands` reads, six rows then "Show all", a band chip on every row, and
row / Setlist / Show chip taps through `useOpenInBand`. Its load failure is an
inline line + Retry: no toast and no `reportNetworkFailure()` (the band
dashboard is the only reporter). Not rendered offline or in `session-lost`.

**`?band=<id>` on any route** (`useBandFromQuery()`, called in `AppMain`; a
tapped push notification opens `/shows/:id?band=7`): once auth and bands have
resolved it selects that band with the same rule as `useOpenInBand`
(`bandToSwitchTo`, `src/utils/bandSwitch.ts`: only when it differs, unknown
id → no switch), drops the param with a `replace` (path and other params
kept) and toasts `home.switchedToBand`. While it is pending `AppMain` renders
its spinner, so no frame of the page shows the old band.

### Offline-safe auth

`supabase.auth.getUser()` asks the auth server, so offline it returns no user.
`BandContext` and the paths performance mode depends on (`getSetlist`,
`getMyBands`, `getUserBandRole`, `setMySheetMusicPreference`,
`usePerformanceSync`, `AuthButton`) use the locally stored session instead:
`getSessionUser()` in `src/lib/authSession.ts`.
New read paths that must work offline should do the same. The Supabase runtime
cache uses `NetworkFirst` with `networkTimeoutSeconds: 4`, so on weak signal it
falls back to the cache instead of hanging. That rule matches only
`/rest/v1/` and `/auth/v1/`; Storage (`/storage/v1/`, PDFs) is never cached by
the service worker. See
[docs/intents/offline-performance.md](docs/intents/offline-performance.md).

**Auth modes** (`src/context/offlineAuthController.ts`, spec §7.1). `BandContext`
owns one `OfflineAuthController` and exposes `authMode` next to `user`:

| `authMode` | When | `user` | Offline copies |
|------------|------|--------|----------------|
| `session` | valid session | Supabase `User` | that uid's, visible |
| `offline-cached` | `getSession()` failed with `AuthRetryableFetchError` (or didn't answer within 750 ms, online or offline) and `last-user` exists | `OfflineUser` (`{ id, offlineCached: true }`) | `last-user`'s, visible |
| `session-lost` | no stored session / involuntary `SIGNED_OUT`, `last-user` exists | `null` | hidden, **not** deleted |
| `signed-out` | no session, no `last-user` | `null` | none |

- `user` is typed `AppUser = { id } & Partial<Omit<User, "id">>`: only `id` is
  guaranteed and every other field is optional, so the compiler makes you
  handle `offline-cached`. Hide what isn't there (`AuthButton` shows "Offline"
  instead of an email). Read the user from `useBandContext()`, not from a
  second `getSession()`.
- **`getSession()` is not awaited when `last-user` exists** (A6, online or
  offline: weak signal reports online): with an expired token it takes ≈25 s
  to fail. It is raced against `GET_SESSION_OFFLINE_TIMEOUT_MS` (750 ms), and
  `last-user`'s snapshot list is read in parallel (`prefetchOfflineReads`,
  used only once that uid is current) so the offline home renders right after;
  on timeout `last-user` resolves `offline-cached` **provisionally**, and the
  late answer reconciles (same uid → `session`; other uid → wipe, then
  `session`; retryable error → stay; other `null` → `session-lost`).
- A provisional or cached state never runs confirmed-state side effects: no
  `confirmSignedInUser`, no wipe, no `last-user` write, no
  `BandStorage.clearSelectedBandId()`.
- `last-user` (IndexedDB) is written only by `confirmSignedInUser()` on a
  **confirmed** session (`getSession()` / an auth event carrying a session).
- Back online in `offline-cached`, `BandContext` calls `recheck()`.
- Bands (`src/context/bandResolution.ts`, §7.2): `getMyBands(userId)` with a
  session; `listOfflineBands()` in `offline-cached` or when `getMyBands()`
  fails with a **network** error (`isNetworkError`, `src/lib/networkErrors.ts`).
  An HTTP error keeps the no-band UI, with no fallback. `getMyBands` takes the uid
  from the context and never reads the session again. `isResolvingBand`
  always ends.

**Offline wipe rules — exactly two triggers** (spec §3.5 #6). `wipeAll()` clears
the IndexedDB store (`last-user` included) and every
`bandmate_perform_position_*`, `bandmate_show_clock_*` and
`bandmate_setlist_candidates_*` localStorage key. It runs **only**:
1. on user-initiated sign-out: `AuthButton.logout` calls
   `performUserSignOut(wipeAll, signOutEverywhereOrLocally)`, which awaits the
   wipe **before** signing out and marks the resulting `SIGNED_OUT` as
   voluntary. `signOutEverywhereOrLocally()` (`src/lib/authSession.ts`) removes
   the local session when the server can't be reached (offline, network error,
   > 3 s): auth-js `signOut()` keeps it on a network error, for every scope;
2. inside `confirmSignedInUser(uid)` when `uid` differs from `last-user`,
   before that uid becomes current.

Never wipe on a `null` session, on an involuntary `SIGNED_OUT` (failed refresh,
another tab, `youtubeService.requestAuthorization()`) or on a provisional
state — those **hide** (`setOfflineCurrentUser(null)`). Don't add a third
caller.

### Offline store

`src/lib/offlineStore.ts` is private to `offlineSetlistService` (components and
hooks never import it or `idb-keyval`). One database `bandmate-offline`, one
store `kv`, prefixed keys: `meta`, `last-user`, `schema-wipe-notice`,
`band:{id}`, `snapshot-meta:{setlistId}`, `snapshot:{setlistId}`,
`file:{storagePath}`, `download:{setlistId}` (layout: spec §3.3).

- Every read filters by the id set with `setOfflineCurrentUser(id, {
  authenticated })`; `null` returns empty/null. `authenticated` is `true` only
  in `authMode: "session"` (the controller sets it); downloads need it. Reads never throw: an empty store and
  `storage-unavailable` (no IndexedDB, open fails) both return empty/null;
  only `openOfflineStore()` rejects, with `OfflineError("storage-unavailable")`.
- `meta.schemaVersion !== OFFLINE_SCHEMA_VERSION` (or a record of another
  version) wipes the store, keeps `last-user`, and records the lost setlists
  in `schema-wipe-notice` (`getSchemaWipeNotice()` / `dismissSchemaWipeNotice()`).
  Dismissing removes the current user's entries and the key goes when none are
  left (no per-user dismissal list: the store holds one user's data, A1).
  `wipeAll()` deletes it too: it names setlists.
  **Bumping `OFFLINE_SCHEMA_VERSION` deletes every offline copy on every
  device: justify it in the PR description.** Old `snapshot-meta` records must
  keep `setlistId`, `setlistName`, `userId`, `bandId` (the one cross-version
  contract).

### Offline downloads

`planDownload(id)` fetches rows, sizes each storage folder (`list()`,
concurrency 4) and marks files already in the store (by storage path) —
no writes. `downloadSetlist(plan)` writes the journal `download:{id}` first,
fetches files **one at a time** (a 60 s no-progress timeout per file,
`src/lib/offlineFetch.ts`), then commits meta + snapshot + band and deletes
the journal in one transaction. Pre-conditions reject (`OfflineError`:
`not-authenticated`, `offline`, `plan-stale` — plan > 10 min or not from this
page, `download-in-progress`, `storage-unavailable`); per-file failures,
quota, cancel and interruptions are **returned** in `DownloadResult`. Rules
that keep it correct (spec changelog, PR 2.2b) — keep them when changing it:

1. **Wipe during a download.** Every download write goes through
   `transact(..., { epoch })`, which reads `meta.epoch` in the same
   transaction and writes nothing if a clear (`wipeAll`, schema wipe, any tab)
   replaced it. A local wipe also aborts the running fetch. Never write a
   download record with plain `writeKey`/`writeMany`.
2. **Auth drops.** Before each file **fetch** the owner must still be the
   `authenticated` current user and `navigator.onLine` not `false` (never the
   context's `isOnline`: its forced-offline window would skip every
   remaining file after one failure; one file's network error only marks that
   file). Otherwise the rest is recorded as `network` and the journal stays
   for `resumeInterruptedDownloads()`. The **commit** is local: it needs only
   an unchanged epoch and the plan's owner as current uid, so it runs offline
   and in `offline-cached`; `session-lost` or another uid commits nothing. A
   resume with every file stored commits offline too.
3. **GC** (`collectGarbage`) is one readwrite transaction and keeps every file
   any `snapshot:` or `download:` record references, **whatever its
   `userId`**, plus the running job's files. It is the only thing that deletes
   `file:` keys besides `wipeAll`.
4. **One download per device**: an in-tab claim plus the Web Lock
   `bandmate-offline-download` (`ifAvailable`); without Web Locks only the
   in-tab claim holds.

### Offline update check

Phase 3 (PR 3.1, spec §6.1–§6.5). `checkForUpdates(ids?)` checks every
snapshot of the current user with **three cheap queries for all of them**
(`getSetlistFingerprintRows`, `getSongTimestamps`,
`getSheetMusicFingerprintRows`) and compares them **field by field** with
`meta.fingerprint` (never the hash: it is `""` without `crypto.subtle`;
timestamps are compared as strings, never parsed). Match → only
`lastCheckedAt`; mismatch → `refreshSnapshotRows` (rows committed, A3); no
setlist row → `deleted` (rows kept). Freshness comes from files alone:
`outdated` ⇔ a `missingFiles` entry with reason `not-downloaded`. It never
fetches a PDF or calls Storage (`lastDiff.filesToDownload[].bytes` is `null`;
sizes come from a plan). Offline or a network error → every result
`unknown/offline`, nothing written; without a session it rejects
`not-authenticated`. Overlapping checks share one run (a subset joins a full
one).

- `refreshSnapshotRows` always recomputes the fingerprint from the rows it
  fetched (a stale one would refresh on every check) and writes `lastDiff`:
  `applied` / `filesReleased` from the last refresh that changed rows,
  `filesToDownload` always what the rows still lack.
- **Triggers** (`useOfflineUpdateCheck.ts`): `useOfflineStartup` runs it
  after resume + GC with a session online — at once on app start, 5 s
  (`ONLINE_CHECK_DEBOUNCE_MS`) after the connection returns (a flap
  restarts the wait); `useOfflineUpdateCheckOnOpen(id)` in
  `SetlistDetailView`. Never on a timer, never while performing (perform
  mode refreshes rows itself, §8.2). Results reach the UI only through
  `snapshot-changed`; no toasts.
- `verifySnapshot(id)` (§6.5, works offline) reads every stored file back
  (recorded size + a first byte). All good → `verifiedAt`; a bad one joins
  `missingFiles` (`unknown`, `partial`) and, online only, its `file:` record
  is deleted so Retry refetches it. `not-downloaded` files don't fail it.

Quota (§4.5): a file that fails with `QuotaExceededError` (also Safari's
aborted-transaction form, `isQuotaExceeded`) is recorded as `quota` and only
smaller files are tried after it; a commit that doesn't fit is retried once
after GC, then returned as `failed` / `quota-rows`. Tests inject quota with
`__setWriteFaultForTests` (fake-indexeddb has none).

### Offline download UI

No feature flag: the offline UI shipped to everyone in PR 2.6 (after the §11
device checklist). Short entry point: [docs/OFFLINE.md](docs/OFFLINE.md).

"Make available offline" (PR 2.3) lives in `src/components/offline/`:
`OfflineDownloadAction` (variants `setlist`, a link-style action rendered
inside `OfflineStatusRow`, `show` in `ShowDetailView` for the linked setlist,
`toolbar` in performance mode's top bar), `OfflineStatusRow` (setlist detail,
under the title: the one line for the setlist's offline state — the
`setlist` action / progress / Retry, badge, Remove, interrupted notice with
Resume/Discard; see
[docs/specs/setlist-actions-layout.md](docs/specs/setlist-actions-layout.md) §2.5),
`OfflineBadge` (also in `SetlistList`),
`OfflineDownloadModal` and the presentational `OfflineDownloadBodies`. The
plan → confirm → progress flow is `useOfflineDownloadFlow` (its own file,
also used by the schema-wipe notice's Download buttons).

- **One owner for the running download:** `offlineDownloadController`
  (`src/context/`, plain TS, read with `useOfflineDownloadState()`) holds the
  promise, latest progress and each setlist's last result, so the modal
  re-attaches after navigation (A4). Start downloads through it
  (`start(plan, name)`), never by calling `downloadSetlist` from a component.
  It also holds a Screen Wake Lock (`src/lib/wakeLock.ts`) while a download
  runs and bumps `revision` when the page becomes visible again.
- **Every role** sees and can use the action (A7); it is disabled with "Needs
  a connection" unless online with `authMode: "session"` (A8).
- **Remove only in the setlist detail** — never in the toolbar variant
  (performance mode renders from the snapshot from 2.4 on). `RemoveOfflineCopy`
  is the button + `ConfirmModal`.
- **Freshness UI (PR 3.2):** `OfflineBadge` shows one state,
  `offlineBadgeState(meta)` (`src/lib/offlineDownloadUi.ts`): deleted >
  partial > outdated > available. **Outdated** → "Update offline copy":
  the same `useOfflineDownloadFlow` (`begin({ update: true })`, update
  wording; the plan already fetches only files the device lacks). In the
  detail it is a notice with the count of new PDFs (the size shows in the
  confirmation: the check never calls Storage); in performance mode's
  toolbar only a button (no banner on stage). **Deleted** → no download
  action anywhere, the badge shows on the toolbar too, and the detail says so
  with Remove: `SetlistDetailView` renders `<OfflineSetlistDetail online />`
  when `getSetlist` answers `PGRST116` and the device has a copy (else the
  old toast + bounce); offline, `OfflineSetlistDetail` offers Remove only for
  a deleted copy.
- **Offline setlists (PR 3.4):** `/offline` (`OfflineSetlistsManager`),
  from the user menu's "Offline setlists" (session and `offline-cached`).
  Device-local, so one page online and offline, every role, and it skips the
  band gate like `/invite/accept`; without a known user it redirects to `/`.
  Shows the copies' bytes and the device's usage / quota
  (`useOfflineStorageUsage`), whether storage is persisted (+ "Ask to protect
  them" → `requestPersistence`), every copy of the current user sorted by
  band (`useOfflineBands`) with badge, saved / updated / verified dates and
  size, Verify (`verifySnapshot`), Update / Retry (`OfflineDownloadAction`
  variant `manage`: no badge, nothing for a current copy) and Remove;
  "Check for updates" (`checkForUpdates()`, session + online), interrupted
  downloads with Resume / Discard, the schema-wipe notice and, in an iOS
  browser tab, the install hint. It is the one place online that lists a
  copy deleted on the server.
- The confirmation reuses `ConfirmModal` (`children` slot); on iOS it says
  "Saved on this device, in this app" and, in a browser tab
  (`src/lib/platform.ts`), shows the install hint (§9.1).
- **App start:** `useOfflineStartup()` (called in `AppContent`) runs
  `resume()` then `collectGarbage()` once the user is known (`session` or
  `offline-cached`) and again when the connection returns; then, with a
  session online, the update check (see "Offline update check").

### Offline screens (PR 2.5)

Routing lives in `src/AppMain.tsx` (extracted from `App.tsx`; the navbar is
`src/components/AppNavbar.tsx`). **"Offline" is `useOfflineUi()`**: a user known (`session`
or `offline-cached`) and the context's `isOnline` false, which includes
`reportNetworkFailure()`'s forced-offline window. `<OfflineAware offline={…}>` renders
the offline screen *instead of* the online view (the online view is not
mounted: no fetches, no toasts); when `isOnline` returns, the same URL renders
its online view again. Nothing navigates. Spec §7.3.

| Route offline | Renders |
|---------------|---------|
| `/` | `OfflineHome`: schema-wipe notice, the selected band's snapshots (`OfflineSetlistList`), interrupted downloads. No dashboard fetch |
| `/setlists` | `OfflineSetlistsPage` (notice + the same list) |
| `/setlists/:id` | `OfflineSetlistDetail` from `getSnapshot` (items, PDF counts, badge, Perform), or "Not available offline" |
| `/setlists/:id/perform` | unchanged: the snapshot source (§8.2) |
| `/login`, `/about`, `/privacy`, `/terms` | unchanged |
| every other route | `NeedsConnection` ("This page needs a connection" + link home) |

- **Band gate offline:** `BandSelector` is never shown. No local bands →
  `OfflineEmptyState`; several and none selected → `OfflineBandPicker`.
- **`session-lost`:** `BandContext.hiddenOfflineCount` (via `getLastUserId` +
  `countHiddenSnapshots`, only in that mode) makes `Home` render
  `OfflineLockedHome` ("Sign in again…", a count, no names), online or offline.
- **Schema-wipe notice** (`SchemaWipeNotice`, A4): online dashboard, offline
  home and offline list. A row's successful download (or `setlist-not-found`)
  dismisses that entry; Dismiss clears them all.
- **Weak signal:** `Home`, `SetlistsView` and `SetlistDetailView` call
  `reportNetworkFailure()` when their load fails with `isNetworkError`; the
  gate then shows the offline screen. HTTP errors keep the old behaviour.
  Detail skips its toast + bounce only in that case.
- `BandAvatar` shows the band initial when the image fails to load
  (offline `/storage/v1/` is never cached).
- Offline screen data hooks: `useOfflineSnapshotList`, `useOfflineSnapshot`,
  `useInterruptedDownloads`, `useSchemaWipeNotice` (`src/hooks/useOfflineDownload.ts`).

**Dev hook:** in `npm run dev`, `window.__bandmateOffline` exposes
`planDownload`, `downloadSetlist`, `download(id)`, `listSnapshots`,
`getStorageUsage`, `listInterruptedDownloads`, `resumeInterruptedDownloads`,
`cancelDownload`, `removeSnapshot`, `collectGarbage`, `getFile`,
`getSnapshotMeta`, `checkForUpdates`, `verifySnapshot`
(`src/lib/devOfflineHook.ts`, loaded from `main.tsx` behind
`import.meta.env.DEV`; production builds contain no reference to it — keep it
that way).

**Online status** (`useOnlineStatus` hook): `navigator.onLine` plus the
`online`/`offline` events, and `reportNetworkFailure()`, which forces offline
after a failed request (captive portals, signal with no data): 30 s, doubling
on each consecutive failure up to 5 min (failures inside a running window
don't escalate). **Pair every `reportNetworkFailure()` site with
`reportNetworkSuccess()` on success**: it resets the backoff (it does not end a
running window; a service-worker cache answer looks like a success). A real
`online` event ends the window and resets too. Read them from
`useBandContext()` (`isOnline`, `reportNetworkFailure`, `reportNetworkSuccess`)
so the whole tree shares one value; don't call the hook again elsewhere.
`BandContext` reports `getMyBands()` network failures (not HTTP errors) and
successes, and always ends band
resolution so a failed load renders the no-band UI instead of a spinner.

**Account menu** (`src/AuthButton.tsx`, one component, two layouts). In the
side navigation it is `variant="dropdown"` with `placement="above"` (the menu
opens upwards, left-anchored; `compact` in the rail = the avatar alone, the
expanded sidebar shows the name, full width). The header still renders it
`compact` (from `lg`), but a signed-in user no longer sees the header there.
In both, a trigger (the avatar, plus the
account's name or email when not compact) opens a floating menu (closed by
Escape, a click outside or the trigger). In the mobile drawer (`CustomOffcanvas`) it is
`variant="inline"`: the same content as flat rows of the drawer (account
header, Language, Offline setlists, About, Your name, Notifications, Check for updates, Sign out) with
`onAction` closing the drawer. Notifications shows only in `session` and
online; it opens the modal
through `notificationSettingsStore`, rendered by `NotificationSettingsHost`
in `App` (a modal inside the drawer would unmount with it). Your name shows
only for an email-and-password account in `session` and online (Google sets
the others' name), the same way: `accountNameStore` + `AccountNameHost`. The
header shows the account's name above the email. The avatar (trigger and
drawer header) is the Google photo (`avatarUrl`, `referrerPolicy="no-referrer"`,
like the member list), else the initials; a photo that fails to load (offline:
Google's host isn't cached) falls back to the initials. About (`/about`) shows in `session` and `offline-cached`. Never render a floating menu inside the drawer:
anchored to its last row it opens below the viewport. Tests:
`src/__tests__/AuthButton.test.tsx`, header: `src/components/__tests__/AppNavbar.test.tsx`.

**Visit statistics** (`src/lib/analytics.ts`): Cloudflare Web Analytics,
injected from `main.tsx` in production builds only, only with
`VITE_CF_WEB_ANALYTICS_TOKEN` set and not while offline: Cloudflare's
`beacon.min.js` with `data-cf-beacon` `{ token, spa: true }` (route changes
through the History API). Cloudflare doesn't log query strings, so an
invitation token (`/invite/accept?token=…`) never leaves in a page view.
Cookieless, no user id; the privacy policy (`privacy.cookies`,
`privacy.sharing`) says so — update it if this changes. Keep the zone's
automatic Web Analytics setup off (the beacon would load twice).

**Service worker updates** use `registerType: 'prompt'`. `PwaUpdater`
(`src/lib/pwaUpdates.ts`, plain TS, unit-tested; one instance via
`getPwaUpdater()`) registers the worker with `workbox-window` and owns the
"new version waiting" state; `PwaReloadPrompt` renders it and reloads only when
the user taps Reload; the prompt is hidden on the perform routes until the user
leaves. An installed iOS app resuming from the background doesn't navigate, so
the browser never looks for a new worker: `checkOnResume()` calls
`registration.update()` on `visibilitychange` → visible and on `online`, at
most once a minute. The user menu's **Check for updates** (`AuthButton`) calls
`checkForUpdate()` and, when a version is ready, `applyUpdate()` (a user
gesture, so it reloads right away). Never add `skipWaiting`, `clientsClaim` or
an automatic reload. The
brand font (Space Grotesk 700) is self-hosted via `@fontsource/space-grotesk`
and precached with the other `woff2` files. `bootstrap-icons.css` requests its
font with a `?<32-hex>` cache-busting key, which `ignoreURLParametersMatching`
strips so the precache matches offline (without it every icon is blank).

### Push notifications

Band push notifications ([docs/specs/band-push-notifications.md](docs/specs/band-push-notifications.md),
setup: [docs/setup/push-notifications.md](docs/setup/push-notifications.md)).
Server side: triggers → `notification_events` → `send-push-notifications`
(see "Edge Functions"). Client side, available to everyone since Phase 4
(no feature flag; a stale `bandmate_flag_push` key in localStorage is
inert):

- **Worker:** `public/push-sw.js` (`push` → always a notification, even for
  an unreadable payload — browsers require it; `notificationclick` →
  same-origin URLs only, focus + `navigate()` an open window, else
  `openWindow`). The Workbox worker loads it with `workbox.importScripts`,
  **build only** (the dev worker is an ES module, where `importScripts`
  throws): try push with `npm run build && npm run preview`. Keep it a
  dependency-free classic script, with no fetch handling and no
  `skipWaiting` / `clientsClaim`. Tested from
  `src/lib/__tests__/pushServiceWorker.test.ts` against a fake `self`.
- **This device:** `src/lib/pushSupport.ts` (plain TS, injectable `PushEnv`):
  `getPushStatus` (`needs-install` for iOS in a browser tab: Web Push is
  installed-app only), `subscribeThisDevice(locale)` — call it straight from
  the tap, the permission prompt is its first await (iOS needs the gesture) —,
  `syncThisDevice` (only when the settings open, **never on app start**: it
  would subscribe whoever signed in next on a shared browser),
  `updateThisDeviceLocale` (language change in the user menu) and
  `unsubscribeThisDevice`. It uses the registration PwaUpdater made and never
  registers a worker.
- **Sign-out** (user-initiated only) clears the device first:
  `AuthButton`'s `clearDeviceBeforeSignOut` runs `wipeAll()` and
  `unsubscribeThisDevice()` as `performUserSignOut`'s wipe step. It is the
  same trigger as the offline wipe, not a new one.
- **UI:** `src/components/notifications/` — `NotificationSettingsBody`
  (presentational, static render tests), `NotificationSettingsModal`
  (this device on/off, one switch per band = `band_notification_mutes`),
  `NotificationSettingsHost` (in `App`; closes when the session or the
  connection goes) and `notificationSettingsStore`.
- The push texts are server-side (`_shared/pushMessages.ts`, by the
  subscription's `locale`: created, moved, cancelled), not in `en.json` /
  `es.json`.

### Performance data

`PerformanceView` (in `SetlistPerformanceView.tsx`, behind two thin route
wrappers: `SetlistPerformanceView` and `SongPerformanceView`) loads nothing
itself: all its reads and writes go through
`useSetlistPerformanceData(target)` (`src/hooks/`), which returns
the setlist, the referenced songs (`songsById`), every referenced song's sheet
music prefetched at load (`sheetMusicBySongId`), preferences, the write
actions (`selectSheetMusic`, `saveOrder`, `onSheetMusicUploaded`), `source`,
`unavailableSheetMusicIds` and `capabilities`. Behind it, a
`PerformanceDataSource` (`performanceDataSource.ts`) opens a session per
setlist. A session emits full-row replacements after load (refreshes,
successful writes) and keeps reference identity for the parts that did not
change; the view never reseeds its items in reorder mode, and a replacement
keeps the current item by identity (`indexAfterItemsChange`,
`src/utils/performItems.ts`). Don't add service calls to the view; add them to
the source. The hook takes a `PerformanceTarget` (`performanceTarget.ts`): a
setlist, or one song (`songPerformanceDataSource`, online only, a synthetic
one-item setlist with id `song:<songId>`; no reorder, notes or sync). The view
derives `isSong` once and hides the setlist chrome for it (sidebar and `L`,
"Up next", counter, progress bar, Prev/Next, reorder, notes, `SyncControls`,
the offline toolbar and snapshot badge); exit, Escape and load errors go to
`/songs`, and a missing song renders "Song not found"
([docs/specs/song-performance.md](docs/specs/song-performance.md) §2). See §8 of
[docs/specs/offline-performance-phase2-3.md](docs/specs/offline-performance-phase2-3.md).

- **Source selection** (§8.2) lives in `PerformanceDataController`
  (`performanceDataController.ts`, plain TS, unit-tested); the hook wraps it.
  A snapshot for this user → the snapshot source, **even online**; none and
  online → network; none and offline → `unavailableOffline` ("Not available
  offline" + Back, no toast, no bounce).
- **`snapshotPerformanceDataSource`** renders from `getSnapshot`. Online it
  runs `flushLocalPreferences` then `refreshSnapshotRows` in the background
  (again when the connection returns): rows only, never a PDF; new PDFs show as
  "Not downloaded". Writes go to the server first, then patch the snapshot
  (`patchSnapshotSetlist` / `patchSnapshotPreference`); offline, or when the
  server write fails, a PDF choice is `recordLocalPreference`d (no session or
  network needed, never toasts). PDFs: `getFile` → blob URL, only the current
  one (the hook releases the previous before resolving the next), never
  prefetched.
- **Missing files** (§9.3): only a blob that is absent or reads empty counts;
  online it is recorded in `missingFiles` and its `file:` key deleted so Retry
  refetches it, offline it is only unavailable for the session. A pdf.js
  error on a readable blob is a view error with "Try again" (fresh blob URL,
  viewer remounted) and never touches the store.
- **Capabilities** (`performanceCapabilities`, §8.3): offline → no reorder,
  upload, notes or sync; guests → no reorder/upload/notes, online too. `usePerformanceSync({ enabled: canSync })` makes no
  queries and opens no Realtime channel when disabled; `SyncControls` shows
  "Sync sessions need a connection". The **R** shortcut toggles reorder only
  when allowed. `canPlayNext` = `canEdit` on a setlist target (never a song).
- **Position** (A2): `readPerformPosition` / `writePerformPosition`
  (`src/lib/performPosition.ts`) persist `{ currentIndex, contentView,
  selectedSheetMusicId, freeOrder? }` per user and setlist in `localStorage`, 12 h expiry,
  restored on mount for every source; `wipeAll()` clears them.
  `?song=<songId>` (the per-song "Start performance here" button in the
  setlist detail, online and offline) wins over it: the view opens on that
  song, then drops the param with a `replace`; a song no longer in the
  setlist falls back to the saved position.
- **Play next** ([docs/specs/perform-play-next.md](docs/specs/perform-play-next.md),
  Phase 1): puts a song right after the current group. `playNextOp`
  (`src/utils/playNext.ts`, pure) decides: a later setlist song is **moved**,
  a library song is **inserted** with `live: { kind: "encore" | "added",
  added_at }` (encore when picked on the last item or after an encore), a
  song already played is a **jump** (nothing written); ops are anchored by
  item keys (`afterKeys`) and `applyPlayNextOp` is idempotent.
  `PlayNextController` (`src/hooks/playNextController.ts`, one per target,
  in `useSetlistPerformanceData`) overlays pending ops on the session's rows
  at once and writes them one at a time with
  `updateSetlistItemsIfUnchanged` (conflict → re-read, re-apply, retry
  once); a saved row goes to the session's `commitSetlist(saved)` (snapshot:
  also `patchSnapshotSetlist`). A failed write stays on the device ("Not
  saved — Retry" in the top bar, `retryPlayNext`). UI: `PlayNextSheet` /
  `PlayNextSheetBody` (`src/components/performance/`, z-index 1045, keys in
  the capture phase: ↑/↓, Enter/→/Page Down pick, Esc/←/Page Up close), the
  library from `usePlayNextLibrary` (inline error, no toast). Opened by the
  top-bar button or **N**; Next on the last item becomes **Encore**; the
  **free order** switch (setlist panel header, per device, saved in the
  position) opens it at every Next with the setlist's next item pinned
  first. A medley is one row of the sheet (`playNextGroups` sets
  `medley` on its candidate), picked as a block. Never for sync viewers, in
  reorder mode, offline or for guests.
  **Other bands** (Phase 2): `usePlayNextOtherBands` reads the user's other
  bands' songs once (`getSongsForBands`) and drops what this band already
  has (`createDuplicateFinder`, `src/utils/songMatch.ts`: `findDuplicateSong`
  prepared once for many lookups); the sheet lists them by band
  (`otherBandGroups`), collapsed until a search. A pick awaits
  `copyFromOtherBand` (`copySongForPlayNext`, `src/hooks/playNextCopy.ts`:
  the band's own match, else `createSongs(songCopyInput)`), then plays that
  song like a library pick; the sheet music copy runs in the background and
  `PlayNextController.reloadSheetMusic` shows it. A failed copy stays on the
  row with Retry and writes nothing.
  **After the show** (Phase 3): `LiveMarkBadge` (`src/components/setlist/`)
  on marked songs in the detail, offline detail and editor; print and the
  text export suffix the title (`setlists.liveMark.*Suffix`). The detail's
  ⋯ has "Remove songs added live" (editors, `ConfirmModal`,
  `withoutLiveAdditions`), the editor's row ⋮ "Keep as planned"
  (`keepAsPlanned`), and `duplicateSetlist` drops the marks.
- **Exit** (X, Escape): back one history entry when an in-app page opened
  performance mode (`location.key !== "default"` at mount), else the
  setlist's detail (`/setlists/:id`) or `/songs`. Load errors still bounce
  to `/setlists` / `/songs`.
- **Show clock** ([docs/specs/show-clock.md](docs/specs/show-clock.md)):
  `ShowClockControl` in the top bar (setlists only), state in `useShowClock`
  / `src/lib/showClock.ts`, per user and setlist in `localStorage`
  (`bandmate_show_clock_{uid}_{setlistId}`, 12 h expiry, cleared by
  `wipeAll()` with the positions). Time comes from timestamps, never a
  counter. Idle → running → stopped (Resume / Reset). The first song item's
  backing track starting (`handleAudioPlayingChange`) starts it **only from
  idle**; never resume a stopped clock automatically (soundcheck: Stop +
  Reset re-arms it). Not shared through sync.
- **Content view:** the toolbar order is Lyrics · Chords · Sheet (the `T`
  shortcut and mobile toggle cycle the same way). Without a saved position the
  view opens on the user's last pick (`readPreferredContentView`,
  device-wide `bandmate_perform_content_view`, default Lyrics; not cleared by
  `wipeAll()`: it names no setlist).

### Setlist builder (Phases 1–3)

**Phase 2 (plan, templates, copy):** `PlanBar` (`src/components/setlist-builder/`)
replaces the editor's totals line: songs · music · with breaks, and the
target input (`setlists.target_minutes`, minutes). `planProgress` /
`sectionSubtotals` (`src/utils/setlistPlan.ts`, pure) give music + breaks
against the target (over → amber, `63 / 60 (+3)`, whole minutes rounded
down) and each section's subtotal, the same rule as the `technical` text
export (`setlistTextDurations` calls `planProgress`). The editor sends
`target_minutes` only when it changed; the detail view shows it read-only.
`NewSetlistForm` has **Start from**: Blank, Template (`setlistTemplates.ts`:
`single-set`, `two-sets-break`, `two-sets-encore`; labels localised once, at
creation) or Copy of… (`duplicateSetlist`: items with new special-item ids,
notes, description, target; never the linked show or YouTube playlist, and
no Play next `live` marks).
Creating or Duplicate (setlist card menu) opens `/setlists/:id/edit`.

**Phase 3 (candidates):** a per-device shortlist per user and setlist,
`bandmate_setlist_candidates_{uid}_{setlistId}` (`src/lib/setlistCandidates.ts`,
30-day expiry, cleared by `wipeAll()`), read through `useSetlistCandidates`.
The picker gets a star per row and `All · Candidates (n)` tabs (`view` /
`onViewChange`, controlled by the editor); the empty setlist offers "Show
candidates". A candidate leaves the list when the setlist is saved or
loaded with it, never on the add itself.


The editor's library panel is `SongPicker` (`src/components/setlist-builder/`,
spec [docs/specs/setlist-builder.md](docs/specs/setlist-builder.md) §3).
`SetlistEditor` loads the band's setlists (drafts included) and shows next to
the songs and computes `computeSongSignals` (`src/utils/songSignals.ts`, pure):
"played" = a **completed** show linked to a setlist containing the song;
"in a setlist" counts non-draft setlists. If either read fails the picker gets
`signals: null` and renders without the signal line, the Played chip or the
history sorts; no toast. Filters and sort (`songFilters.ts`: `filterByPicker`,
`sortForPicker`, `pickerFacets`) are one JSON object per device,
`bandmate_setlist_picker` (`usePickerState`, parsed field by field). Layout
follows the page's own width (≥ 940 px, `EDITOR_WIDE_MIN_WIDTH`: two ≈ 430 px
columns still fit beside the rail on a 1024 px screen; `useInputCapabilities(pageElement, min)`
measures `PageWrapper` with a ResizeObserver, so a side navigation narrows
it; the flag is written as `data-layout="wide" | "narrow"` and the styles use
`[data-layout="narrow"] &`, never a viewport media query), affordances follow
input: `useInputCapabilities()`
(`(hover: hover) and (pointer: fine)`, then the last `pointerdown` type; never
the user agent). Wide + pointer: `+`, checkbox + Shift range, `/`, `↑`/`↓`,
`Enter`, drag a row into the setlist (`pickerDnd.ts`: prefixed draggable ids,
`pointerWithin` for those drags, `closestCenter` for reorders). Touch: tap a
row to select, "Add N". Narrow: the picker opens as `PickerSheet` (fixed,
z-index 1045, below reactstrap modals) and Save moves to a sticky footer.
Inserts go through `insertSongs` (`src/utils/setlistInsert.ts`). Cancel and
the back arrow leave at once when nothing changed, and ask first
(`ConfirmModal`, "Discard your changes?") when the items differ from the
loaded setlist (`deepEqual`).

**Reordering (PR 1.2)** — the editor, the detail view's reorder mode and
performance mode's reorder all use `useSortableSensors()` (Mouse after 8 px,
Touch as a 250 ms long-press with 5 px tolerance, Keyboard); don't go back to
a bare `PointerSensor`. Drag listeners stay on the handle, which sets
`touch-action: none` and no callout, so scrolling a row never drags. Every
sortable row also has `SetlistRowMenu` (⋮: Move up / down / to top / to
bottom via `moveItem`, `src/utils/setlistMove.ts`; Remove only in the
editor): portaled to `body`, fixed position, and its key events never reach
performance mode's window shortcuts. In performance mode the sortable rows
render `as="div"` (they hold a button). The editor's `Delete` removes the
focused row, never while typing in its notes. Picker rows take only the mouse
sensor's `onMouseDown`: the keyboard sensor's `onKeyDown` would turn Enter on
"+" into a drag.

**Medleys** ([docs/specs/setlist-medleys.md](docs/specs/setlist-medleys.md)):
a medley is consecutive song items sharing `medley.id` (optional `label` on
every member), not a new item type, so counting, navigation, sync, saved
position, `?song=`, backing tracks, reports and offline files see plain songs.
`normalizeMedleys` (`setlistsService.ts`, run by `normalizeSetlistItems` on
every read and by `createSetlist` / `updateSetlist`) keeps a medley's first
contiguous run, dissolves one-member medleys and copies the first member's
label; it never moves an item and returns the same array when nothing
changed. Rendering and edits go through `src/utils/setlistGroups.ts` (pure):
`groupSetlistItems` for display, `joinWithNext` / `leaveMedley` /
`appendMedley` / `renameMedley` / `ungroupMedley` / `removeMedley`, and
group moves (`moveGroup` for drags, `moveGroupTo` for the row menu,
`moveWithinMedley`). **Every reorder surface (editor, detail reorder,
performance reorder) sorts groups, not items**: the sortable ids are
`groupSortableId` (`medley:<id>` for a block), a picker drop resolves its
index with `indexOfSortableId`, and the row menu's bounds are the group index
and count. Never go back to `arrayMove` / `moveItem` on the flat list there:
a song would land inside a medley. Members have no drag handle (one drag
level); in the editor they move by ⋮ ("Move up / down in medley"). The
detail, offline detail, print and text export number a medley once (members
read 4.1, 4.2 in the detail); performance mode shows `Medley · label · 2/3`
in the top bar (every content view) and names the next member in "Up next".
Optimize order passes its rebuilt list through `regroupMedleys`.

**Attached notes** ([docs/specs/setlist-attached-notes.md](docs/specs/setlist-attached-notes.md)):
a note with `attached: { song_id, side }` travels with that song (a medley's
notes with its first / last member). It is valid only right before / after
its song, with only notes of the same song and side in between
(`attachedNoteAnchorIndex`); `normalizeAttachedNotes` drops the field
otherwise (never moves an item), after `normalizeMedleys`, through
`normalizeSetlistStructure` (every read, `createSetlist`, `updateSetlist`,
`updateSetlistItemsIfUnchanged`, Play next). A song or medley plus its
attached notes is a **block** (`groupSetlistBlocks`, `blockBounds` in
`setlistGroups.ts`): every reorder surface, the row menu's moves, picker
drops (`indexOfSortableId` → the block's start) and Play next
(`groupStart` / `groupEnd`) work on blocks, so the sortable ids are
`blockSortableId` (the core's). Removing a song removes its notes
(`removeSongsWithNotes`, also behind `withoutMissingSongs` and
`withoutLiveAdditions`; the editor's ⋮ says "Remove with N notes"); a medley
member's notes re-anchor to the remaining edge, and the medley helpers
(`leaveMedley`, `moveWithinMedley`) re-anchor them too. Editor: "Add note
before / after" on song rows and the medley header, "Attach to next /
previous song" on free notes, "Detach" on attached ones. Optimize order
rebuilds without them and calls `regroupAttachedNotes`. Rows:
`AttachedNoteRow` / `AttachedBlock` (`src/components/setlist/AttachedNotes.tsx`).

### Venue suggestions

([docs/specs/venue-suggestions.md](docs/specs/venue-suggestions.md)) The
venue field of New / Edit show and the location field of New / Edit
rehearsal are `PlaceField` (`src/components/`), the band's previous places
under a `SuggestionInput` (`src/components/ui/`, an ARIA combobox). No table:
`usePlaceSuggestions(kind, bandId, enabled)` reads the history once per open
form (a failure only empties the list: no toast, no `reportNetworkFailure()`)
and `placeSuggestions.ts` (pure) groups by `normalizePlace` (case, spaces,
accents), keeps the most recent spelling and non-empty address, ranks by most
recent use, matches name or address, 6 rows. Shows and rehearsals never share
a pool. A pick fills the address only through `addressAfterPick` (an empty
field or one a previous pick filled; a typed address is never overwritten).
`SuggestionInput` swallows Enter (would submit the form) and Escape (keydown
**and** keyup: reactstrap's `Modal` closes on keyup) only while its list is
open. The form cards around it have no `overflow: hidden` (it would clip the
list): header and footer carry the radius instead.

### Real-time Features

**Performance Sync** (`usePerformanceSync` hook): Enables synchronized setlist navigation during performances.
- One host controls the current song position
- Viewers automatically follow the host: by item key (`current_item_key`)
  when the host sends one, else by index; a newer `items_updated_at` than
  their rows makes them re-read the setlist first (`refreshSetlist`), which
  is how a Play next pick reaches them
- Uses Supabase Realtime subscriptions on `performance_sessions` table
- One active session per band at a time

**Local backing tracks** (`useLocalBackingTracks` hook): audio files stay on the
device; only a song → file mapping is kept in localStorage. Nothing is uploaded.
Playback is `BackingTrackEngine` (`src/lib/backingTrackEngine.ts`, plain TS,
unit-tested) behind `BackingTrackPlayer`: the element goes through a Web Audio
graph for the L/R volumes. Two rules keep it reliable on the iPad:
- **Restart = fresh element.** A stop, a seek while paused or the end of the
  track makes the next play use a new `<audio>` + source node (the old one
  replays buffered samples from the previous position). Don't go back to
  muting for a fixed time. The new element is created when the old one
  stops (stop, end of track, stall), not inside `play()`: on iOS 17 an
  element created and started in the same tap could stay silent.
- **Never pretend to play.** A watchdog checks 1.5 s after each play that the
  time moved and the `AudioContext` is `running`; otherwise it pauses, warns
  (toast + header) and the next tap rebuilds the context and element. iOS
  only unlocks audio inside a user gesture, so there is no automatic retry.
- **Keep the main thread free while a track plays.** pdf.js paints a sheet
  music page on the main thread, and a long paint can make the track skip
  (or briefly shift pitch) through the `MediaElementAudioSourceNode`.
  `SheetMusicViewer` keeps the pages next to the current one painted
  (`PRERENDER_RADIUS`, `pagesAround` in `src/utils/pdfPages.ts`, `<Page>`
  keyed by page number) so a turn only swaps canvases, and the context asks
  for `latencyHint: "playback"`. Don't go back to one `<Page>` that repaints
  on every turn.
- Each play (with the context's `sampleRate` / `baseLatency`), watchdog
  verdict, context change and stall is logged as `[backing-track] …`, and each
  page paint as `[sheet-music] render` (ms, visible, track playing)
  (`console.info`): read them in Safari's Web Inspector with the iPad
  connected to a Mac.

### Edge Functions (`supabase/functions/`)

Deno functions deployed with the Supabase CLI (`supabase functions deploy <name>`).
They run with the service role key, so they bypass RLS — validate inputs carefully.

- `calendar-feed` — public iCal feed of a band's shows and rehearsals (token-based, via
  `calendar_subscriptions`). Deploy with `--no-verify-jwt`: calendar apps send no auth
  header. It re-checks on every request that the subscriber is still in `band_members`
  and serves the last 365 days onward. The iCal builder lives in
  `supabase/functions/_shared/ics.ts`, dependency-free, shared with the app's
  single-event `.ics` downloads (`src/lib/calendarExport.ts`) and tested from
  `src/lib/__tests__/ics.test.ts`. Times are floating (the app stores no zone) plus
  `X-WR-TIMEZONE` from the subscription's `timezone`. A show with a
  `soundcheck_time` contributes two events (`showToIcsEvents`): the show and a
  `Soundcheck: <show>` event (`show-<id>-soundcheck@bandmate`) that ends at
  doors, else at show time, else after an hour; it follows `include_shows`, has
  no toggle of its own, and the `.ics` download of a show carries both.
- `send-push-notifications` — sends the Web Push notifications of one
  `notification_events` row (band push notifications, Phase 1; client side
  under "Push notifications"). Called only by the `dispatch_notification_event` trigger
  through `pg_net`, with URL + shared secret from Vault
  (`push_function_url`, `push_function_secret`); deploy with
  `--no-verify-jwt` (also in `supabase/config.toml`): it answers 401 without
  the matching `x-push-secret`, takes only `{ eventId }` and claims the event
  (`processed_at`) so a replay sends nothing. Triggers on `shows`,
  `rehearsals` (INSERT, not past / finished) and `setlists` (non-draft
  INSERT, draft → published) enqueue through `enqueue_notification_event()`,
  whose actor is `auth.uid()` (never the row's `user_id`; none → no event),
  and never make the write fail. Phase 2 (moved / cancelled,
  `20260928120000_push_notifications_changes.sql`): UPDATE triggers on
  `shows` / `rehearsals` (date, time, place, status → cancelled) go through
  `enqueue_change_event()`, which keeps **one pending row per entity** with
  `send_after` 2 min ahead and re-decides it from its `payload.before` on
  every edit (moved back → row deleted, cancel replaces moved, last editor is
  the actor). Rows with `send_after` are posted by the `pg_cron` job
  `dispatch-notification-events` (`dispatch_due_notification_events()`,
  every minute), which also re-posts any row dispatched > 10 min ago and
  never claimed (`dispatch_attempts` < 3, within a day); the function refuses
  a row still in its window (`{ deferred: true }`). Created events keep
  `send_after` null and go out at once. Tags are per entity (`show:<id>`), so
  a change replaces the creation in the tray. Phase 3
  (`20260929120000_push_notifications_invitations.sql`): an INSERT on
  `band_invitations` enqueues `invitation.created` for the **invitee** (the
  `auth.users` row with that email, `payload.inviteeId`; no account or
  already a member → no event), never the band; the sender re-checks it is
  still pending (`selectInvitee`) and the tap opens `/`. The token is never
  in the outbox. Texts (en/es, by the subscription's
  `locale`) are `_shared/pushMessages.ts`, recipients
  `_shared/pushRecipients.ts`, both dependency-free and tested from
  `src/lib/__tests__/`. Web Push via `jsr:@negrel/webpush@0.5.0`. Secrets:
  `VAPID_KEYS`, `VAPID_SUBJECT`, `PUSH_SECRET`. See
  [docs/setup/push-notifications.md](docs/setup/push-notifications.md) and
  [docs/specs/band-push-notifications.md](docs/specs/band-push-notifications.md).
  Needs `pg_cron` for the moved / cancelled events. `cancel_past_event()`
  (`20261201120000_cancel_past_event.sql`, `SECURITY INVOKER`) cancels an
  event dated today (UTC) or earlier with the transaction-local flag
  `bandmate.suppress_push` on: the two UPDATE trigger functions then drop
  the entity's pending change row and enqueue nothing ("it didn't happen"
  sends no push).
- `groq-chat` / `spotify-metadata` — proxies that keep the Groq key
  (`GROQ_API_KEY`) and the Spotify credentials (`SPOTIFY_CLIENT_ID`,
  `SPOTIFY_CLIENT_SECRET`) server-side. Default `verify_jwt`, and both also
  require a real user (`auth.getUser`: the anon key alone passes
  `verify_jwt`). `groq-chat` takes `{ messages, model?, temperature?,
  maxTokens?, topP? }` and answers `{ content }`; models are an allow-list and
  requests are capped (20 messages, 120 000 characters, 4096 tokens) in
  `_shared/groqProxy.ts`; 413 stays 413 (the AI callers retry in compact
  mode), a bad key becomes 502 `upstream-auth`, never 401.
  `spotify-metadata` takes `{ title, artist? }` and answers `{ metadata }`
  (null: no match), token cached per worker (`_shared/spotifyMetadata.ts`).
  Both shared modules are dependency-free and tested from
  `src/lib/__tests__/`.
- `send-invitation-email` — sends invitation emails via Resend. Needs `RESEND_API_KEY` and `APP_URL`. See [docs/setup/email-sending.md](docs/setup/email-sending.md).
- `send-sign-in-help` — "Email how to sign in" in the member list
  ([docs/specs/member-sign-in-help.md](docs/specs/member-sign-in-help.md)):
  emails a member which account / button they sign in with (from
  `auth.users.app_metadata` providers, never sent to the client) and the
  `/login` link, via Resend (same secrets as invitations). Called with the
  user's JWT (default `verify_jwt`); it re-checks that the caller is the
  band's **owner**, that the recipient is in the band and isn't the caller,
  and a per-recipient limit across bands (10 min, 3 per 24 h, logged in
  `member_sign_in_help_emails`). Texts (en/es, the sender's UI language),
  methods and quota are `_shared/signInHelp.ts`, dependency-free, tested from
  `src/lib/__tests__/signInHelp.test.ts`; every interpolated value is
  HTML-escaped.

### Landing Page & SEO

The marketing landing at `/` is prerendered at build time so crawlers and
link-preview bots get real markup instead of an empty `<div id="root">`. The
authenticated app stays a pure SPA.

- `src/components/LandingPage.tsx` — the landing. Must stay SSR-safe: no
  `window`, `localStorage`, `useBandContext` or Supabase.
- `src/entry-server.tsx` — renders it with `renderToString` at build time.
- `bandmateSeo()` in `vite.config.ts` — injects the result into `index.html`
  and emits `robots.txt` + `sitemap.xml`.
- `src/lib/siteConfig.ts` — canonical origin, OG image and the list of
  indexable routes. Change the host here *and* in `wrangler.jsonc` (plus the
  www Redirect Rule) together.

Full detail in [docs/guides/landing-seo.md](docs/guides/landing-seo.md).

### Internationalization (i18n)

Uses `react-i18next` with browser language detection:
- Locale files: `src/i18n/locales/{en,es}.json`
- Access translations via `useTranslation()` hook: `const { t } = useTranslation()`
- Language stored in localStorage

## Styling Conventions

Reference `src/theme.ts` for the design system. Key patterns:
- Dark mode is primary (`data-bs-theme="dark"` on document)
- Styled Components with transient props (`$mode`, `$active`) to avoid DOM warnings
- Brand color: `#8B5CF6` (purple)
- Use `theme.space[n]`, `theme.radius.base`, `theme.colors.dark.*` for consistency
- Icons: Bootstrap Icons (`bi-*` classes)
- Buttons: never reactstrap's `<Button color="…">` (Bootstrap's default look).
  In dialogs and forms use `PrimaryButton` (`$tone="danger"` for red actions),
  `SecondaryButton` and `DangerOutlineButton` from `src/components/ui/buttons.ts`,
  always with an explicit `type` (a native `<button>` inside `<Form>` submits)
- Form fields: a text field or select styled under 16px adds `${noIosZoom}`
  (`src/components/ui/fields.ts`) after its `font-size`, or iOS zooms the page
  when it gets focus (16px on touch screens, the compact size with a mouse).
  A grid item holding a select needs `min-width: 0`, or a long option
  (country, language) widens the column past a phone's screen
- Dropdowns: always `Select` from `src/components/ui/Select.ts` — `$size`
  (`md` forms and dialogs, `sm` toolbars and lists, with `noIosZoom`),
  `$surface` (`primary` / `secondary` / `tertiary` background), `$fullWidth`
  (a block under its label). It draws its own chevron inset like the text
  (the native arrow ignores `padding-right`). For layout use
  `styled(Select).attrs({ ... })` (width, flex, min-height); never a new
  `styled.select` or reactstrap's `<Input type="select">` (its `background`
  overrides erased Bootstrap's arrow)
- Print styles: Components hide navbar and use `@media print` for print views

### User Feedback & Dialogs

**Do NOT use the browser's native `alert()`, `confirm()`, or `prompt()`.** They
break the dark theme, can't be styled, and feel out of place in the app. The
codebase has none left — keep it that way. Reuse the existing building blocks
instead of writing new ones:

- **Confirmations** (destructive actions, irreversible changes): use
  `ConfirmModal` (`src/components/ConfirmModal.tsx`). It portals to `body`, so
  it works inside other modals; supports `tone="danger" | "primary"` and a
  `busy` state for async confirms.
- **Transient success / error / warning messages**: use the toast system —
  `const toast = useToast()` then `toast.success(msg)`, `toast.error(msg)`, etc.
  (`src/context/useToast.ts`). `toast` never changes identity: list it in
  effect deps. `t` does change with the language: a load that must not
  re-run on a language switch reads it through `useLatest(t)`
  (`src/hooks/useLatest.ts`), as do window keyboard listeners for their
  handler.
- **Persistent, contextual messages inside a form or modal** (e.g. a validation
  error that must stay visible): render them inline, like the `FeedbackBanner`
  in `InviteMemberModal.tsx`.
- Always localize user-facing copy through `t()` (add keys to both `en.json`
  and `es.json`).

## Database Schema Notes

All tables use Supabase RLS policies unless noted. Key tables:

| Table | Description |
|-------|-------------|
| `bands` | Band info, `owner_id` references creator, `avatar_url` |
| `band_members` | Join table with `role` enum (owner/admin/member/guest) - **RLS disabled**, enforced at app level; `nickname` (per band, 1–40 chars) set only through `set_band_member_nickname()` (owner: anyone's, member: their own). A person is shown as nickname → name (`full_name` / `name` metadata) → email: `memberDisplayName()` (`src/utils/memberNames.ts`) and `get_band_member_names()` |
| `band_invitations` | Token-based invites with expiration |
| `songs` | Songs with `band_id` FK, lyrics/chords stored as text, metadata, timing data, transposition, popularity; `updated_at` set by trigger (offline update check). `country` = ISO 3166-1 alpha-2 (`MX`), `language` = ISO 639-1 (`es`), both free text with no CHECK: legacy values stay and show verbatim; names come from `src/lib/isoCodes.ts` (`displayName`, `normalizeToCode`, `IsoCodeOptions` in the forms), never stored |
| `song_sheet_music` | PDF sheet music attached to songs (files in Storage); `position` is the band's default order |
| `user_sheet_music_preferences` | Which PDF each user opens first per song, PK `(user_id, song_id)`; RLS restricts rows to `auth.uid()` |
| `setlists` | Setlists with JSONB `songs` array of items: songs `{type:'song', song_id, position, notes?}` and special items `{type:'break'|'section'|'note', id, label, position, duration?}`; a song item may carry `medley: { id, label? }` (consecutive members of one medley, see "Medleys") and `live: { kind: 'encore'|'added', added_at }` (added on stage by Play next; dropped on read when malformed); a note may carry `attached: { song_id, side: 'before'|'after' }` (travels with that song, see "Attached notes"; dropped when malformed or not valid where it sits); `id` is a client-generated stable key assigned on read (`normalizeSetlistItem`) and used for React keys / drag-and-drop. Draft flag. `target_minutes` (nullable, > 0): shared target length (songs + breaks), set in the editor |
| `shows` | Shows/gigs with venue, date, soundcheck, setlist reference |
| `rehearsals` | Rehearsals with date/location |
| `requests`, `request_comments`, `request_votes` | Band proposals (new song, setlist proposal, etc.) |
| `calendar_subscriptions` | One per (band, user): feed `token`, `include_shows`, `include_rehearsals`, `timezone` (IANA, from the browser) |
| `performance_sessions` | Real-time sync sessions with `current_song_index`; `current_item_key` and `items_updated_at` (text, the setlist's `updated_at` as PostgREST returns it) since `20261206120000_performance_sessions_item_key.sql` |
| `push_subscriptions` | Web Push subscription per browser (`endpoint` unique, keys, `locale`); RLS own rows, no INSERT policy: created by `register_push_subscription()`, which hands the endpoint to the caller |
| `band_notification_mutes` | `(user_id, band_id)`: that user gets no pushes for that band; no row = on |
| `member_sign_in_help_emails` | Log of sign-in help emails (`band_id`, `recipient_id`, `sent_by`, `sent_at`), the rate limit of `send-sign-in-help`; RLS on with no policies (service role only) |
| `notification_events` | Push outbox written by triggers, read by `send-push-notifications`; RLS on with no policies (clients can't read or write). `send_after` (null = now; changes wait 2 min), `dispatched_at` / `dispatch_attempts` (cron retry), `entity_kind` (generated from `type`) |

> The full schema is versioned: `supabase/migrations/20260101000000_baseline.sql`
> is a dump of production (public schema, plus the `sheet-music` bucket, its
> Storage policies and the Realtime publication) taken before the CLI
> migrations, and marked applied in production. `supabase db reset` rebuilds a
> local database from `supabase/migrations/` alone. It reproduces production
> as it was, legacy policies included — read it before assuming which
> policies exist.

### Role Permissions

| Action | Owner | Admin | Member | Guest |
|--------|-------|-------|--------|-------|
| View band/songs/setlists | ✅ | ✅ | ✅ | ✅ |
| Create/edit songs | ✅ | ✅ | ✅ | ❌ |
| Create/edit setlists | ✅ | ✅ | ✅ | ❌ |
| Delete songs / setlists (any) | ✅ | ✅ | ✅ | ❌ |
| Create/edit/delete shows and rehearsals (any) | ✅ | ✅ | ✅ | ❌ |
| Band settings | ✅ | ✅ | ❌ | ❌ |
| Manage members | ✅ | ❌ | ❌ | ❌ |

"Any" means regardless of who created the row: `user_id` is attribution, not a
permission input, and the RLS UPDATE/DELETE policies on `songs`, `setlists`,
`shows` and `rehearsals` check the role only
(`supabase/migrations/20260927120000_align_content_rls_with_roles.sql`). Views
gate write actions with `canEditContent` / `canManageEvents` on
`selectedBand.user_role` (never a bare `!== "guest"`); the list components take
a required `canEdit`. Services throw `PermissionError`
(`src/services/permissionError.ts`) on a refused write, including a delete that
RLS filtered to zero rows, and views toast `common.noPermission` for it
(`isPermissionDenied`). See
[docs/specs/content-permissions.md](docs/specs/content-permissions.md).

Because `band_members` has no RLS, every permission check in the UI/services
matters — don't drop a role check assuming the database will catch it.

## Environment Variables

Required in `.env` (see `.env.example`):
```
VITE_SUPABASE_URL=<project_url>
VITE_SUPABASE_ANON_KEY=<anon_key>
```

Optional:
```
VITE_AI_FEATURES=true                               # show the AI setlist features (not a secret; the key is the groq-chat function's)
VITE_VAPID_PUBLIC_KEY=<public key>                  # Web Push application server key from `npm run vapid-keys` (public by design)
VITE_CF_WEB_ANALYTICS_TOKEN=<site token>            # Cloudflare Web Analytics, production build only (public by design)
```

> ⚠️ **Every `VITE_*` variable is inlined into the public client bundle.**
> **Do not add secrets as `VITE_*` variables** — they belong in Edge Function
> env (`supabase secrets set`). Spotify (`SPOTIFY_CLIENT_ID`,
> `SPOTIFY_CLIENT_SECRET`) and Groq (`GROQ_API_KEY`) live there, behind the
> `spotify-metadata` and `groq-chat` functions; until November 2026 they were
> `VITE_SPOTIFY_CLIENT_*` / `VITE_GROQ_API_KEY` and shipped in the bundle.

## Database Migrations

- **`supabase/migrations/`** — the source of truth, applied to production
  with `supabase db push --remote` (Supabase CLI 3 targets the local Docker
  stack without `--remote`; `functions deploy` and `secrets` still target
  the linked project). It starts with `20260101000000_baseline.sql` (see
  "Database Schema Notes"). **All new migrations go here**, named
  `<YYYYMMDDHHMMSS>_description.sql`, dated after the latest one.
- **`migrations/`** — legacy files that built the schema by hand in the
  Supabase SQL Editor. The baseline replaces them: history only, never apply
  them, don't add new files ([migrations/README.md](migrations/README.md)).

Migrations must be idempotent where practical (`IF NOT EXISTS`, `DO $$ ... EXCEPTION WHEN duplicate_object`),
following the style of the existing files: they run on top of the baseline in
`supabase db reset`. `supabase/config.toml` configures the local stack
(`supabase start`, Docker); check a migration there with `supabase db reset`
before pushing it.

## Testing & Definition of Done

Unit tests use Vitest (`npm test`, config in `vitest.config.ts`, node
environment with `fake-indexeddb` and an in-memory `localStorage` from
`src/test/setup.ts`). DOM tests opt in per file with
`// @vitest-environment jsdom` and use Testing Library (`render`,
`renderHook`, `user-event`); `src/test/renderApp.tsx` renders under the app's
providers with a hand-made `BandContext` value (`bandContext()`), and
`setContext()` re-renders with another value (e.g. `isOnline` flips) keeping
the router's location. Tests live in `__tests__/` next to the code and are
type-checked by `npm run build`. Mock Supabase rather than calling it
(`setup.ts` mocks `src/lib/supabaseClient` for every test; mock the service
functions a test needs; DOM tests mock at the service-module boundary and stub
`react-pdf` when they import the routes). Presentational parts also have
`.test.tsx` render tests with `renderToStaticMarkup` and a test i18next
instance (`src/test/i18n.ts`); keep them free of portals and service calls so
they can be rendered this way. `setup.ts` also installs a Web Locks
fake on `navigator.locks` (Node 22 has none), so the cross-tab lock tests run
the same on every Node version. Before considering a change done:

1. `npm run lint` passes with no new errors.
2. `npm run build` passes (this also type-checks and runs the SSR pass).
3. `npm test` passes; changes to the offline store, `offlineSetlistService` or
   the auth controller come with tests.
4. Any new user-facing string exists in **both** `en.json` and `es.json`.
5. The flow was exercised manually in the dev server (`http://localhost:5173`)
   with no new console errors — or, if that wasn't possible, say so explicitly.
6. If the change touches RLS or a migration, note which policies were checked.
7. Documentation is up to date (see below).

## Writing Specs

Specs in `docs/specs/` break the work into **phases**, and each phase into
**PRs**. They are not the same thing:

- A **phase** is an increment the owner can validate on its own. It states
  its goal, the acceptance criteria it closes and the manual checks that
  validate it. Phases are numbered 1, 2, …, and a later phase can be
  postponed or dropped without breaking an earlier one.
- A **PR** is a review and merge unit inside a phase, numbered
  `PR <phase>.<n>` (PR 1.1, PR 2.3). A PR may change nothing the user sees
  (e.g. a data layer); the PR that completes a phase must leave it
  validatable.
- Every spec has at least one phase, even when it is one PR ("One phase,
  one PR").
- The breakdown is the section **"Phases and PRs"**: one `### Phase N —
  <name>` per phase with **Goal**, **Closes** (ACs) and **Validate
  (manual)**, then its PRs with their scope. Sections that belong to one
  phase say so in the heading ("(Phase 2)"), not a PR number.
- The spec's header and its line in "External Documentation" state both
  counts ("Three phases, four PRs"); the status line tracks phases.

## Before Opening a Pull Request

Review `README.md` (and this file) against the change and update them in the
same PR when the change affects anything they describe:

- a user-visible feature added, removed or renamed → README **Features**
- a new/changed route, service, table, Edge Function or hook → the relevant
  section of this file
- a new or changed env variable → README setup, `.env.example` and this file
- a new npm script or build step → both files
- a new doc in `docs/` → README **Documentation** list

If nothing needed updating, say so in the PR description ("Docs: no changes
needed") so reviewers know it was checked, not skipped.

## Key Dependencies

| Package | Purpose |
|---------|---------|
| `@supabase/supabase-js` | Database, auth, real-time, storage |
| `@dnd-kit/*` | Drag-and-drop for setlist editor |
| `react-i18next` | Internationalization |
| `react-pdf` | Sheet music PDF viewer |
| `idb-keyval` | IndexedDB key-value store behind `src/lib/offlineStore.ts` (offline copies) |
| `vitest`, `fake-indexeddb` | Unit tests (dev only) |
| `jsdom`, `@testing-library/react` (+ `dom`, `user-event`) | DOM tests, per-file jsdom environment (dev only) |
| `workbox-window` | Service worker registration and update prompt (`PwaReloadPrompt`) |
| `@fontsource/space-grotesk` | Self-hosted brand font, precached for offline |
| `pdfjs-dist` | Pinned to the **exact** version `react-pdf` depends on; its worker is bundled from the app origin (`src/lib/pdfWorker.ts`) and precached so the viewer starts offline. Bump both together |
| `papaparse` | CSV import for songs |
| `styled-components` | CSS-in-JS styling |
| `reactstrap` | Bootstrap React components (its react-popper is patched, see "Build & Development Commands") |
| `patch-package` | Applies `patches/` on `postinstall` (dev only) |

## Common Development Tasks

### Adding a new translation
1. Add key to both `src/i18n/locales/en.json` and `src/i18n/locales/es.json`
2. Use via `t('key.path')` in components

### Adding a new service
1. Create `src/services/newService.ts`
2. Import supabase client from `../lib/supabaseClient`
3. Add TypeScript interfaces for data types
4. Export async functions for CRUD operations

### Adding a new route
1. Add route in `src/AppMain.tsx` within the `<Routes>` block (wrap it in
   `OfflineAware` with `NeedsConnection` unless it works offline)
2. Create component in `src/components/`
3. Add a navigation link if needed: one entry in `NAV_LINKS` (`src/components/navLinks.ts`)
4. If the route should be indexable, add it to `src/lib/siteConfig.ts`
5. Add it to the route table above

### Adding a migration
1. Create `supabase/migrations/<timestamp>_description.sql`
2. Check it locally with `supabase db reset`, then apply with `supabase db push --remote`
3. Update the schema table above if you add a table

## External Documentation

Index: [docs/README.md](docs/README.md).

- [docs/design/style-guide.md](docs/design/style-guide.md) - Comprehensive design system
- [docs/guides/landing-seo.md](docs/guides/landing-seo.md) - Landing prerender, meta tags, robots/sitemap
- [docs/guides/song-metadata.md](docs/guides/song-metadata.md) - Song metadata lookup + Spotify setup
- [docs/guides/band-members.md](docs/guides/band-members.md) - Roles, why `band_members` has no RLS, invitation flow
- [docs/setup/email-sending.md](docs/setup/email-sending.md) - Invitation emails (Edge Function + Resend)
- [docs/setup/google-oauth.md](docs/setup/google-oauth.md) - Google OAuth configuration
- [docs/intents/offline-performance.md](docs/intents/offline-performance.md) - Intent (shipped, Phases 1–3; Phase 3 device validation pending): offline performance mode
- [docs/specs/offline-performance-phase2-3.md](docs/specs/offline-performance-phase2-3.md) - Spec (shipped, Phase 2 (PRs 2.0–2.6) and Phase 3 (PRs 3.0–3.5); Phase 3 device checklist pending): offline performance Phases 2–3 (PR breakdown in §12)
- [docs/specs/content-permissions.md](docs/specs/content-permissions.md) - Spec (implemented): content permissions — RLS, services and UI aligned with the role matrix
- [docs/specs/song-country-language.md](docs/specs/song-country-language.md) - Spec (implemented and validated): song country/language as ISO codes, localised dropdowns (1 phase, 1 PR)
- [docs/specs/themed-setlists.md](docs/specs/themed-setlists.md) - Spec (draft): themed AI setlist generation (1 phase, 1 PR)
- [docs/specs/song-performance.md](docs/specs/song-performance.md) - Spec (implemented, AC11 and AC13 validated; AC9, AC10, AC12, AC14 pending): perform a single song from the library (1 phase, 2 PRs)
- [docs/specs/setlist-text-export.md](docs/specs/setlist-text-export.md) - Spec (implemented): setlist text export — pure formatter, three layouts, preview, copy/share (2 PRs)
- [docs/specs/setlist-actions-layout.md](docs/specs/setlist-actions-layout.md) - Spec (implemented): setlist actions layout — detail header tiers (Perform · Edit · ⋯), sticky reorder toolbar, offline row, list cards without hover-reveal (2 PRs)
- [docs/specs/setlist-builder.md](docs/specs/setlist-builder.md) - Spec (implemented and validated, Phases 1–3): setlist builder — song picker with play history, filters and multi-select, touch reordering, target duration, templates, copy, candidates (3 phases, 4 PRs, no AI; §11 documents the unscheduled AI follow-up)
- [docs/specs/setlist-medleys.md](docs/specs/setlist-medleys.md) - Spec (implemented, manual validation pending): medleys — consecutive songs grouped into one named entry, rendering-only (1 phase, 1 PR; fragments are v2)
- [docs/specs/setlist-attached-notes.md](docs/specs/setlist-attached-notes.md) - Spec (implemented, manual validation pending): notes attached to songs — a note before / after a song (e.g. Drop D, back to standard) forms one block with it that moves on every reorder surface and in Play next and is removed with the song; anchor stored on the note, no migration (1 phase, 1 PR)
- [docs/specs/app-header.md](docs/specs/app-header.md) - Spec (implemented and validated): lighter app header — About out of the nav (footer + user menu), one link list for desktop and offcanvas, desktop layout from `lg`, compact user button (1 phase, 1 PR)
- [docs/specs/app-navigation.md](docs/specs/app-navigation.md) - Spec (implemented, Phases 1–2; device validation pending): side and bottom navigation — bottom tab bar on phones (Home · Songs · Setlists · Shows · More), a labelled rail from 768 px (iPad portrait), a collapsible sidebar from 1280 px, top header only when logged out (2 phases, 3 PRs)
- [docs/specs/my-upcoming-events.md](docs/specs/my-upcoming-events.md) - Spec (implemented, validated except AC6 as guest, AC8 and AC9): my upcoming events — shows and rehearsals of every band on the dashboard, one tap selects the band and opens the event or its setlist (1 phase, 4 PRs)
- [docs/specs/event-completion.md](docs/specs/event-completion.md) - Spec (Phases 1–2 implemented, manual validation pending): closing shows and rehearsals — Mark completed / Cancel on cards and details from the event's day on (rehearsals hid them once past), "To confirm" badge for open past events, Reopen, `cancel_past_event` RPC so "it didn't happen" sends no push, "To confirm" card on the dashboard; no auto-complete (2 phases, 2 PRs)
- [docs/specs/show-clock.md](docs/specs/show-clock.md) - Spec (implemented, validated except AC4–AC6 and AC10, which need a real backing track): show clock in performance mode — started by the first song's backing track or by hand, Stop / Resume / Reset for soundchecks (1 phase, 1 PR)
- [docs/specs/member-sign-in-help.md](docs/specs/member-sign-in-help.md) - Spec (implemented and validated): email a member how to sign in — owner-only button in the member list, Edge Function naming the account / button they use, per-recipient rate limit (1 phase, 1 PR)
- [docs/specs/member-names.md](docs/specs/member-names.md) - Spec (implemented, manual validation pending): member names and per-band nicknames — nickname → name → email everywhere in a band, owner sets anyone's nickname and each member their own, "Your name" for email accounts, member list requires membership (1 phase, 1 PR)
- [docs/specs/sheet-music-management.md](docs/specs/sheet-music-management.md) - Spec (implemented, Phases 1–2, manual validation pending): sheet music management — PDF badges and sheet-music filters in the library (incl. "missing my instrument"), edit and replace a PDF in place (new storage path so offline copies go outdated), upload-first fix, guest upload policy fix, multi-file upload and band-wide import matched by title (2 phases, 4 PRs)
- [docs/specs/copy-songs-between-bands.md](docs/specs/copy-songs-between-bands.md) - Spec (implemented, Phases 1–4, manual validation pending): copy songs between your own bands — suggestions in Add new song from your other bands (lyrics, chords, key, tempo; no timings, sheet music or backing-track flag), duplicate warning, bulk copy from another band, fill a song the band already has from the edit modal (Fill empty fields / Replace all); copy the sheet music as this band's own files (edit modal, new-song form, bulk copy); only bands you belong to, no migration (4 phases, 6 PRs)
- [docs/specs/venue-suggestions.md](docs/specs/venue-suggestions.md) - Spec (implemented, manual validation pending): venue and rehearsal-place suggestions — the band's previous show venues (with address) and rehearsal locations suggested while typing, derived from history with no new table or migration (1 phase, 1 PR)
- [docs/specs/perform-play-next.md](docs/specs/perform-play-next.md) - Spec (Phases 1–3 implemented and validated; Phase 4, offline, not started): Play next in performance mode — encores at the end and free order (performance mode asks for the next song), picked from the setlist, the band library or another of your bands (copied in); saved in the setlist with an encore / added-live marker, conditional writes, sync by item key (one migration); offline as a postponable phase (4 phases, 5 PRs)
- [docs/setup/push-notifications.md](docs/setup/push-notifications.md) - Push notifications: VAPID keys, secrets, Vault, deploy, end-to-end check
- [docs/specs/band-push-notifications.md](docs/specs/band-push-notifications.md) - Spec (implemented and validated, Phases 1–4): band push notifications — Web Push (VAPID) from DB triggers via an outbox + Edge Function when another member adds a show, rehearsal or setlist, or moves / cancels a show or rehearsal (coalesced 2 min, `pg_cron`), and to the invitee when invited to a band; no feature flag since Phase 4 (4 phases, 5 PRs)
- [migrations/README.md](migrations/README.md) - Database migration guide

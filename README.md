# 🎸 Bandmate

[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646CFF?logo=vite)](https://vitejs.dev/)
[![Supabase](https://img.shields.io/badge/Supabase-Backend-3ECF8E?logo=supabase)](https://supabase.com/)

**Bandmate** helps bands keep their songs, setlists, shows and rehearsals in one
place — and run the show from it. It's an installable PWA, dark-first for
stage lighting, available in English and Spanish.
The installed app checks for a new version whenever it comes back to the
foreground, and the user menu has **Check for updates** (the only way to reload
an installed iOS/iPadOS app without closing it).

Live at **[bandmate.party](https://bandmate.party)**.

## ✨ Features

**Bands & members**
- Google and email/password sign-in (Supabase Auth)
- Multiple bands per user, with avatars and ownership transfer
- Email invitations with roles: owner, admin, member, guest
- Email a member how to sign in (which account and button they use, plus the link) from the member list
- Members appear by name (from Google) with their photo, or by a per-band nickname the owner assigns or each member sets; email accounts can set their name from the account menu
- On phones, a bottom tab bar (Home, Songs, Setlists, Shows, More) puts every section one tap away; More holds Rehearsals, Requests, the band and the account
- On tablets and computers, navigation lives on the left: a rail of labelled icons (iPads in portrait) and, from 1280 px, a sidebar you can collapse to the rail; on a tall screen the sidebar also shows your account settings (offline setlists, notifications, language, theme) without opening a menu

**Songs**
- Song library with key, tempo, lyrics, chords and popularity
- Metadata enrichment from Spotify / MusicBrainz, lyrics lookup
- Adding a song you already have in another of your bands offers to copy it (lyrics, chords, key, tempo…), and the form warns when the band already has a song with that title; Copy from another band copies many songs at once, marking the ones the band already has; editing a song offers to fill its empty fields (or replace them) from another of your bands, keeping it in its setlists, and to copy that band's sheet music PDFs; adding a song or copying many can bring their PDFs too
- Transposition, sheet music PDFs (several at once with the name and instrument suggested from the file name, drag-and-drop order, rename, change instrument or replace the file keeping its timings, per-musician default in performance mode); the song library shows each song's PDF count and filters by sheet music, including songs missing your instrument; Import sheet music adds a whole folder of PDFs, matching each file to its song by title for you to review, and lyric/page timing sync
- Country and language picked from localised lists (stored as ISO codes)
- CSV import and a printable songbook

**Setlists**
- Drag-and-drop editor, drafts, printable setlists
- Song picker with play history, filters and multi-select; touch-friendly reordering (long-press drag and a Move up / down / to top / to bottom menu)
- Target duration with progress (music + breaks, per-section subtotals), structure templates ("Two sets + break") and duplicating a setlist
- Candidates: star songs in the editor's library to keep a per-device shortlist for a setlist
- Medleys: group consecutive songs into one named (or unnamed) entry — "Join with next song" in a row's menu or "Add as medley" from the library; the medley is numbered once in the setlist, its print and text export, moves as one block, and performance mode shows "Medley · 2/3" while counting, navigation and sync still go song by song
- Notes attached to a song: "Add note before / after" in a song's menu (or "Attach to next / previous song" on an existing note) ties a note such as "Drop D" / "Back to standard" to that song, so it moves with it in the editor, the reorder modes and Play next, and is removed with it
- Export as text (stage, technical, chat) with copy and share
- Perform a setlist offline: "Make available offline" (from the setlist, its show or performance mode) saves its songs and sheet music PDFs on the device, with progress, partial-download retry and resume after interruptions; performance mode then works end to end with no connection
- Offline copies stay current: with a connection the app checks saved setlists in the background (no PDFs downloaded), applies order, lyrics and PDF-detail changes on its own, marks a copy "Outdated" when new sheet music is waiting ("Update offline copy" downloads only the new PDFs) and "Deleted on server" when the setlist is gone (it still performs until removed)
- Offline setlists (user menu): every copy saved on the device across bands, with storage used, whether the browser protects it, and Verify / Update / Remove per setlist; works without a connection
- Offline home: with no connection the app opens on the setlists saved on the device, with a read-only setlist view and Perform; other pages say they need a connection
- AI-assisted setlist generation and optimization (Groq, optional)

**Shows & rehearsals**
- Show scheduling with venue, soundcheck and linked setlist; list and calendar views
- Rehearsal scheduling linked to shows and setlists
- Close an event in one tap from its day on: Mark completed or Cancel on its card or page, "To confirm" on past events nobody closed, Reopen to undo; cancelling an event that already passed ("it didn't happen") sends the band no notification; the dashboard lists the band's past events nobody closed (last 30 days) with "Yes, it happened" / "It didn't happen"
- Venue and rehearsal-place suggestions: the places the band already used appear while you type, and picking a venue fills its address
- Personal agenda across your bands on the dashboard
- Push notifications: get notified when someone in your band adds a show, a rehearsal or a setlist, or moves or cancels a show or rehearsal (several edits in a row send one notice), and when you are invited to a band; on per device, mute per band, one tap opens it in the right band (iPhone/iPad: installed app only)
- Calendar sync: a personal iCal feed of the band's shows, soundchecks and rehearsals (one tap for Apple, Google and Outlook calendars), plus per-event `.ics` downloads

**Performance mode**
- Full-screen lyrics view with keyboard navigation and reorder on the fly
- Start from any song of a setlist ("Start performance here" in the setlist view); exiting returns to the page you came from
- Perform a single song straight from the song library (chords, lyrics, sheet music, backing track)
- Real-time sync: one host drives the song position, every bandmate follows
- Play next: pick the next song on stage — from the rest of the setlist, the band's library or another of your bands (copied into this band, its sheet music following in the background) — in a few taps or with a page turner; Next on the last song becomes Encore, and a free-order switch asks for the next song at the end of each one. Songs added on stage are saved in the setlist, marked encore or added live (shown in the setlist, its print and text export; "Remove songs added live" undoes them before reusing a setlist), and sync viewers follow
- Show clock: how long the show has been running, started by the first song's backing track or by hand; stop and reset it after a soundcheck
- Local backing tracks (audio stays on the device)

**Collaboration**
- Requests: propose new songs, setlist changes, backing tracks; comment and vote
- Band reports: overview stats, song usage, key distribution

## 🚀 Tech Stack

- **Frontend:** React 19, TypeScript, Vite 6, React Router 7, PWA (vite-plugin-pwa)
- **Styling:** Bootstrap 5, Reactstrap, Styled Components
- **Backend:** Supabase — PostgreSQL + RLS, Auth, Realtime, Storage, Edge Functions
- **Other:** dnd-kit, i18next, react-pdf, PapaParse
- **Hosting:** Cloudflare Workers static assets, built by Workers Builds (+ Cloudflare Web Analytics for visit sources) — [docs/setup/cloudflare-deploy.md](docs/setup/cloudflare-deploy.md)

## 📦 Getting Started

### Prerequisites
- Node.js 22 (`.nvmrc`) and npm
- A Supabase project, plus the [Supabase CLI](https://supabase.com/docs/guides/cli) for migrations and Edge Functions

### Setup

1. **Clone and install**
   ```bash
   git clone https://github.com/RenanDiaz/bandmate.git
   cd bandmate
   nvm use        # Node 22 (.nvmrc)
   npm install
   ```

2. **Configure environment variables**

   Copy `.env.example` to `.env` and fill in:

   | Variable | Required | Purpose |
   |----------|----------|---------|
   | `VITE_SUPABASE_URL` | ✅ | Supabase project URL |
   | `VITE_SUPABASE_ANON_KEY` | ✅ | Supabase anon key |
   | `VITE_AI_FEATURES` | — | `true` shows the AI setlist features; set it once the `groq-chat` function has its key (step 5). Not a secret |
   | `VITE_VAPID_PUBLIC_KEY` | — | Public VAPID key for push notifications, from `npm run vapid-keys` ([docs/setup/push-notifications.md](docs/setup/push-notifications.md)); public by design |
   | `VITE_CF_WEB_ANALYTICS_TOKEN` | — | Cloudflare Web Analytics site token; production build only ([docs/setup/cloudflare-deploy.md](docs/setup/cloudflare-deploy.md)); public by design |

   > ⚠️ `VITE_*` variables are embedded in the client bundle and are public.
   > Don't put production secrets in them: the Spotify and Groq keys are
   > Edge Function secrets (step 5).

3. **Set up the database**

   The whole schema is versioned in `supabase/migrations/`, starting with the
   baseline `20260101000000_baseline.sql` (a dump of production). A new
   Supabase project is created from the repo with:
   ```bash
   supabase link --project-ref <your-project-ref>
   supabase db push --remote
   ```
   (Supabase CLI 3 needs `--remote`; without it `db push` targets the local
   Docker stack.)
   For a local database (Docker): `supabase start`, then `supabase db reset`
   to rebuild it from the migrations. The files in
   [`migrations/`](migrations/README.md) are the legacy history the baseline
   replaces; don't apply them.

4. **Configure authentication** — enable the Google provider (and email sign-in) in
   Supabase → Authentication → Providers ([Google guide](docs/setup/google-oauth.md)).

5. **(Optional) Deploy Edge Functions** — `send-invitation-email` and
   `send-sign-in-help` (need a Resend key, see [docs/setup/email-sending.md](docs/setup/email-sending.md))
   and `calendar-feed` (public feed read by calendar apps, so no JWT check):
   ```bash
   supabase functions deploy send-invitation-email
   supabase functions deploy send-sign-in-help
   supabase functions deploy calendar-feed --no-verify-jwt
   supabase functions deploy send-push-notifications --no-verify-jwt  # after docs/setup/push-notifications.md
   ```
   Spotify metadata and the AI setlist features call two more functions that
   keep their keys server-side and need a signed-in user:
   ```bash
   supabase secrets set SPOTIFY_CLIENT_ID=... SPOTIFY_CLIENT_SECRET=...  # docs/guides/song-metadata.md
   supabase secrets set GROQ_API_KEY=...                                  # free key at https://console.groq.com
   supabase functions deploy spotify-metadata
   supabase functions deploy groq-chat
   ```
   Then set `VITE_AI_FEATURES=true` (step 2) to show the AI features.

6. **Run it**
   ```bash
   npm run dev   # http://localhost:5173
   ```

## 🛠️ Scripts

```bash
npm run dev      # Dev server with HMR
npm run build    # Type-check, prerender the landing (SSR), build the client, check the precache
npm run preview  # Preview the production build
npm run lint     # ESLint
npm test         # Unit tests (Vitest)
npm run og       # Regenerate public/og-image.png
npm run icons    # Regenerate PWA icons
npm run vapid-keys # Print a VAPID key pair for push notifications
```

`npm install` also runs `postinstall` (`patch-package`), which applies the
patches in `patches/` (today, one line in react-popper so reactstrap menus
open in place under React 19's StrictMode in `npm run dev`).

Always build with `npm run build` — a bare `vite build` skips the landing
prerender and the precache check (which fails the build if a shell file would
be missing offline). See [docs/guides/landing-seo.md](docs/guides/landing-seo.md).

Unit tests run with Vitest (`npm test`); they cover the offline store, the
offline download engine, the offline auth logic and the download UI controller.
The offline download dialogs have render tests (`renderToStaticMarkup`, no DOM).
The offline screens, the online ↔ offline route switch and the weak-signal
fallback have DOM tests (jsdom + Testing Library, opted in per file with
`// @vitest-environment jsdom`). There are no end-to-end tests yet.

## 🗂️ Project Layout

```
src/
├── components/   # Views, modals, forms
├── context/      # BandContext (global state), ToastContext
├── hooks/        # usePerformanceSync, useLocalBackingTracks, useOnlineStatus
├── i18n/         # en / es locales
├── lib/          # Supabase client, storage, site config, helpers
├── services/     # Data access (Supabase + external APIs)
└── App.tsx       # Routes
supabase/
├── functions/    # Edge Functions
└── migrations/   # CLI-managed migrations
migrations/       # Legacy SQL (manual)
docs/             # Guides (index: docs/README.md)
```

Architecture, conventions, routes and the data model are documented in
**[CLAUDE.md](./CLAUDE.md)** — the development guide for both humans and AI agents.

## 📚 Documentation

- [CLAUDE.md](./CLAUDE.md) — architecture, conventions, definition of done
- [docs/README.md](docs/README.md) — index of everything in `docs/`
- [docs/design/style-guide.md](docs/design/style-guide.md) — design system
- [docs/guides/landing-seo.md](docs/guides/landing-seo.md) — landing prerender, SEO, robots/sitemap
- [docs/guides/band-members.md](docs/guides/band-members.md) — roles, member security model, invitations
- [docs/setup/cloudflare-deploy.md](docs/setup/cloudflare-deploy.md) — hosting on Cloudflare at bandmate.party, and the move from Vercel / bandmate.space
- [docs/setup/email-sending.md](docs/setup/email-sending.md) — invitation and sign-in help emails
- [docs/setup/push-notifications.md](docs/setup/push-notifications.md) — push notifications (VAPID keys, Vault, Edge Function, pg_cron)
- [docs/guides/song-metadata.md](docs/guides/song-metadata.md) — metadata lookup (Spotify, MusicBrainz, AcousticBrainz) and Spotify setup
- [docs/setup/google-oauth.md](docs/setup/google-oauth.md) — Google OAuth
- [docs/OFFLINE.md](docs/OFFLINE.md) — offline performance in one page: what works offline, rules, where the code is
- [docs/intents/offline-performance.md](docs/intents/offline-performance.md) — intent: offline performance mode (shipped: Phases 1–3; Phase 3 device validation pending)
- [docs/specs/offline-performance-phase2-3.md](docs/specs/offline-performance-phase2-3.md) — spec (shipped, Phases 2–3; Phase 3 device checklist pending): offline performance, Phases 2–3
- [docs/specs/content-permissions.md](docs/specs/content-permissions.md) — spec: content permissions (RLS, services and UI aligned with the role matrix)
- [docs/specs/song-country-language.md](docs/specs/song-country-language.md) — spec (implemented and validated): song country/language as ISO codes with localised dropdowns
- [docs/specs/themed-setlists.md](docs/specs/themed-setlists.md) — spec: themed AI setlist generation
- [docs/specs/song-performance.md](docs/specs/song-performance.md) — spec: perform a single song from the library
- [docs/specs/setlist-text-export.md](docs/specs/setlist-text-export.md) — spec: setlist text export (layouts, preview, copy/share)
- [docs/specs/setlist-actions-layout.md](docs/specs/setlist-actions-layout.md) — spec: setlist actions layout (detail header, reorder toolbar, list cards)
- [docs/specs/setlist-builder.md](docs/specs/setlist-builder.md) — spec (implemented and validated): setlist builder (song picker with play history and filters, touch reordering, target duration, templates, candidates)
- [docs/specs/setlist-medleys.md](docs/specs/setlist-medleys.md) — spec (implemented, manual validation pending): medleys (consecutive songs grouped into one entry)
- [docs/specs/setlist-attached-notes.md](docs/specs/setlist-attached-notes.md) — spec (implemented, manual validation pending): notes attached to a song in a setlist
- [docs/specs/show-clock.md](docs/specs/show-clock.md) — spec (implemented): show clock in performance mode
- [docs/specs/member-sign-in-help.md](docs/specs/member-sign-in-help.md) — spec (implemented): email a member how to sign in
- [docs/specs/member-names.md](docs/specs/member-names.md) — spec (implemented, validation pending): member names and per-band nicknames
- [docs/specs/sheet-music-management.md](docs/specs/sheet-music-management.md) — spec (implemented, validation pending): sheet music management (library badges and filters, edit and replace a PDF, multi-upload, band import matched by title)
- [docs/specs/copy-songs-between-bands.md](docs/specs/copy-songs-between-bands.md) — spec (implemented, validation pending): copy songs between your own bands (suggestions while adding a song, duplicate warning, bulk copy, fill an existing song)
- [docs/specs/venue-suggestions.md](docs/specs/venue-suggestions.md) — spec (implemented, manual validation pending): venue and rehearsal-place suggestions
- [docs/specs/perform-play-next.md](docs/specs/perform-play-next.md) — spec (Phases 1–3 implemented and validated; Phase 4, offline, not started): Play next in performance mode — encores and free order, from the setlist, the band library or another of your bands
- [docs/specs/app-header.md](docs/specs/app-header.md) — spec (implemented): lighter app header (About out of the nav, one link list, desktop from `lg`)
- [docs/specs/app-navigation.md](docs/specs/app-navigation.md) — spec (implemented): side and bottom navigation (bottom tab bar on phones, rail on tablets, sidebar on desktop)
- [docs/specs/my-upcoming-events.md](docs/specs/my-upcoming-events.md) — spec (implemented): my upcoming events across bands on the dashboard
- [docs/specs/event-completion.md](docs/specs/event-completion.md) — spec (implemented, validation pending): closing shows and rehearsals (one-tap complete / cancel after the event, "To confirm" card on the dashboard)
- [docs/specs/band-push-notifications.md](docs/specs/band-push-notifications.md) — spec (implemented and validated): band push notifications for new shows, rehearsals and setlists, moved / cancelled shows and rehearsals, and band invitations
- [migrations/README.md](migrations/README.md) — migrations

## 🗺️ Roadmap

- Move Spotify and Groq calls behind Edge Functions (keep secrets off the client)
- Automated tests

## 🤝 Contributing

1. Create a feature branch
2. Use [conventional commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `refactor:`, `chore:` …)
3. Make sure `npm run lint` and `npm run build` pass
4. Update this README and `CLAUDE.md` if your change affects what they describe
5. Open a Pull Request

## 📄 License

MIT — see [LICENSE](LICENSE).

---

**Made with ❤️ for musicians by musicians**

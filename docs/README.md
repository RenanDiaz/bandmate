# Documentation

The main development guide — architecture, conventions, routes, data model and
definition of done — is [CLAUDE.md](../CLAUDE.md). This folder holds the longer
guides it links to.

```
docs/
├── setup/      # one-time configuration of external services
├── guides/     # how a part of the app works
├── design/     # design system
├── intents/    # why a feature exists and what "done" means
├── specs/      # technical specs, with the phase and PR breakdown
└── research/   # evaluations; not a description of the app
```

## Setup
- [setup/cloudflare-deploy.md](setup/cloudflare-deploy.md) — hosting on Cloudflare (Workers static assets) at bandmate.party; the move from Vercel / bandmate.space
- [setup/google-oauth.md](setup/google-oauth.md) — Google OAuth provider in Supabase
- [setup/email-sending.md](setup/email-sending.md) — invitation emails (Edge Function + Resend)
- [setup/push-notifications.md](setup/push-notifications.md) — push notifications: VAPID keys, secrets, Vault, deploy, end-to-end check

## Guides
- [guides/band-members.md](guides/band-members.md) — roles, why `band_members` has no RLS, invitation flow, test checklist
- [guides/song-metadata.md](guides/song-metadata.md) — metadata lookup (Spotify, MusicBrainz, AcousticBrainz, Lyrics.ovh) and Spotify setup
- [guides/landing-seo.md](guides/landing-seo.md) — landing prerender, meta tags, robots/sitemap

## Design
- [design/style-guide.md](design/style-guide.md) — design system and brand guidelines
- [design/implementation-examples.md](design/implementation-examples.md) — component examples for the style guide

## Offline performance
- [OFFLINE.md](OFFLINE.md) — entry point: what works offline, the rules that keep it correct, where the code is
- [intents/offline-performance.md](intents/offline-performance.md) — intent (shipped: Phases 1–3; Phase 3 device validation pending)
- [specs/offline-performance-phase2-3.md](specs/offline-performance-phase2-3.md) — spec for Phases 2–3 (shipped: PRs 2.0–2.6 and 3.0–3.5; Phase 3 device checklist pending)

## Backlog specs (from the 2026-09 TODO review)
- [specs/content-permissions.md](specs/content-permissions.md) — align RLS, services and UI with the role matrix (members edit/delete any content)
- [specs/song-country-language.md](specs/song-country-language.md) — song country/language stored as ISO codes, shown as localised names, dropdowns (implemented and validated)
- [specs/themed-setlists.md](specs/themed-setlists.md) — theme input on the AI setlist generator + response validation
- [specs/song-performance.md](specs/song-performance.md) — perform a single song from the library (performance target, one phase, two PRs; implemented; AC11 and AC13 validated, AC9, AC10, AC12 and AC14 pending)
- [specs/setlist-text-export.md](specs/setlist-text-export.md) — setlist text export: pure formatter, three layouts, preview, copy/share (implemented)
- [specs/setlist-actions-layout.md](specs/setlist-actions-layout.md) — setlist actions by priority: detail header (Perform · Edit · ⋯), sticky reorder toolbar, list cards without hover-reveal (implemented)

## Setlist creation (2026-09-27)
- [specs/setlist-builder.md](specs/setlist-builder.md) — setlist builder: song picker with play history, filters and multi-select, touch reordering, target duration, templates, copy, candidates (three phases, four PRs, no AI; Phases 1–3 implemented and validated; §11 records the AI follow-up)
- [specs/setlist-medleys.md](specs/setlist-medleys.md) — implemented, manual validation pending: medleys, consecutive songs grouped into one named entry, rendering-only change (one phase, one PR; fragments are v2)
- [specs/setlist-attached-notes.md](specs/setlist-attached-notes.md) — implemented, manual validation pending: notes attached before / after a song (e.g. a tuning change) move and are removed with it, Play next included (one phase, one PR)

## Header and personal agenda (2026-09-27)
- [specs/app-header.md](specs/app-header.md) — lighter app header: About out of the nav (footer + user menu), one link list, desktop from `lg`, compact user button (one phase, one PR; implemented and validated)
- [specs/app-navigation.md](specs/app-navigation.md) — side and bottom navigation: bottom tab bar on phones, labelled rail from 768 px (iPad portrait), collapsible sidebar from 1280 px (two phases, three PRs; implemented, device validation pending)
- [specs/my-upcoming-events.md](specs/my-upcoming-events.md) — my upcoming events: shows and rehearsals of every band on the dashboard, one tap opens the event in its band (one phase, four PRs; implemented; validated except AC6 as guest, AC8 and AC9)
- [specs/event-completion.md](specs/event-completion.md) — closing shows and rehearsals: mark completed / cancel from the event's day on, "To confirm" badge, no push for "it didn't happen", a "To confirm" card on the dashboard (two phases, two PRs; implemented, manual validation pending)

## Notifications (2026-09-27)
- [specs/band-push-notifications.md](specs/band-push-notifications.md) — push notifications when another member adds a show, rehearsal or setlist; moved/cancelled in Phase 2, invitations in Phase 3, flag removal in Phase 4 (four phases, five PRs; implemented and validated, all four phases)

## Performance mode (2026-10-09)
- [specs/show-clock.md](specs/show-clock.md) — show clock: started by the first song's backing track or by hand, Stop / Resume / Reset for soundchecks (one phase, one PR; implemented; validated except AC4–AC6 and AC10, which need a real backing track)
- [specs/member-sign-in-help.md](specs/member-sign-in-help.md) — email a member how to sign in: the account and button they use, plus the link, from the member list (one phase, one PR; implemented and validated)
- [specs/member-names.md](specs/member-names.md) — members by nickname → name → email, per-band nicknames (owner sets anyone's, each member their own), a name for email accounts (one phase, one PR; implemented, validation pending)
- [specs/sheet-music-management.md](specs/sheet-music-management.md) — sheet music management: PDF badges and "missing my instrument" filter in the library, rename / re-tag / replace a PDF keeping timings and preferences, several PDFs at once, band-wide import matched by title (two phases, four PRs; implemented, manual validation pending)
- [specs/copy-songs-between-bands.md](specs/copy-songs-between-bands.md) — copy songs between your own bands: suggestions while adding a song (lyrics, chords, key, tempo), duplicate warning, bulk copy from another band; fill a song the band already has from the edit modal, copy its sheet music; never other bands' songs (four phases, six PRs; implemented, manual validation pending)
- [specs/venue-suggestions.md](specs/venue-suggestions.md) — venue and rehearsal-place suggestions: places the band already used, suggested while typing a show's venue (fills the address) or a rehearsal's location; derived from history, no new table (one phase, one PR; implemented, manual validation pending)
- [specs/perform-play-next.md](specs/perform-play-next.md) — Play next in performance mode: pick the next song on stage (encores, free order) from the setlist, the band library or another of your bands, saved in the setlist and followed by sync (four phases, five PRs; Phases 1–3 implemented and validated; Phase 4, offline, not started)

## Research
- [research/external-apis.md](research/external-apis.md) — Setlist.fm, Songstats and other APIs (Nov 2025)

## Elsewhere
- [../migrations/README.md](../migrations/README.md) — database migrations (both flows)

## Adding a doc
Put it in the folder that matches, use `kebab-case.md`, and add it here and to
the **Documentation** list in the root README.

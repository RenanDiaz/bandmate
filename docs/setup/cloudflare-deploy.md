# Hosting on Cloudflare (bandmate.party)

Bandmate is a static build (`npm run build` → `dist/`) served by a Cloudflare
Worker with static assets only (`wrangler.jsonc`, no Worker script) at
**https://bandmate.party**. Workers Builds builds and deploys it from GitHub.
Supabase (database, auth, storage, Edge Functions) doesn't move.

Until December 2026 it ran on Vercel at `www.bandmate.space`. The old domain
now only redirects (`legacy-domain/`, see its README).

## How it is set up

| Piece | Where |
|-------|-------|
| SPA fallback (any unknown path → `index.html`, 200) | `assets.not_found_handling` in `wrangler.jsonc` |
| Custom domain `bandmate.party` | `routes` in `wrangler.jsonc` (created by `wrangler deploy`) |
| `www.bandmate.party` → `bandmate.party` | Redirect Rule in the zone (step 6) |
| Long cache for `/assets/*` | `public/_headers` (everything else: Cloudflare's default `max-age=0, must-revalidate`) |
| Node version of the build | `.nvmrc` (22) |
| `VITE_*` variables | Worker → Settings → Build → Variables and secrets (build-time, not runtime) |
| Visit statistics | Cloudflare Web Analytics, `VITE_CF_WEB_ANALYTICS_TOKEN` (`src/lib/analytics.ts`) |
| Previews | `preview_urls: true`: each non-production branch gets a `*.workers.dev` URL |

## Moving (one time, in this order)

### 1. Email sender (Resend)

The functions now send from `invitations@bandmate.party`. Before deploying
them: Resend → Domains → Add `bandmate.party`, add the DNS records it lists
(SPF, DKIM, MX for bounces) in the Cloudflare zone **DNS only** (grey cloud),
and wait until it shows **Verified**. Until then invitation and sign-in help
emails would fail.

### 2. Supabase Auth URLs

Supabase → Authentication → URL Configuration → **Redirect URLs**, add:

- `https://bandmate.party/**`
- `https://*-bandmate.<your-subdomain>.workers.dev/**` (previews; the
  subdomain is in the Worker's preview URL)

Keep the bandmate.space entries for now. The **Site URL** changes in step 7.

### 3. Google OAuth

Google Cloud Console → APIs & Services:

- OAuth consent screen → **Authorized domains**: add `bandmate.party`
  (also the home page / privacy / terms links if they point to bandmate.space).
- Credentials → the OAuth client → **Authorized JavaScript origins**: add
  `https://bandmate.party` if bandmate.space is listed there.

The redirect URI is Supabase's callback (`https://<project>.supabase.co/auth/v1/callback`)
and doesn't change. YouTube sign-in uses the same client.

### 4. Cloudflare Web Analytics

Cloudflare → Analytics & Logs → Web Analytics → Add a site → `bandmate.party`,
choose the **JS snippet** (manual) setup and copy the `token` from it. Leave
automatic setup off: the app injects the beacon itself, in production only.

### 5. The Worker (Workers Builds)

1. Vercel project of bandmate.space → Settings → Git → **Disconnect**, so
   merging to main doesn't redeploy it as an app without its old
   `vercel.json` (deep links would 404). bandmate.space keeps serving its last
   deployment until step 8.
2. Cloudflare → Workers & Pages → Create → **Import a repository** →
   `RenanDiaz/bandmate`:
   - Project name: `bandmate` (must match `name` in `wrangler.jsonc`)
   - Production branch: `main`
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy`
   - Non-production branch deploy command: `npx wrangler versions upload`
   - Root directory: `/`
3. Settings → Build → **Variables and secrets** (copy the values from Vercel →
   Settings → Environment Variables, Production):
   - `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
   - `VITE_VAPID_PUBLIC_KEY`, `VITE_AI_FEATURES` (if set on Vercel)
   - `VITE_CF_WEB_ANALYTICS_TOKEN` (step 4)
4. Open the preview URL of this branch and check: landing, sign-in (email and
   Google), a setlist, performance mode, a PDF, a reload on a deep URL
   (`/setlists/<id>`), offline after one visit. Check in the build log that it
   ran Node 22 and that `check-precache` passed.
5. Merge to main. The production deploy creates the custom domain
   `bandmate.party` and its certificate (the hostname must have no DNS record
   of its own yet). Check https://bandmate.party.

### 6. www → apex

In the bandmate.party zone:

1. DNS → Add record: `AAAA`, name `www`, content `100::`, **Proxied**.
2. Rules → Redirect Rules → Create from template **Redirect from WWW to root**
   (or a Single Redirect: hostname equals `www.bandmate.party` → dynamic
   `concat("https://bandmate.party", http.request.uri.path)`, 301, preserve
   query string).

Check: `curl -sI https://www.bandmate.party/setlists?x=1` answers 301 to
`https://bandmate.party/setlists?x=1`.

### 7. Supabase: Site URL, secrets, functions

```bash
supabase secrets set APP_URL=https://bandmate.party
supabase secrets set VAPID_SUBJECT='mailto:<a contact address>'   # only if it named bandmate.space
supabase functions deploy send-invitation-email
supabase functions deploy send-sign-in-help
supabase functions deploy calendar-feed --no-verify-jwt
supabase functions deploy send-push-notifications --no-verify-jwt
```

Authentication → URL Configuration → **Site URL**: `https://bandmate.party`
(the links in Supabase's own emails: confirm sign-up, reset password).

`APP_URL` is used by invitation and sign-in help emails and by the links of
the events in calendar feeds. The feed URLs themselves are Supabase's and keep
working.

### 8. The old domain

```bash
cd legacy-domain
npx vercel link        # pick the existing bandmate.space project
npx vercel deploy --prod
```

Check:

- `curl -sI https://www.bandmate.space/setlists/5?song=2` → 308 to
  `https://bandmate.party/setlists/5?song=2`
- `curl -sI https://bandmate.space/` → a redirect that ends on bandmate.party
- `curl -sI https://www.bandmate.space/sw.js` → 200 (the retirement worker)
- On a device that had the app installed from bandmate.space: open it; once
  the worker updates (open, or resume twice) it lands on bandmate.party.

Keep this project and the bandmate.space registration for a year at least:
an installed app only finds the retirement worker when it is opened.

### 9. After the move

- Google Search Console: add the `bandmate.party` property and use **Change
  of address** from bandmate.space.
- After a few weeks, remove the bandmate.space entries from Supabase's
  Redirect URLs and Google's authorized domains.
- Vercel Web Analytics history stays in Vercel; Cloudflare starts from zero.
- Delete the Vercel project's environment variables (the redirector needs none).

## What users lose

Browser storage belongs to one origin, so moving to bandmate.party starts
every device from scratch:

- the session: everyone signs in again;
- the selected band, language, theme and other device preferences;
- offline setlist copies: download them again;
- push notifications: turn them on again on each device (the old
  subscriptions stop when the retirement worker unregisters; the sender deletes
  them when the push service reports them gone);
- the home-screen app on iOS / Android: install it again from bandmate.party.

Band data (songs, setlists, shows, sheet music) is in Supabase and is all
there.

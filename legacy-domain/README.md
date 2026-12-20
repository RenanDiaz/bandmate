# bandmate.space → bandmate.party

The old domain stays on its Vercel project, deployed from this folder with the
CLI (`npx vercel link` once, then `npx vercel deploy --prod`; the project's Git
connection is off, so pushes to main never deploy there). There is no
`package.json`, so nothing is installed or built; `vercel.json` sets the
framework to none and the output to `public`, whatever the dashboard says. It serves no app:

- every path except `/sw.js` answers `308` to the same path on
  `https://bandmate.party` (`vercel.json`);
- `/sw.js` is a retirement worker (`public/sw.js`): a browser that installed
  the app from bandmate.space keeps running it from the service worker's
  cache and never sees the redirect. When it checks for a new worker it gets
  this one, which clears the caches, unregisters itself and sends open windows
  to bandmate.party.

Keep it deployed for as long as bandmate.space is registered (a year at
least): an installed app only checks for a new worker when it is opened.

What users lose in the move (storage is per origin): their session (they
sign in again), the selected band, language and other preferences, offline
setlist copies (download them again), push notifications (turn them on again
on this device) and, on iOS / Android, the home-screen app (install it again
from bandmate.party). Full checklist: `docs/setup/cloudflare-deploy.md`.

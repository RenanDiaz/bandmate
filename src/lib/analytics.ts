// Cloudflare Web Analytics: page views and where visits come from (referrer,
// country, device) plus page-load timings, cookieless and with no per-user
// id. Cloudflare doesn't log query strings, so an invitation token
// (`/invite/accept?token=…`) never leaves the browser in a page view; the
// hash isn't sent either. SPA route changes are reported through the History
// API (`spa: true`). The token is public by design: it only names the site.

/** Cloudflare's beacon, loaded from its own host (not cached by the service worker). */
export const ANALYTICS_SCRIPT_SRC = "https://static.cloudflareinsights.com/beacon.min.js";

/**
 * Inject the beacon once. Production builds only (called from main.tsx),
 * only with `VITE_CF_WEB_ANALYTICS_TOKEN` set (previews and local builds
 * have none), and not while offline: the request would only fail.
 */
export function installAnalytics(
  token: string | undefined = import.meta.env.VITE_CF_WEB_ANALYTICS_TOKEN,
  doc: Document = document,
  win: Window = window,
): void {
  if (!token) return;
  if (doc.querySelector(`script[src="${ANALYTICS_SCRIPT_SRC}"]`)) return;
  if (win.navigator.onLine === false) return;

  const script = doc.createElement("script");
  script.src = ANALYTICS_SCRIPT_SRC;
  script.defer = true;
  script.setAttribute("data-cf-beacon", JSON.stringify({ token, spa: true }));
  doc.head.appendChild(script);
}

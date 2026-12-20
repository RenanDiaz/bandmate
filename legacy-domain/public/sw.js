// Retirement worker for the old origin (bandmate.space). See README.md here.
//
// The app installed from bandmate.space runs from its service worker's
// precache, so it never sees the redirect to bandmate.party. Browsers do look
// for a new /sw.js (on navigation, and the app calls registration.update() on
// resume), and a redirected worker script is rejected, so this file is the one
// path the old domain still serves. Once installed it clears the old caches,
// unregisters itself and sends every open window to the same path on the new
// domain. Users sign in again there: storage doesn't cross origins.
//
// skipWaiting is deliberate here (the app's own worker never uses it): this
// worker has nothing to wait for.

const NEW_ORIGIN = "https://bandmate.party";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
      await self.registration.unregister();
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      await Promise.all(
        windows.map((client) => {
          const url = new URL(client.url);
          return client.navigate(NEW_ORIGIN + url.pathname + url.search).catch(() => undefined);
        }),
      );
    })(),
  );
});

// No fetch handler: requests go to the network, where the old domain answers
// every path but this one with a redirect to bandmate.party.

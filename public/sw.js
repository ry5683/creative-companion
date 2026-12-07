/*
 * Creative Companion's service worker. It does one thing: show a
 * notification when a planned post is ready for you (src/lib/social/notify.ts
 * sends them), and open the post when you tap it. It never caches pages
 * or files, so the app always loads fresh from the site.
 */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Creative Companion", body: event.data ? event.data.text() : "" };
  }
  const title = typeof data.title === "string" && data.title ? data.title : "A post is ready for you";
  const options = {
    body: typeof data.body === "string" ? data.body : "",
    tag: typeof data.tag === "string" ? data.tag : "ready",
    // Stays until it's dealt with, where the system allows.
    requireInteraction: true,
    icon: "/dock-icon/dark/192?v=2",
    data: { url: typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/calendar#ready" },
  };
  // A preview of the first photo, where the system shows one (Chrome on Android and computers).
  if (typeof data.image === "string" && data.image.startsWith("https://")) options.image = data.image;
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data && event.notification.data.url ? event.notification.data.url : "/calendar#ready", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      // An open window of the app goes to the post; otherwise a new one opens.
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && "navigate" in client) {
          return client.focus().then(() => client.navigate(url));
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});

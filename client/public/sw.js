/* HungerBytes service worker: the "come now" alert (F10) and the app shell (F14).
 *
 * App shell: on install, every file of the build (listed in precache.json)
 * is cached. Pages then open from the cache when the network is down or
 * slower than SLOW_MS, so S5 (the PIN) shows even on weak Wi-Fi; the app
 * keeps the student's order on the phone for that. /api is never cached here.
 * In development there is no precache.json and requests go straight through.
 *
 * Pushes carry no data. When one arrives we ask the server for the student's
 * order and write the notification from it (fix 3):
 *   "3 people left. Come to the counter now. Come within 15 min: food held until 12:44. PIN 482 19"
 * Tapping it opens the PIN screen (S5).
 *
 * Every push must show a notification: browsers (Safari especially) stop
 * delivering to sites that receive pushes silently.
 */

const ORDER_URL = "/order";

function clock(iso) {
  return new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Accra",
  });
}

function minutesUntil(iso) {
  return Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 60000));
}

async function comeNowNotification() {
  try {
    const res = await fetch("/api/orders/current", {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (res.ok) {
      const { order } = await res.json();
      const pin = `${order.pin.slice(0, 3)} ${order.pin.slice(3)}`;
      const ahead = order.ahead;
      const left =
        ahead === 0 ? "You're next." : `${ahead} ${ahead === 1 ? "person" : "people"} left.`;
      return {
        title: "Come to the counter now",
        body: `${left} Come within ${minutesUntil(order.deadline)} min: food held until ${clock(order.deadline)}. PIN ${pin}`,
      };
    }
  } catch {
    // Offline or signed out: fall through to the short version.
  }
  return {
    title: "Come to the counter now",
    body: "It's your turn at Hallmark. Open HungerBytes to see your PIN.",
  };
}

self.addEventListener("push", (event) => {
  event.waitUntil(
    comeNowNotification().then(({ title, body }) =>
      self.registration.showNotification(title, {
        body,
        tag: "come-now", // a newer alert replaces an older one
        renotify: true,
        requireInteraction: true,
        icon: "/icons/icon-192.png",
        badge: "/icons/badge-96.png",
        vibrate: [200, 100, 200, 100, 400],
        data: { url: ORDER_URL },
      }),
    ),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? ORDER_URL, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of windows) {
        if (new URL(w.url).origin === self.location.origin) {
          await w.focus();
          return w.navigate(url);
        }
      }
      return self.clients.openWindow(url);
    })(),
  );
});

// ---- App shell (F14) ---------------------------------------------------------

const SHELL_PREFIX = "hb-shell-";
/** Wait this long for the network before opening a page from the cache. */
const SLOW_MS = 3000;
/** Served from public/, so not in the build's list. */
const PUBLIC_FILES = [
  "/manifest.webmanifest",
  "/favicon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
];

async function buildList() {
  try {
    const res = await fetch("/precache.json", { cache: "no-store" });
    if (!res.ok) return null;
    return await res.json(); // { version, files }
  } catch {
    return null;
  }
}

async function cacheShell() {
  const list = await buildList();
  if (!list) return; // development, or offline: nothing to cache
  const cache = await caches.open(SHELL_PREFIX + list.version);
  const files = list.files.filter((f) => f !== "index.html").map((f) => `/${f}`);
  await cache.addAll(["/", ...files, ...PUBLIC_FILES]);
}

async function dropOldShells() {
  const list = await buildList();
  if (!list) return;
  const keep = SHELL_PREFIX + list.version;
  const names = await caches.keys();
  await Promise.all(
    names.filter((n) => n.startsWith(SHELL_PREFIX) && n !== keep).map((n) => caches.delete(n)),
  );
}

/** A page: the network, unless it fails or is slow and the app shell is cached. */
async function openPage(request) {
  const network = fetch(request);
  network.catch(() => undefined); // a late failure after the cache answered is fine
  const cached = await caches.match("/");
  if (!cached) return network;
  const slow = new Promise((resolve) => setTimeout(() => resolve(null), SLOW_MS));
  try {
    const res = await Promise.race([network, slow]);
    return res ?? cached;
  } catch {
    return cached;
  }
}

/** Built files never change (their names carry a hash): the cache first. */
async function openFile(request) {
  return (await caches.match(request)) ?? fetch(request);
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (url.pathname === "/precache.json") return;
  event.respondWith(request.mode === "navigate" ? openPage(request) : openFile(request));
});

// Take over straight away when updated, so a fix to alerts reaches phones at once.
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(cacheShell());
});
self.addEventListener("activate", (event) =>
  event.waitUntil(dropOldShells().then(() => self.clients.claim())),
);

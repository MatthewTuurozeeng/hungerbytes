/* HungerBytes service worker: the "come now" alert (F10).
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

// Take over straight away when updated, so a fix to alerts reaches phones at once.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

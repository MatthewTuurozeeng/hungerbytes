/**
 * F14: install the service worker in the built app, so the app shell is
 * cached and opens with no connection. (In development Vite serves files that
 * change all the time, so it is left out; push alerts register it themselves.)
 */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
  });
}

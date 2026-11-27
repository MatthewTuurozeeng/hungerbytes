import { ApiError, api } from "./api";

/**
 * The "come now" alert on this browser (F10).
 *
 * - on: subscribed; the alert arrives even with the app closed
 * - off: can be turned on (asks for permission only after a tap)
 * - ios-install: an iPhone in Safari; it must be added to the Home Screen first
 * - denied: the student blocked notifications for this site
 * - unsupported: no Web Push here (or the server has no push keys)
 * In every case, the open app still shows a full-screen alert.
 */
export type PushState = "on" | "off" | "ios-install" | "denied" | "unsupported";

export function isIos(): boolean {
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    // iPadOS reports itself as a Mac with touch.
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function isInstalled(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function supported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function save(sub: PushSubscription): Promise<void> {
  await api("/push/subscribe", { method: "POST", body: JSON.stringify(sub.toJSON()) });
}

/**
 * How the alert stands on this browser. If it's on, the subscription is saved
 * again for whoever is signed in now (a shared laptop follows its user).
 */
export async function pushState(): Promise<PushState> {
  if (isIos() && !isInstalled()) return "ios-install";
  if (!supported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (sub && Notification.permission === "granted") {
    await save(sub).catch(() => undefined);
    return "on";
  }
  return "off";
}

/** Turn the alert on: called from a tap, since browsers only ask for permission then. */
export async function turnOnPush(): Promise<PushState> {
  if (!supported()) return "unsupported";
  const permission = await Notification.requestPermission();
  if (permission === "denied") return "denied";
  if (permission !== "granted") return "off";

  let publicKey: string;
  try {
    ({ publicKey } = await api<{ publicKey: string }>("/push/key"));
  } catch (e) {
    if (e instanceof ApiError && e.status === 503) return "unsupported";
    throw e;
  }
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    }));
  await save(sub);
  return "on";
}

// Web Push settings (F10). Optional: without them the app still works and the
// "come now" banner shows in the open app, but no push is sent.
// Local: server/.dev.vars (written by `npm run vapid -w server`).
// Production: `wrangler secret put VAPID_PRIVATE_KEY` (and the public key and subject).
interface Env {
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** mailto: or https: contact for push services. */
  VAPID_SUBJECT?: string;
}
declare namespace Cloudflare {
  interface Env {
    VAPID_PUBLIC_KEY?: string;
    VAPID_PRIVATE_KEY?: string;
    VAPID_SUBJECT?: string;
  }
}

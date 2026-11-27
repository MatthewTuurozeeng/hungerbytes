/**
 * Make the VAPID key pair for Web Push (F10), once.
 *
 *   npm run vapid -w server   (also run by `npm run dev`, quietly, if the keys are missing)
 *
 * Writes them to server/.dev.vars for `wrangler dev` (kept out of git) unless
 * they are already there, and prints the commands to set them in production.
 * Keep the same pair for good: new keys break every saved subscription.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateVapidKeys } from "../src/push/webpush";

const file = join(dirname(fileURLToPath(import.meta.url)), "..", ".dev.vars");
const existing = existsSync(file) ? readFileSync(file, "utf8") : "";

if (/^VAPID_PRIVATE_KEY=/m.test(existing)) {
  // `npm run dev` runs this every time with --quiet; only a first run has news.
  if (!process.argv.includes("--quiet")) {
    console.log("server/.dev.vars already has VAPID keys. Nothing changed.");
  }
} else {
  const { publicKey, privateKey } = await generateVapidKeys();
  const lines = [
    `VAPID_PUBLIC_KEY=${publicKey}`,
    `VAPID_PRIVATE_KEY=${privateKey}`,
    // Push services may contact this address about problems. Change it to the team's.
    `VAPID_SUBJECT=https://hungerbytes.app`,
  ];
  writeFileSync(file, (existing ? existing.replace(/\n?$/, "\n") : "") + lines.join("\n") + "\n");
  console.log("Wrote VAPID keys to server/.dev.vars.\n");
  console.log("For production, run each of these and paste the value from .dev.vars:");
  console.log("  npx wrangler secret put VAPID_PUBLIC_KEY");
  console.log("  npx wrangler secret put VAPID_PRIVATE_KEY");
  console.log("  npx wrangler secret put VAPID_SUBJECT");
}

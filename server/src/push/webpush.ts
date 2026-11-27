/**
 * Web Push from a Worker, with no library (README F10).
 *
 * The push carries no payload: the service worker fetches /api/orders/current
 * when it arrives and writes the notification itself. So there is nothing to
 * encrypt; each push is an empty POST to the browser's push service, signed
 * with our VAPID key (RFC 8292): a short ES256 JWT made with WebCrypto.
 */

export interface VapidKeys {
  /** Uncompressed P-256 public key (65 bytes), base64url. Also given to browsers. */
  publicKey: string;
  /** The private scalar d (32 bytes), base64url. A Wrangler secret. */
  privateKey: string;
  /** Who runs this sender: a mailto: or https: URL, sent to the push service. */
  subject: string;
}

export interface PushTarget {
  endpoint: string;
}

/**
 * Push services we will POST to. A subscription's endpoint comes from the
 * student's browser, so without this list anyone could make our server send
 * requests to any address.
 */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/, // Chrome, Edge on Android, Samsung Internet
  /^updates\.push\.services\.mozilla\.com$/, // Firefox
  /^web\.push\.apple\.com$/, // Safari, iPhone Home Screen apps
  /^[a-z0-9-]+\.notify\.windows\.com$/, // Edge on Windows
];

export function isPushEndpoint(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.port && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
}

/* ---- base64url ------------------------------------------------------------ */

export function b64url(bytes: Uint8Array | ArrayBuffer): string {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

const utf8 = (s: string) => new TextEncoder().encode(s);

/* ---- VAPID ---------------------------------------------------------------- */

/** A new key pair, for `npm run vapid -w server`. */
export async function generateVapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const raw = (await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey;
  return { publicKey: b64url(raw), privateKey: jwk.d! };
}

async function signingKey(keys: VapidKeys): Promise<CryptoKey> {
  const pub = fromB64url(keys.publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error("VAPID_PUBLIC_KEY is not a P-256 key");
  return crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: b64url(pub.slice(1, 33)),
      y: b64url(pub.slice(33, 65)),
      d: keys.privateKey,
      ext: false,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
}

/** The VAPID JWT for one push service (its origin), valid for 12 hours. */
export async function vapidJwt(
  keys: VapidKeys,
  endpoint: string,
  now = Date.now(),
): Promise<string> {
  const header = b64url(utf8(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64url(
    utf8(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        exp: Math.floor(now / 1000) + 12 * 60 * 60,
        sub: keys.subject,
      }),
    ),
  );
  const input = `${header}.${claims}`;
  // WebCrypto's ECDSA signature is r ‖ s (64 bytes): exactly what JWS ES256 wants.
  const sig = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    await signingKey(keys),
    utf8(input),
  );
  return `${input}.${b64url(sig)}`;
}

/* ---- Sending -------------------------------------------------------------- */

/**
 * Send one empty push. Returns the push service's HTTP status: 201 sent;
 * 404 or 410 means the subscription is gone and should be deleted.
 * `ttlSec`: drop it if the phone is offline longer than this (the hold time).
 */
export async function sendPush(
  target: PushTarget,
  keys: VapidKeys,
  ttlSec: number,
): Promise<number> {
  if (!isPushEndpoint(target.endpoint)) return 400;
  const res = await fetch(target.endpoint, {
    method: "POST",
    headers: {
      Authorization: `vapid t=${await vapidJwt(keys, target.endpoint)}, k=${keys.publicKey}`,
      TTL: String(Math.max(0, Math.floor(ttlSec))),
      Urgency: "high",
      "Content-Length": "0",
    },
  });
  return res.status;
}

/** The VAPID keys from the environment, or null if push isn't set up here. */
export function vapidFromEnv(env: {
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}): VapidKeys | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  return {
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
    subject: env.VAPID_SUBJECT || "https://hungerbytes.app",
  };
}

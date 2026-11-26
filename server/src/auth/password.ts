/**
 * Password hashing with PBKDF2-SHA256 through the Web Crypto API.
 * Works in Workers, browsers and Node 20+ (the seed script runs in Node).
 *
 * Iterations: the free Workers plan allows about 10 ms of CPU per request.
 * Measured (Node, Apple silicon): 50,000 ≈ 4 ms, 100,000 ≈ 8 ms. 50,000 stays
 * comfortably inside the limit. Workers cap PBKDF2 at 100,000 in any case.
 *
 * The stored hash records its algorithm and iteration count, so the count can
 * change without breaking existing passwords (login re-hashes old ones, see
 * needsRehash):
 *   password_hash = "pbkdf2-sha256$50000$<base64 hash>", salt = "<base64 salt>"
 */

export const PBKDF2_ITERATIONS = 50_000;
const KEY_BITS = 256;

const enc = new TextEncoder();

function toB64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromB64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    KEY_BITS,
  );
  return new Uint8Array(bits);
}

export async function hashPassword(
  password: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<{ passwordHash: string; salt: string }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, iterations);
  return { passwordHash: `pbkdf2-sha256$${iterations}$${toB64(hash)}`, salt: toB64(salt) };
}

export async function verifyPassword(
  password: string,
  stored: { passwordHash: string; salt: string },
): Promise<boolean> {
  const [algo, iter, expectedB64] = stored.passwordHash.split("$");
  const iterations = Number(iter);
  if (algo !== "pbkdf2-sha256" || !Number.isInteger(iterations) || !expectedB64) return false;
  const actual = await derive(password, fromB64(stored.salt), iterations);
  const expected = fromB64(expectedB64);
  if (actual.length !== expected.length) return false;
  // Constant-time compare.
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= (actual[i] ?? 0) ^ (expected[i] ?? 0);
  return diff === 0;
}

/** True if the stored hash used a different iteration count, so login should re-hash it. */
export function needsRehash(passwordHash: string): boolean {
  return passwordHash.split("$")[1] !== String(PBKDF2_ITERATIONS);
}

/**
 * Spend the same time as a real check when the user does not exist, so response
 * time does not reveal which usernames are real.
 */
let dummy: Promise<{ passwordHash: string; salt: string }> | undefined;
export async function verifyDummy(password: string): Promise<false> {
  dummy ??= hashPassword("not-a-real-password");
  await verifyPassword(password, await dummy);
  return false;
}

/** Returns a whole number in [0, maxExclusive). */
export type RandomInt = (maxExclusive: number) => number;

/** Uses the Web Crypto API, which Workers, browsers and Node 20+ all provide. */
export const cryptoRandomInt: RandomInt = (maxExclusive) => {
  const { crypto } = globalThis as unknown as {
    crypto: { getRandomValues(a: Uint32Array): Uint32Array };
  };
  const [n] = crypto.getRandomValues(new Uint32Array(1));
  return (n ?? 0) % maxExclusive;
};

const PIN_RE = /^\d{5}$/;

/**
 * PINs that are easy to mistype or guess: all one digit (11111), or a straight
 * run up or down (12345, 98765). A leading 0 is also avoided, so "04821" is never
 * read or typed as "4821".
 */
export function isConfusingPin(pin: string): boolean {
  if (!PIN_RE.test(pin) || pin.startsWith("0")) return true;
  const d = [...pin].map(Number);
  const steps = d.slice(1).map((x, i) => x - (d[i] ?? 0));
  return steps.every((s) => s === 0) || steps.every((s) => s === 1) || steps.every((s) => s === -1);
}

/**
 * A new 5-digit PIN not in today's used set.
 * Throws only if no free PIN is found after many tries (tens of thousands in use).
 */
export function generatePin(
  used: ReadonlySet<string>,
  randomInt: RandomInt = cryptoRandomInt,
): string {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const pin = String(10000 + randomInt(90000));
    if (!used.has(pin) && !isConfusingPin(pin)) return pin;
  }
  throw new Error("no_free_pin");
}

/** "48219" → "482 19". Store 5 digits; show them in groups of three and two. */
export function formatPin(pin: string): string {
  return `${pin.slice(0, 3)} ${pin.slice(3)}`;
}

/** What the counter typed → the stored form, or null if it is not 5 digits. "482 19" → "48219". */
export function normalizePin(input: string): string | null {
  const digits = input.replace(/\s+/g, "");
  return PIN_RE.test(digits) ? digits : null;
}

/** A strong random password that is easy to read out and type: 4 groups of 4. */
export function strongPassword(): string {
  // No 0/O, 1/l/I: nothing to confuse when it is read aloud or written down.
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]);
  return [0, 4, 8, 12].map((i) => chars.slice(i, i + 4).join("")).join("-");
}

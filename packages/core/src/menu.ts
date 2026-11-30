/**
 * What makes two dish names the same: "Jollof  Rice" is "jollof rice", and
 * accents and punctuation don't count. A name with no letters or digits is
 * compared as typed.
 */
export function dishKey(name: string): string {
  const typed = name.trim().toLowerCase();
  const plain = typed
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return plain || typed;
}

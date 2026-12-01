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

/**
 * The dishes a search finds, in menu order: every word typed starts a word of
 * the name or description ("coca cola", "jol", "egg"). When nothing does,
 * `close` is true and these are the names one slip away ("jolof").
 */
export function searchDishes<T extends { name: string; description: string }>(
  dishes: readonly T[],
  query: string,
): { found: T[]; close: boolean } {
  const typed = dishKey(query);
  if (!typed) return { found: [...dishes], close: false };
  const terms = typed.split(" ");
  const joined = terms.join("");
  const words = (text: string) => dishKey(text).split(" ");

  const found = dishes.filter((d) => {
    const all = [...words(d.name), ...words(d.description)];
    return (
      terms.every((t) => all.some((w) => w.startsWith(t))) ||
      // "cocacola" finds Coca-Cola.
      (joined.length > 2 && words(d.name).join("").startsWith(joined))
    );
  });
  if (found.length) return { found, close: false };
  const near = dishes.filter((d) =>
    terms.every((t) => t.length > 3 && words(d.name).some((w) => oneSlip(t, w))),
  );
  return { found: near, close: near.length > 0 };
}

/** At most one letter added, left out, changed, or two neighbours swapped. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const restA = a.slice(i);
  const restB = b.slice(i);
  return (
    restA.slice(1) === restB.slice(1) ||
    restA.slice(1) === restB ||
    restA === restB.slice(1) ||
    (restA.slice(2) === restB.slice(2) && restA[0] === restB[1] && restA[1] === restB[0])
  );
}

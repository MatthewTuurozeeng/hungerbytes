/** A fair random whole number from 0 to n - 1 (n ≤ 256). */
function pick(n: number): number {
  const fair = 256 - (256 % n);
  for (;;) {
    const [b] = crypto.getRandomValues(new Uint8Array(1));
    if (b! < fair) return b! % n;
  }
}

const CONSONANTS = "BCDFGHJKLMNPRSTVWZ";
const VOWELS = "aeiou";
const SYMBOLS = "#@!?+&";
// Short words nobody should be handed as a password.
const RUDE =
  /^(bum|cum|dic|dik|fag|fuc|fuk|gay|god|jew|kik|nig|paz|pis|poo|sex|suc|suk|tit|vag|wog)$/i;

/**
 * The 6-character password an admin hands out: a sound, a symbol, a number,
 * e.g. "Bam#47". Easy to remember and to type on a phone. About 870,000 of
 * them, which is safe behind the 5-try lock only because it is replaced at the
 * first login (users.must_change_password).
 */
export function easyPassword(): string {
  for (;;) {
    const word =
      CONSONANTS[pick(CONSONANTS.length)]! +
      VOWELS[pick(VOWELS.length)]! +
      CONSONANTS[pick(CONSONANTS.length)]!.toLowerCase();
    if (RUDE.test(word)) continue;
    return `${word}${SYMBOLS[pick(SYMBOLS.length)]!}${10 + pick(90)}`;
  }
}

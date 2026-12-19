/**
 * Telling inspection comments apart from typos of each other, so the marking
 * sheet's quick-pick list doesn't fill with "Beret not shaped", "beret not
 * shaped." and "Beret not shapped" as three picks.
 *
 * The same rules as the API's `core/comment_text.py`, which groups the list it
 * sends; these group tonight's comments the same way before the sheet is
 * sent, and spot a typo as it's typed. Change both together.
 */

/** Lower-case words separated by single spaces; "&" reads as "and". */
export function normaliseComment(text: string | null | undefined): string {
  return (text ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("&", " and ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(" ");
}

/** Edit distance counting a swap of two neighbouring letters as one slip.
 * Gives up (returns limit + 1) once past `limit`. */
function distance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        cur[j] = Math.min(cur[j], prev2[j - 2] + 1);
      }
    }
    if (Math.min(...cur) > limit) return limit + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

// Short comments get no slack: "hat on" and "hat off" are different faults.
// One slip from 6 letters, two from 14.
function allowedSlips(a: string, b: string): number {
  const shortest = Math.min(a.length, b.length);
  return shortest >= 14 ? 2 : shortest >= 6 ? 1 : 0;
}

const sortedWords = (s: string) => s.split(" ").sort().join(" ");

/** Whether two comments are the same one: the same words once case,
 * punctuation and spacing are ignored, the same words in another order, or a
 * slip or two apart. */
export function sameComment(a: string, b: string): boolean {
  const na = normaliseComment(a);
  const nb = normaliseComment(b);
  if (!na || !nb) return false;
  if (na === nb || sortedWords(na) === sortedWords(nb)) return true;
  const slips = allowedSlips(na, nb);
  return slips > 0 && distance(na, nb, slips) <= slips;
}

/**
 * Whether a pick should show for what's typed so far: it contains the typed
 * words, or it starts with them give or take a typo ("berte not" still finds
 * "Beret not shaped"). Nothing typed shows every pick.
 */
export function pickMatchesTyped(pick: string, typed: string): boolean {
  const t = normaliseComment(typed);
  if (!t) return true;
  const p = normaliseComment(pick);
  if (p.includes(t)) return true;
  const start = p.slice(0, t.length);
  const slips = allowedSlips(start, t);
  return sameComment(pick, typed) || (slips > 0 && distance(start, t, slips) <= slips);
}

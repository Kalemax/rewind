/** Fuzzy matching for typed song/artist guesses (also used to match Deezer search results). */

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\(.*?\)|\[.*?\]/g, " ") // drop "(feat. X)", "(Remastered)", etc.
    .replace(/\s+-\s+.*$/, " ") // drop " - Remastered 2011" style suffixes
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(the|a|an)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

export function similarity(a: string, b: string): number {
  const x = normalize(a);
  const y = normalize(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  return 1 - levenshtein(x, y) / Math.max(x.length, y.length);
}

/** Split "A ft. B & C" into the individual credited artists. */
export function splitArtists(artist: string): string[] {
  return artist
    .split(/\s+(?:ft\.?|feat\.?|featuring|with|x|vs\.?)\s+|\s*,\s*|\s+&\s+|\s+and\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Is a typed title close enough to the real one? Typos are forgiven, missing words are not. */
export function titleMatches(guess: string, actual: string): boolean {
  const g = normalize(guess);
  const a = normalize(actual);
  if (!g) return false;
  if (g === a) return true;
  // Allow the main part of titles like "Gonna Make You Sweat (Everybody Dance Now)".
  const full = normalize(actual.replace(/[()]/g, " "));
  if (g === full) return true;
  const tol = a.length <= 4 ? 0 : a.length <= 8 ? 1 : a.length <= 14 ? 2 : 3;
  return levenshtein(g, a) <= tol || levenshtein(g, full) <= tol;
}

/** Any one credited artist is enough. */
export function artistMatches(guess: string, actual: string): boolean {
  const g = normalize(guess);
  if (!g) return false;
  const candidates = [actual, ...splitArtists(actual)];
  return candidates.some((c) => {
    const a = normalize(c);
    if (!a) return false;
    if (g === a) return true;
    const tol = a.length <= 4 ? 0 : a.length <= 8 ? 1 : 2;
    return levenshtein(g, a) <= tol;
  });
}

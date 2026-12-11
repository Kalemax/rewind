/** Fuzzy matching for typed song/artist guesses (also used to match Deezer search results). */

// Letters that Unicode doesn't split into "base letter + accent", spelled the way people type them.
const FOLD: Record<string, string> = { ø: "o", æ: "ae", œ: "oe", ß: "ss", ł: "l", đ: "d", ð: "d", þ: "th", ı: "i", ħ: "h" };

/** Lowercase, no accents ("Señorita" -> "senorita", "MØ" -> "mo"), no punctuation or "the/a/an". */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // strip accents: é -> e, ñ -> n, ü -> u
    .replace(/[øæœßłđðþıħ]/g, (c) => FOLD[c])
    .replace(/\(.*?\)|\[.*?\]/g, " ") // drop "(feat. X)", "(Remastered)", etc.
    .replace(/\s+-\s+.*$/, " ") // drop " - Remastered 2011" style suffixes
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N} ]+/gu, " ") // keep letters in any script (K-pop / J-pop titles)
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

// Acts whose names contain "&", "and" or a comma but are one act, not several.
const ONE_ACT = new Set(
  ["Earth, Wind & Fire", "Tones and I", "Of Monsters and Men", "The Jesus and Mary Chain", "Peter Bjorn and John", "Mumford & Sons", "Crosby, Stills, Nash & Young", "Tyler, the Creator", "TOMORROW X TOGETHER", "JUDY AND MARY"].map((s) => s.toLowerCase()),
);

/** Split "A ft. B & C" into the individual credited artists. "Kool & the Gang" stays whole. */
export function splitArtists(artist: string): string[] {
  if (ONE_ACT.has(artist.trim().toLowerCase())) return [artist.trim()];
  return artist
    .split(/\s+(?:ft\.?|feat\.?|featuring|with|x|vs\.?)\s+/i)
    .flatMap((part) =>
      ONE_ACT.has(part.trim().toLowerCase()) ? [part] : part.split(/\s*,\s*|\s+(?:&|and)\s+(?!the\b|his\b|her\b)/i),
    )
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Typos allowed in a single word, by its length. */
function wordTolerance(len: number) {
  return len <= 3 ? 0 : len <= 6 ? 1 : 2;
}

/** Typos allowed across a whole phrase, by its length (in letters). */
function charTolerance(len: number) {
  return len <= 4 ? 0 : len <= 8 ? 1 : len <= 14 ? 2 : 3;
}

/**
 * Word-level edit distance where a word with a small typo still counts as the same word.
 * "in air" vs "in air tonight" = 1 (one missing word).
 */
function wordDistance(g: string[], a: string[]): number {
  let prev = Array.from({ length: a.length + 1 }, (_, j) => j);
  for (let i = 1; i <= g.length; i++) {
    const cur = [i];
    for (let j = 1; j <= a.length; j++) {
      const same = levenshtein(g[i - 1], a[j - 1]) <= wordTolerance(a[j - 1].length);
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (same ? 0 : 1));
    }
    prev = cur;
  }
  return prev[a.length];
}

/**
 * Close enough to count: small typos are forgiven, and in longer names (3+ words, not counting
 * "the/a/an") one word may be missing, extra or wrong. "In the Air" for "In the Air Tonight" counts,
 * "the air" does not.
 */
export function closeEnough(guess: string, actual: string): boolean {
  const g = normalize(guess);
  const a = normalize(actual);
  if (!g || !a) return false;
  if (g === a) return true;
  if (levenshtein(g, a) <= charTolerance(a.length)) return true;
  const gw = g.split(" ");
  const aw = a.split(" ");
  const allowedWords = aw.length >= 7 ? 2 : aw.length >= 3 ? 1 : 0;
  return wordDistance(gw, aw) <= allowedWords;
}

/** Is a typed title close enough to the real one? */
export function titleMatches(guess: string, actual: string): boolean {
  // Also allow the full title of songs like "Gonna Make You Sweat (Everybody Dance Now)".
  return closeEnough(guess, actual) || closeEnough(guess, actual.replace(/[()[\]]/g, " "));
}

/** "Johann Strauss II" -> "Strauss", "Ludwig van Beethoven" -> "Beethoven". */
export function surnameOf(name: string): string {
  const words = name.trim().split(/\s+/).filter((w) => !/^(i|ii|iii|jr\.?|sr\.?)$/i.test(w));
  return words[words.length - 1] ?? name;
}

/**
 * Any one credited artist is enough. With `surname`, the last name alone also counts
 * (used for classical composers: "Beethoven" for "Ludwig van Beethoven").
 */
export function artistMatches(guess: string, actual: string, opts: { surname?: boolean } = {}): boolean {
  if (!normalize(guess)) return false;
  const candidates = [actual, ...splitArtists(actual)];
  if (opts.surname) candidates.push(...splitArtists(actual).map(surnameOf));
  return candidates.some((c) => closeEnough(guess, c));
}

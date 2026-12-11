export const GENRES = {
  pop: "Pop",
  rock: "Rock",
  hiphop: "Hip-Hop",
  rnb: "R&B / Soul / Funk",
  dance: "Dance / Disco / Electronic",
  country: "Country",
  indie: "Alternative / Indie",
  metal: "Metal / Hard Rock",
  latin: "Latin",
  // Bonus packs: never part of the normal deck, only played when picked on their own.
  kpop: "K-Pop",
  jpop: "J-Pop",
  classical: "Classical (all)",
  piano: "Classical (piano)", // solo piano pieces and piano concertos; also tagged classical
  bollywood: "Bollywood",
} as const;

export type GenreId = keyof typeof GENRES;

export const BONUS_GENRES: GenreId[] = ["kpop", "jpop", "bollywood", "classical", "piano"];
export const STANDARD_GENRES = (Object.keys(GENRES) as GenreId[]).filter((g) => !BONUS_GENRES.includes(g));
export const isBonus = (g: GenreId) => BONUS_GENRES.includes(g);

export interface Song {
  id: string;
  year: number;
  artist: string;
  title: string;
  genres: GenreId[];
  deezerId: number;
}

/**
 * Parse the hand-written song list format: `year | artist | title | extra,genres | deezer search`.
 * The optional last field is a different search text for finding the track on Deezer
 * (used for classical pieces, whose recordings have long formal titles).
 */
export function parseSongLines(text: string, primary: GenreId) {
  const out: (Omit<Song, "id" | "deezerId"> & { search?: string })[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [y, artist, title, extra, search] = line.split("|").map((s) => s.trim());
    const year = Number(y);
    if (!year || !artist || !title) throw new Error(`Bad song line: ${line}`);
    const genres = new Set<GenreId>([primary]);
    for (const g of (extra ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
      if (!(g in GENRES)) throw new Error(`Unknown genre "${g}" in: ${line}`);
      genres.add(g as GenreId);
    }
    out.push({ year, artist, title, genres: [...genres], ...(search ? { search } : {}) });
  }
  return out;
}

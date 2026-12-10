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
} as const;

export type GenreId = keyof typeof GENRES;

export interface Song {
  id: string;
  year: number;
  artist: string;
  title: string;
  genres: GenreId[];
  deezerId: number;
}

/** Parse the hand-written song list format: `year | artist | title | extra,genres`. */
export function parseSongLines(text: string, primary: GenreId) {
  const out: Omit<Song, "id" | "deezerId">[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [y, artist, title, extra] = line.split("|").map((s) => s.trim());
    const year = Number(y);
    if (!year || !artist || !title) throw new Error(`Bad song line: ${line}`);
    const genres = new Set<GenreId>([primary]);
    for (const g of (extra ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
      if (!(g in GENRES)) throw new Error(`Unknown genre "${g}" in: ${line}`);
      genres.add(g as GenreId);
    }
    out.push({ year, artist, title, genres: [...genres] });
  }
  return out;
}

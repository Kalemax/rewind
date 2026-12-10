/**
 * Builds data/songs.json from the hand-written lists in data/songs/*.txt.
 * For each song it finds the matching Deezer track (for the 30s preview) and
 * compares Deezer's album date to our year, writing anything suspicious to
 * data/resolve-report.txt. Re-runs reuse earlier matches, so it is cheap.
 *
 *   npm run songs:resolve            (add --fresh to ignore earlier matches)
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, basename } from "node:path";
import { GENRES, parseSongLines, type GenreId, type Song } from "../shared/songs.ts";
import { similarity, splitArtists, normalize } from "../shared/match.ts";

const DATA = join(import.meta.dirname, "..", "data");
const OUT = join(DATA, "songs.json");
const REPORT = join(DATA, "resolve-report.txt");
const fresh = process.argv.includes("--fresh");

type Draft = Omit<Song, "id" | "deezerId">;

// ---- load + merge lists (same artist/title in two files => merge genres) ----
const byKey = new Map<string, Draft>();
const report: string[] = [];
for (const file of readdirSync(join(DATA, "songs")).filter((f) => f.endsWith(".txt"))) {
  const genre = basename(file, ".txt") as GenreId;
  if (!(genre in GENRES)) throw new Error(`File ${file} is not a known genre`);
  for (const s of parseSongLines(readFileSync(join(DATA, "songs", file), "utf8"), genre)) {
    const key = `${normalize(splitArtists(s.artist)[0])}|${normalize(s.title)}`;
    const prev = byKey.get(key);
    if (prev) {
      if (prev.year !== s.year) report.push(`YEAR CONFLICT  ${s.artist} - ${s.title}: ${prev.year} vs ${s.year} (kept ${prev.year})`);
      prev.genres = [...new Set([...prev.genres, ...s.genres])];
    } else byKey.set(key, { ...s });
  }
}
const drafts = [...byKey.entries()];
console.log(`${drafts.length} unique songs in lists`);

const previous = new Map<string, Song>();
if (!fresh && existsSync(OUT)) {
  for (const s of JSON.parse(readFileSync(OUT, "utf8")) as Song[]) previous.set(`${s.artist}|${s.title}`, s);
}

// ---- Deezer, politely rate limited (their limit is 50 requests / 5 s) ----
let last = 0;
async function deezer(path: string): Promise<any> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const wait = last + 130 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const res = await fetch(`https://api.deezer.com${path}`);
    const json: any = await res.json().catch(() => ({}));
    if (json?.error?.code === 4) { await new Promise((r) => setTimeout(r, 2000)); continue; } // quota
    return json;
  }
  return {};
}

interface Candidate { id: number; title: string; artist: string; rank: number; albumId: number; preview: string }

function score(c: Candidate, s: Draft) {
  const titleSim = Math.max(similarity(c.title, s.title), similarity(c.title.replace(/\(.*?\)/g, ""), s.title));
  const artistSim = Math.max(...[s.artist, ...splitArtists(s.artist)].map((a) => similarity(c.artist, a)));
  return { titleSim, artistSim };
}

async function find(s: Draft): Promise<{ c: Candidate; titleSim: number; artistSim: number } | null> {
  const main = splitArtists(s.artist)[0];
  const title = s.title.replace(/\(.*?\)/g, "").trim() || s.title;
  const queries = [
    `artist:"${main}" track:"${title}"`,
    `${main} ${title}`,
  ];
  let best: { c: Candidate; titleSim: number; artistSim: number; total: number } | null = null;
  for (const q of queries) {
    const json = await deezer(`/search?q=${encodeURIComponent(q)}&limit=25`);
    for (const t of json?.data ?? []) {
      if (!t.preview || !t.readable) continue;
      const c: Candidate = { id: t.id, title: t.title, artist: t.artist?.name ?? "", rank: t.rank ?? 0, albumId: t.album?.id, preview: t.preview };
      const { titleSim, artistSim } = score(c, s);
      if (titleSim < 0.6 || artistSim < 0.5) continue;
      // Prefer exact matches, then popularity (original recordings usually rank highest).
      // Penalise live / karaoke / remix / cover versions.
      const junk = /live|karaoke|instrumental|remix|cover|tribute|re-?record|acoustic|demo|sped up|slowed/i.test(t.title + " " + (t.album?.title ?? "")) ? 0.25 : 0;
      const total = titleSim * 2 + artistSim * 2 + Math.log10(1 + c.rank) / 6 - junk;
      if (!best || total > best.total) best = { c, titleSim, artistSim, total };
    }
    if (best && best.titleSim > 0.9 && best.artistSim > 0.9) break;
  }
  return best;
}

const songs: Song[] = [];
let n = 0;
for (const [key, s] of drafts) {
  n++;
  const prev = previous.get(`${s.artist}|${s.title}`);
  if (prev && prev.year === s.year) {
    songs.push({ ...prev, genres: s.genres });
    continue;
  }
  const hit = await find(s);
  if (!hit) {
    report.push(`NOT FOUND      ${s.year} ${s.artist} - ${s.title}`);
    continue;
  }
  if (hit.titleSim < 0.85 || hit.artistSim < 0.85) {
    report.push(`WEAK MATCH     ${s.artist} - ${s.title}  =>  ${hit.c.artist} - ${hit.c.title}`);
  }
  const album = await deezer(`/album/${hit.c.albumId}`);
  const albumYear = Number(String(album?.release_date ?? "").slice(0, 4));
  if (albumYear > 1900 && albumYear < s.year) {
    report.push(`EARLIER ON DZ  ${s.year} ${s.artist} - ${s.title}: Deezer album "${album.title}" is ${albumYear}`);
  }
  songs.push({ id: "", year: s.year, artist: s.artist, title: s.title, genres: s.genres, deezerId: hit.c.id });
  if (n % 50 === 0) console.log(`${n}/${drafts.length}`);
}

// Stable ids
songs.sort((a, b) => a.year - b.year || a.artist.localeCompare(b.artist));
songs.forEach((s, i) => (s.id = `s${i + 1}`));
const ids = new Set<number>();
for (const s of songs) {
  if (ids.has(s.deezerId)) report.push(`DUPLICATE DZ   ${s.artist} - ${s.title} shares Deezer id ${s.deezerId}`);
  ids.add(s.deezerId);
}

writeFileSync(OUT, JSON.stringify(songs, null, 0).replace(/},{/g, "},\n{"));
writeFileSync(REPORT, report.sort().join("\n") + "\n");
console.log(`Wrote ${songs.length} songs; ${report.length} report lines in data/resolve-report.txt`);

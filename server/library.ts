import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Song } from "../shared/songs.ts";
import type { Settings } from "../shared/types.ts";

export const SONGS: Song[] = JSON.parse(readFileSync(join(import.meta.dirname, "..", "data", "songs.json"), "utf8"));
export const SONG_BY_ID = new Map(SONGS.map((s) => [s.id, s]));

export function filterSongs(settings: Settings): Song[] {
  return SONGS.filter(
    (s) =>
      (settings.genres.length === 0 || s.genres.some((g) => settings.genres.includes(g))) &&
      (settings.decades.length === 0 || settings.decades.includes(Math.floor(s.year / 10) * 10)),
  );
}

// ---------------- Deezer previews ----------------
// Preview URLs are signed and expire after ~15 minutes, so we fetch them right before playing.

interface Preview { url: string; cover?: string; fetchedAt: number }
const cache = new Map<number, Preview>();

export async function getPreview(deezerId: number): Promise<Preview | null> {
  const hit = cache.get(deezerId);
  if (hit && Date.now() - hit.fetchedAt < 8 * 60_000) return hit;
  try {
    const res = await fetch(`https://api.deezer.com/track/${deezerId}`, { signal: AbortSignal.timeout(6000) });
    const json: any = await res.json();
    if (!json?.preview) return null;
    const p: Preview = { url: json.preview, cover: json.album?.cover_medium, fetchedAt: Date.now() };
    cache.set(deezerId, p);
    if (cache.size > 2000) cache.delete(cache.keys().next().value!);
    return p;
  } catch {
    return null;
  }
}

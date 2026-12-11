import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isBonus, type Song } from "../shared/songs.ts";
import type { Settings } from "../shared/types.ts";

export const SONGS: Song[] = JSON.parse(readFileSync(join(import.meta.dirname, "..", "data", "songs.json"), "utf8"));
export const SONG_BY_ID = new Map(SONGS.map((s) => [s.id, s]));

/** Decade bucket used by the filter: 0 means "before 1950". */
export function decadeOf(year: number) {
  return year < 1950 ? 0 : Math.floor(year / 10) * 10;
}

export function filterSongs(settings: Settings): Song[] {
  const { genres, bonus, decades } = settings;
  const standardOn = !(settings.bonusOnly && bonus.length > 0);
  return SONGS.filter((s) => {
    if (decades.length > 0 && !decades.includes(decadeOf(s.year))) return false;
    // Bonus-pack songs are only in the deck when their pack is picked.
    if (s.genres.some(isBonus)) return s.genres.some((g) => bonus.includes(g));
    return standardOn && (genres.length === 0 || s.genres.some((g) => genres.includes(g)));
  });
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

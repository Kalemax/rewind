import { io } from "socket.io-client";

// When the site is hosted separately from the game server (e.g. the site on Vercel and the
// server on Render), VITE_SERVER_URL points at the server. Otherwise it's the same origin.
export const SERVER_URL: string | undefined = import.meta.env.VITE_SERVER_URL || undefined;
const opts = { transports: ["websocket", "polling"] };
export const socket = SERVER_URL ? io(SERVER_URL, opts) : io(opts);
if (import.meta.env.DEV) (window as unknown as { __socket: typeof socket }).__socket = socket;

export interface Session {
  code: string;
  token: string;
  playerId: string;
}

// sessionStorage (per tab) so a refresh rejoins, while two tabs can be two different players.
const KEY = "rewind:session";

export function loadSession(): Session | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
}

export function saveSession(s: Session | null) {
  if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
  else sessionStorage.removeItem(KEY);
}

export const emit = (event: string, ...args: unknown[]) => socket.emit(event, ...args);

import { io } from "socket.io-client";

export const socket = io({ transports: ["websocket", "polling"] });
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

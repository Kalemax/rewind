import express from "express";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { Server, type Socket } from "socket.io";
import { Room } from "./room.ts";
import { SONGS } from "./library.ts";
import type { JoinResult, Settings, TeamIndex } from "../shared/types.ts";

// `--port=N` (used by `npm run dev`) wins over $PORT, which hosts like Render set.
const portArg = process.argv.find((a) => a.startsWith("--port="))?.split("=")[1];
const PORT = Number(portArg ?? process.env.PORT ?? 3001);
const app = express();
const http = createServer(app);
// The website may be hosted elsewhere (e.g. Vercel). SITE_URL is that site's address: visitors
// to this server's own URL are redirected there, and only that site may connect.
// CLIENT_ORIGINS (comma-separated) overrides who may connect; with neither set, any site may.
const SITE_URL = (process.env.SITE_URL ?? "").trim().replace(/\/$/, "");
const allowedOrigins = (process.env.CLIENT_ORIGINS ?? SITE_URL).split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
const io = new Server(http, { cors: { origin: allowedOrigins.length ? allowedOrigins : true } });

const rooms = new Map<string, Room>();

function newCode(): string {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // no I/O to avoid confusion
  for (;;) {
    const code = Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join("");
    if (!rooms.has(code)) return code;
  }
}

function broadcast(room: Room) {
  io.to(room.code).emit("state", room.publicState());
}

// Clean up rooms nobody has touched for a while.
setInterval(() => {
  for (const [code, room] of rooms) {
    const idle = Date.now() - room.lastActivity;
    if ((room.isEmpty() && idle > 10 * 60_000) || idle > 6 * 60 * 60_000) {
      room.dispose();
      rooms.delete(code);
    }
  }
}, 60_000);

interface Ctx { room: Room; playerId: string }

io.on("connection", (socket: Socket) => {
  const ctx = (): Ctx | null => {
    const { code, playerId } = socket.data as { code?: string; playerId?: string };
    const room = code ? rooms.get(code) : undefined;
    return room && playerId && room.player(playerId) ? { room, playerId } : null;
  };

  const enter = (room: Room, playerId: string, token: string): JoinResult => {
    const prev = ctx();
    if (prev && prev.room !== room) prev.room.disconnect(socket.id);
    socket.data = { code: room.code, playerId };
    socket.join(room.code);
    broadcast(room);
    return { ok: true, code: room.code, playerId, token };
  };

  // Payload: a name (versus game), or { name, mode } for a solo game.
  socket.on("room:create", (payload: string | { name: string; mode?: string }, ack: (r: JoinResult) => void) => {
    const name = typeof payload === "string" ? payload : payload?.name;
    const mode = typeof payload === "object" && payload?.mode === "solo" ? "solo" : "versus";
    const room = new Room(newCode(), broadcast, mode);
    rooms.set(room.code, room);
    const p = room.addPlayer(String(name ?? ""), socket.id);
    ack?.(enter(room, p.id, p.token));
  });

  socket.on("room:join", (payload: { code: string; name: string; token?: string }, ack: (r: JoinResult) => void) => {
    const code = String(payload?.code ?? "").trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return ack?.({ ok: false, error: `No room with code ${code}.` });
    if (payload.token) {
      const p = room.reconnect(payload.token, socket.id);
      if (p) return ack?.(enter(room, p.id, p.token));
      if (!payload.name) return ack?.({ ok: false, error: "Your seat in that game has expired." });
    }
    if (room.phase !== "lobby" && !payload.name) return ack?.({ ok: false, error: "That game has already started." });
    const p = room.addPlayer(String(payload.name ?? ""), socket.id);
    ack?.(enter(room, p.id, p.token));
  });

  // Every in-room action: call the Room method; a returned string is an error for this player only.
  const action = <A extends unknown[]>(event: string, fn: (c: Ctx, ...args: A) => unknown) => {
    socket.on(event, async (...args: A) => {
      const c = ctx();
      if (!c) return socket.emit("toast", "You're not in a room anymore. Please rejoin.");
      try {
        const err = await fn(c, ...args);
        if (typeof err === "string") socket.emit("toast", err);
      } catch (e) {
        console.error(event, e);
        socket.emit("toast", "Something went wrong.");
      }
    });
  };

  action("room:leave", ({ room, playerId }) => {
    room.leave(playerId);
    socket.leave(room.code);
    socket.data = {};
  });
  action("team:set", ({ room, playerId }, team: TeamIndex | null) => room.setTeam(playerId, team === 0 || team === 1 ? team : null));
  action("team:rename", ({ room, playerId }, team: TeamIndex, name: string) => room.renameTeam(playerId, team === 1 ? 1 : 0, String(name ?? "")));
  action("settings:update", ({ room, playerId }, patch: Partial<Settings>) => room.updateSettings(playerId, patch ?? {}));
  action("game:start", ({ room, playerId }) => room.start(playerId));
  action("game:lobby", ({ room, playerId }) => room.backToLobby(playerId));
  action("turn:play", ({ room, playerId }) => room.play(playerId));
  action("turn:replace", ({ room, playerId }, playId: number) => room.replaceSong(playerId, Number(playId)));
  action("turn:move", ({ room, playerId }, index: number | null) => room.move(playerId, index === null ? null : Number(index)));
  action("turn:confirm", ({ room, playerId }, index: number, title: string, artist: string) =>
    room.confirm(playerId, Number(index), String(title ?? ""), String(artist ?? "")));
  action("turn:buy", ({ room, playerId }) => room.buyCard(playerId));
  action("steal:confirm", ({ room, playerId }, index: number) => room.commitSteal(playerId, Number(index)));
  action("steal:pass", ({ room, playerId }) => room.passSteal(playerId));
  action("turn:next", ({ room, playerId }) => room.next(playerId));
  if (process.env.REWIND_DEBUG === "1" || process.argv.includes("--debug")) {
    // Test-only hook used by scripts/smoke-test.ts.
    action("debug:tokens", ({ room }, team: TeamIndex, n: number) => {
      room.teams[team === 1 ? 1 : 0].tokens = Number(n);
      room.touch();
    });
  }

  socket.on("disconnect", () => {
    const c = ctx();
    if (c) c.room.disconnect(socket.id);
  });
});

app.get("/healthz", (_req, res) => {
  res.json({ ok: true, rooms: rooms.size, songs: SONGS.length });
});

// With SITE_URL set, the website lives elsewhere: send browsers there, keeping the path and
// ?room= code so invite links to this URL still work. Otherwise serve the built client here.
const dist = join(import.meta.dirname, "..", "dist");
if (SITE_URL) {
  app.get(/^(?!\/socket\.io).*/, (req, res) => res.redirect(302, SITE_URL + req.originalUrl));
} else if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/socket\.io).*/, (_req, res) => res.sendFile(join(dist, "index.html")));
}

http.listen(PORT, () => {
  console.log(`Rewind server on http://localhost:${PORT} with ${SONGS.length} songs`);
});

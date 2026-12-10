import { useCallback, useEffect, useRef, useState } from "react";
import type { JoinResult, RoomState } from "../../shared/types.ts";
import { emit, loadSession, saveSession, socket, type Session } from "./socket.ts";
import { Home } from "./components/Home.tsx";
import { Lobby } from "./components/Lobby.tsx";
import { Game } from "./components/Game.tsx";

export interface Toast { id: number; text: string }

export function App() {
  const [state, setState] = useState<RoomState | null>(null);
  const [session, setSession] = useState<Session | null>(loadSession);
  const [connected, setConnected] = useState(socket.connected);
  const [everConnected, setEverConnected] = useState(socket.connected);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const clockOffset = useRef(0);

  const toast = useCallback((text: string) => {
    const id = Math.random();
    setToasts((t) => [...t, { id, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);

  useEffect(() => {
    const onState = (s: RoomState) => {
      clockOffset.current = s.serverNow - Date.now();
      setState(s);
    };
    const onConnect = () => {
      setConnected(true);
      setEverConnected(true);
      const s = loadSession();
      if (s) {
        socket.emit("room:join", { code: s.code, token: s.token, name: "" }, (r: JoinResult) => {
          if (!r.ok) {
            saveSession(null);
            setSession(null);
            setState(null);
            if (r.error) toast(r.error);
          }
        });
      }
    };
    const onDisconnect = () => setConnected(false);
    socket.on("state", onState);
    socket.on("toast", toast);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    if (socket.connected) onConnect();
    return () => {
      socket.off("state", onState);
      socket.off("toast", toast);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, [toast]);

  const onJoined = (r: JoinResult) => {
    if (!r.ok || !r.code || !r.token || !r.playerId) return toast(r.error ?? "Couldn't join.");
    const s = { code: r.code, token: r.token, playerId: r.playerId };
    saveSession(s);
    setSession(s);
    const url = new URL(location.href);
    url.searchParams.set("room", r.code);
    history.replaceState(null, "", url);
  };

  const leave = () => {
    emit("room:leave");
    saveSession(null);
    setSession(null);
    setState(null);
    const url = new URL(location.href);
    url.searchParams.delete("room");
    history.replaceState(null, "", url);
  };

  const inRoom = session && state && state.code === session.code;
  const me = inRoom ? state.players.find((p) => p.id === session.playerId) ?? null : null;

  return (
    <div className="app">
      {!connected && (
        <div className="offline-banner">
          {everConnected
            ? "Reconnecting to the server…"
            : "Connecting to the game server… If it was asleep, this can take up to a minute."}
        </div>
      )}
      {!inRoom || !me ? (
        <Home onJoined={onJoined} toast={toast} />
      ) : state.phase === "lobby" ? (
        <Lobby state={state} me={me} onLeave={leave} />
      ) : (
        <Game state={state} me={me} onLeave={leave} clockOffset={clockOffset} />
      )}
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className="toast">{t.text}</div>
        ))}
      </div>
    </div>
  );
}

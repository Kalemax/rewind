import { useState } from "react";
import type { JoinResult } from "../../../shared/types.ts";
import { socket } from "../socket.ts";
import { Logo } from "./Logo.tsx";
import { RulesSummary } from "./Rules.tsx";

export function Home({ onJoined, toast }: { onJoined: (r: JoinResult) => void; toast: (t: string) => void }) {
  const [name, setName] = useState(() => localStorage.getItem("rewind:name") ?? "");
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get("room")?.toUpperCase() ?? "");
  const [busy, setBusy] = useState(false);

  const ready = () => {
    const n = name.trim();
    if (!n) {
      toast("Enter your name first.");
      return null;
    }
    localStorage.setItem("rewind:name", n);
    return n;
  };

  const create = (mode: "versus" | "solo") => {
    const n = ready();
    if (!n) return;
    setBusy(true);
    socket.emit("room:create", { name: n, mode }, (r: JoinResult) => {
      setBusy(false);
      onJoined(r);
    });
  };

  const join = (e?: React.FormEvent) => {
    e?.preventDefault();
    const n = ready();
    if (!n) return;
    if (code.trim().length !== 4) return toast("Room codes are 4 letters.");
    setBusy(true);
    socket.emit("room:join", { code: code.trim().toUpperCase(), name: n }, (r: JoinResult) => {
      setBusy(false);
      onJoined(r);
    });
  };

  return (
    <div className="home">
      <Logo big />
      <p className="tagline">Hear the song. Guess the year. Build your timeline before your friends do.</p>

      <div className="panel home-panel">
        <label className="field">
          <span>Your name</span>
          <input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sam" autoFocus />
        </label>

        <button className="btn primary big" onClick={() => create("versus")} disabled={busy}>
          Create a game
        </button>
        <button className="btn big" onClick={() => create("solo")} disabled={busy}>
          Play solo
        </button>

        <div className="divider"><span>or join a friend</span></div>

        <form className="join-row" onSubmit={join}>
          <input
            className="code-input"
            value={code}
            maxLength={4}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))}
            placeholder="CODE"
            aria-label="Room code"
          />
          <button className="btn" type="submit" disabled={busy}>Join</button>
        </form>
      </div>

      <RulesSummary />
    </div>
  );
}

import { useState } from "react";
import { BONUS_GENRES, GENRES, STANDARD_GENRES, type GenreId } from "../../../shared/songs.ts";
import type { PublicPlayer, RoomState, TeamIndex } from "../../../shared/types.ts";
import { emit } from "../socket.ts";
import { Logo } from "./Logo.tsx";
import { RulesSummary } from "./Rules.tsx";

const DECADES = [0, 1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020];
const TARGETS = [5, 8, 10, 12, 15];
const STEAL_TIMES = [10, 20, 30, 45];

export function Lobby({ state, me, onLeave }: { state: RoomState; me: PublicPlayer; onLeave: () => void }) {
  const host = me.isHost;
  const s = state.settings;
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}/?room=${state.code}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: the link is visible anyway */
    }
  };

  const toggleGenre = (g: GenreId) =>
    emit("settings:update", { genres: s.genres.includes(g) ? s.genres.filter((x) => x !== g) : [...s.genres, g], bonusOnly: false });
  const toggleBonus = (g: GenreId) => {
    const bonus = s.bonus.includes(g) ? s.bonus.filter((x) => x !== g) : [...s.bonus, g];
    emit("settings:update", bonus.length ? { bonus } : { bonus, bonusOnly: false });
  };
  const standardOff = s.bonusOnly && s.bonus.length > 0;
  const toggleDecade = (d: number) =>
    emit("settings:update", { decades: s.decades.includes(d) ? s.decades.filter((x) => x !== d) : [...s.decades, d] });

  const teamSizes = [0, 1].map((t) => state.players.filter((p) => p.team === t).length);
  const spectators = state.players.filter((p) => p.team === null);
  const canStart = teamSizes[0] > 0 && teamSizes[1] > 0;
  const mode = teamSizes[0] === 1 && teamSizes[1] === 1 ? "1v1" : teamSizes[0] === 2 && teamSizes[1] === 2 ? "2v2" : `${teamSizes[0]}v${teamSizes[1]}`;

  return (
    <div className="lobby">
      <header className="topbar">
        <Logo />
        <button className="btn ghost small" onClick={onLeave}>Leave</button>
      </header>

      <section className="panel invite">
        <div>
          <div className="label">Room code</div>
          <div className="room-code">{state.code}</div>
        </div>
        <div className="invite-link">
          <code>{link}</code>
          <button className="btn small" onClick={copy}>{copied ? "Copied!" : "Copy invite link"}</button>
        </div>
      </section>

      <section className="teams">
        {([0, 1] as TeamIndex[]).map((t) => (
          <TeamColumn key={t} t={t} state={state} me={me} />
        ))}
      </section>

      {spectators.length > 0 && (
        <div className="spectators">
          Watching: {spectators.map((p) => p.name).join(", ")}{" "}
          {me.team !== null && (
            <button className="link" onClick={() => emit("team:set", null)}>Just watch instead</button>
          )}
        </div>
      )}

      <section className="panel settings">
        <h3>Game settings {!host && <span className="muted small">(host only)</span>}</h3>

        <div className="setting">
          <div className="label">Cards to win</div>
          <div className="chips">
            {TARGETS.map((n) => (
              <button key={n} className={`chip ${s.cardsToWin === n ? "on" : ""}`} disabled={!host} onClick={() => emit("settings:update", { cardsToWin: n })}>
                {n}
              </button>
            ))}
          </div>
        </div>

        <div className="setting">
          <div className="label">
            Genres <span className="muted small">{standardOff ? "· off (bonus packs only)" : s.genres.length === 0 ? "· all" : ""}</span>
          </div>
          <div className={`chips ${standardOff ? "dimmed" : ""}`}>
            <button className={`chip ${s.genres.length === 0 ? "on" : ""}`} disabled={!host} onClick={() => emit("settings:update", { genres: [], bonusOnly: false })}>All</button>
            {STANDARD_GENRES.map((g) => (
              <button key={g} className={`chip ${s.genres.includes(g) ? "on" : ""}`} disabled={!host} onClick={() => toggleGenre(g)}>
                {GENRES[g]}
              </button>
            ))}
          </div>
        </div>

        <div className="setting">
          <div className="label">
            Bonus packs <span className="muted small">· not part of “All”, added only when picked</span>
          </div>
          <div className="chips">
            {BONUS_GENRES.map((g) => (
              <button key={g} className={`chip bonus ${s.bonus.includes(g) ? "on" : ""}`} disabled={!host} onClick={() => toggleBonus(g)}>
                {GENRES[g]}
              </button>
            ))}
            {s.bonus.length > 0 && (
              <button className={`chip ${s.bonusOnly ? "on" : ""}`} disabled={!host} onClick={() => emit("settings:update", { bonusOnly: !s.bonusOnly })}>
                Only bonus packs
              </button>
            )}
          </div>
        </div>

        <div className="setting">
          <div className="label">Decades <span className="muted small">{s.decades.length === 0 ? "· all" : ""}</span></div>
          <div className="chips">
            <button className={`chip ${s.decades.length === 0 ? "on" : ""}`} disabled={!host} onClick={() => emit("settings:update", { decades: [] })}>All</button>
            {DECADES.map((d) => (
              <button key={d} className={`chip ${s.decades.includes(d) ? "on" : ""}`} disabled={!host} onClick={() => toggleDecade(d)}>
                {d === 0 ? "Before 1950" : `${String(d).slice(2)}s`}
              </button>
            ))}
          </div>
        </div>

        <div className="setting">
          <div className="label">Time to decide on a steal</div>
          <div className="chips">
            {STEAL_TIMES.map((n) => (
              <button key={n} className={`chip ${s.stealSeconds === n ? "on" : ""}`} disabled={!host} onClick={() => emit("settings:update", { stealSeconds: n })}>
                {n}s
              </button>
            ))}
          </div>
        </div>

        <div className={`pool ${state.poolSize < s.cardsToWin * 2 + 20 ? "warn" : ""}`}>
          {state.poolSize} songs in the deck with these filters
        </div>
      </section>

      <div className="start-row">
        {host ? (
          <button className="btn primary big" disabled={!canStart} onClick={() => emit("game:start")}>
            {canStart ? `Start ${mode} game` : "Waiting for both teams…"}
          </button>
        ) : (
          <div className="muted">Waiting for the host to start the game…</div>
        )}
      </div>

      <RulesSummary />
    </div>
  );
}

function TeamColumn({ t, state, me }: { t: TeamIndex; state: RoomState; me: PublicPlayer }) {
  const team = state.teams[t];
  const players = state.players.filter((p) => p.team === t);
  const mine = me.team === t;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(team.name);

  return (
    <div className={`panel team-col team-${t} ${mine ? "mine" : ""}`}>
      {editing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            emit("team:rename", t, name);
            setEditing(false);
          }}
        >
          <input className="team-name-input" value={name} maxLength={24} autoFocus onChange={(e) => setName(e.target.value)} onBlur={() => { emit("team:rename", t, name); setEditing(false); }} />
        </form>
      ) : (
        <h3 className="team-name">
          {team.name}
          {(mine || me.isHost) && (
            <button className="link small" onClick={() => { setName(team.name); setEditing(true); }} aria-label="Rename team">✎</button>
          )}
        </h3>
      )}
      <ul className="player-list">
        {players.map((p) => (
          <li key={p.id}>
            <span className={`dot ${p.connected ? "on" : ""}`} />
            {p.name}
            {p.id === me.id && <span className="you">you</span>}
            {p.isHost && <span className="host">host</span>}
          </li>
        ))}
        {Array.from({ length: 2 - players.length }, (_, i) => (
          <li key={`empty${i}`} className="empty">Open seat</li>
        ))}
      </ul>
      {!mine && players.length < 2 && (
        <button className="btn small" onClick={() => emit("team:set", t)}>Join {team.name}</button>
      )}
    </div>
  );
}

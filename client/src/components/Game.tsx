import { useEffect, useState } from "react";
import { BUY_COST, type PublicPlayer, type RoomState, type TeamIndex } from "../../../shared/types.ts";
import { emit } from "../socket.ts";
import { startDrag } from "../drag.ts";
import { Logo } from "./Logo.tsx";
import { RulesSummary } from "./Rules.tsx";
import { AudioPlayer, PlayIcon } from "./AudioPlayer.tsx";
import { MysteryCard, SongCard, Timeline, TokenIcon, Tokens } from "./Timeline.tsx";

interface Props {
  state: RoomState;
  me: PublicPlayer;
  onLeave: () => void;
  clockOffset: React.RefObject<number>;
}

export function Game({ state: raw, me, onLeave, clockOffset }: Props) {
  // Solo: the one team is shown as the player ("You" for the player themself).
  const solo = raw.mode === "solo";
  const soloPlayer = raw.players.find((p) => p.team === 0);
  const state: RoomState = solo
    ? { ...raw, teams: [{ ...raw.teams[0], name: me.team === 0 ? "You" : (soloPlayer?.name ?? "Player") }, raw.teams[1]] }
    : raw;
  const { phase, activeTeam, current, steal, reveal, teams, settings } = state;
  const myTeam = me.team;
  const bottom: TeamIndex = myTeam ?? 0;
  const top: TeamIndex = bottom === 0 ? 1 : 0;
  const other: TeamIndex = activeTeam === 0 ? 1 : 0;

  const myTurn = myTeam === activeTeam;
  const canPlace = phase === "placing" && myTurn;
  const canSteal = phase === "steal" && !!steal && myTeam === steal.byTeam && !steal.committed;
  const placedIndex = current?.placedIndex ?? null;

  // Guess fields reset for every new song.
  const [guessTitle, setGuessTitle] = useState("");
  const [guessArtist, setGuessArtist] = useState("");
  useEffect(() => {
    setGuessTitle("");
    setGuessArtist("");
  }, [current?.playId]);

  // Keyboard: ← → to move the card, Enter to confirm.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      const len = teams[activeTeam].timeline.length;
      if (canPlace) {
        if (e.key === "ArrowLeft") emit("turn:move", Math.max(0, (placedIndex ?? len) - 1));
        if (e.key === "ArrowRight") emit("turn:move", Math.min(len, (placedIndex ?? -1) + 1));
        if (e.key === "Enter" && placedIndex !== null) emit("turn:confirm", placedIndex, guessTitle, guessArtist);
      }
      if (phase === "ready" && myTurn && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        emit("turn:play");
      }
      if (phase === "reveal" && myTeam !== null && e.key === "Enter") emit("turn:next");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canPlace, placedIndex, guessTitle, guessArtist, phase, myTurn, myTeam, activeTeam, teams]);

  const onPick = (gap: number) => {
    if (canPlace) emit("turn:move", gap);
    else if (canSteal) emit("turn:move", gap);
  };

  const timelineFor = (t: TeamIndex, compact: boolean) => {
    const isActive = t === activeTeam && (phase === "placing" || phase === "steal" || phase === "ready");
    const showPending = t === activeTeam && (phase === "placing" || phase === "steal") && placedIndex !== null;
    const interact = t === activeTeam ? (canPlace ? "place" : canSteal ? "steal" : null) : null;
    const players = state.players.filter((p) => p.team === t);
    return (
      <Timeline
        id={`tl${t}`}
        team={teams[t]}
        teamIndex={t}
        compact={compact}
        active={isActive}
        pendingIndex={showPending ? placedIndex : null}
        stealIndex={t === activeTeam && phase === "steal" ? steal?.index ?? null : null}
        interact={interact}
        onPick={onPick}
        highlightSongId={reveal?.cardTo === t ? reveal.card.songId : undefined}
        label={
          <div className="tl-header">
            <div className="tl-team">
              <span className="tl-name">{solo ? (me.team === 0 ? "Your timeline" : `${teams[t].name}'s timeline`) : teams[t].name}</span>
              {!solo && <span className="tl-players">
                {players.map((p) => (
                  <span key={p.id} className={`pl ${p.connected ? "" : "away"}`}>
                    {p.name}
                    {p.id === me.id ? " (you)" : ""}
                  </span>
                ))}
              </span>}
              {t === activeTeam && phase !== "over" && <span className="turn-pill">{t === myTeam ? "your turn" : "their turn"}</span>}
            </div>
            <div className="tl-stats">
              {solo && (
                <span className="mistakes" title="Wrong placements">
                  <b>{teams[t].mistakes}</b> {teams[t].mistakes === 1 ? "mistake" : "mistakes"}
                </span>
              )}
              <Tokens count={teams[t].tokens} />
              <span className="score">
                <b>{teams[t].timeline.length}</b>/{state.target}
              </span>
            </div>
          </div>
        }
      />
    );
  };

  return (
    <div className={`game phase-${phase} ${solo ? "solo" : ""}`}>
      <header className="topbar">
        <Logo />
        <div className="topbar-mid">
          <span className="muted">Room</span> <b>{state.code}</b>
          <span className="sep">·</span>
          <span className="muted">Turn</span> <b>{state.turn}</b>

        </div>
        <div className="topbar-right">
          {state.target > settings.cardsToWin && <span className="overtime-pill">Overtime · first to {state.target}</span>}
          <details className="menu">
            <summary className="btn ghost small">Menu</summary>
            <div className="menu-pop panel">
              <RulesSummary open />
              {me.isHost && <button className="btn small" onClick={() => emit("game:lobby")}>End game &amp; return to lobby</button>}
              <button className="btn ghost small" onClick={onLeave}>Leave room</button>
            </div>
          </details>
        </div>
      </header>

      {!solo && <section className="board-top">{timelineFor(top, myTeam !== null)}</section>}

      <section className="stage">
        {state.redemption !== null && (phase === "ready" || phase === "placing" || phase === "steal") && (
          <RedemptionBanner state={state} me={me} />
        )}
        <Stage
          state={state}
          me={me}
          myTurn={myTurn}
          canPlace={canPlace}
          canSteal={canSteal}
          other={other}
          guessTitle={guessTitle}
          guessArtist={guessArtist}
          setGuessTitle={setGuessTitle}
          setGuessArtist={setGuessArtist}
          clockOffset={clockOffset}
        />
      </section>

      <section className="board-bottom">{timelineFor(bottom, false)}</section>
    </div>
  );
}

interface StageProps {
  state: RoomState;
  me: PublicPlayer;
  myTurn: boolean;
  canPlace: boolean;
  canSteal: boolean;
  other: TeamIndex;
  guessTitle: string;
  guessArtist: string;
  setGuessTitle: (s: string) => void;
  setGuessArtist: (s: string) => void;
  clockOffset: React.RefObject<number>;
}

function Stage(p: StageProps) {
  const { state, me, myTurn, canPlace, canSteal, other } = p;
  const { phase, activeTeam, current, steal, reveal, teams } = state;
  const activeName = teams[activeTeam].name;
  const otherName = teams[other].name;
  const placedIndex = current?.placedIndex ?? null;

  if (phase === "over") return <GameOver state={state} me={me} />;

  if (phase === "ready") {
    return (
      <div className="stage-inner">
        {myTurn ? (
          <>
            <button className="deck" onClick={() => emit("turn:play")} aria-label="Play the next song">
              <span className="deck-stack" />
              <span className="deck-stack" />
              <span className="deck-top">
                <span className="deck-play"><PlayIcon /></span>
              </span>
            </button>
            <div className="stage-msg">Your turn! Play the next song.</div>
          </>
        ) : (
          <>
            <div className="deck idle">
              <span className="deck-stack" />
              <span className="deck-stack" />
              <span className="deck-top"><span className="deck-play"><PlayIcon /></span></span>
            </div>
            <div className="stage-msg">Waiting for <b>{activeName}</b> to play a song…</div>
          </>
        )}
      </div>
    );
  }

  const audio = current?.audioUrl ? (
    <AudioPlayer playId={current.playId} url={current.audioUrl} onBroken={myTurn && phase === "placing" ? () => emit("turn:replace", current.playId) : undefined} />
  ) : null;

  if (phase === "placing") {
    return (
      <div className="stage-inner">
        <div className="stage-row">
          {audio}
          {canPlace && placedIndex === null && (
            <div className="drag-source">
              <MysteryCard draggable onPointerDown={(e) => startDrag(e, `tl${activeTeam}`, (g) => emit("turn:move", g))} />
            </div>
          )}
          {canPlace && (
            <div className="place-panel">
              <div className="hint">
                {placedIndex === null
                  ? "Drag the card into your timeline, or tap a gap."
                  : "Drag the card or tap another gap to move it. Arrow keys work too."}
              </div>
              <form
                className="guess"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (placedIndex !== null) emit("turn:confirm", placedIndex, p.guessTitle, p.guessArtist);
                }}
              >
                <div className="guess-label">Name it for a token (optional)</div>
                <input placeholder="Song title" value={p.guessTitle} onChange={(e) => p.setGuessTitle(e.target.value)} autoComplete="off" />
                <input placeholder="Artist" value={p.guessArtist} onChange={(e) => p.setGuessArtist(e.target.value)} autoComplete="off" />
                <button className="btn primary" type="submit" disabled={placedIndex === null}>
                  {placedIndex === null ? "Place the card first" : "Confirm placement"}
                </button>
              </form>
              {teams[activeTeam].tokens >= BUY_COST && (
                <button className="btn ghost buy" onClick={() => emit("turn:buy")} title="Skip the guess: the card goes straight into the right spot">
                  Use {BUY_COST} tokens: place it for me
                </button>
              )}
            </div>
          )}
          {!canPlace && (
            <div className="place-panel">
              <div className="stage-msg">
                <b>{activeName}</b> is placing the card…
              </div>
              {me.team === other && (
                <div className="hint">
                  {teams[other].tokens > 0 ? (
                    <>Get ready: once they confirm, you can spend a token to steal it.</>
                  ) : (
                    <>Name the song and artist on your own turns to earn tokens for stealing.</>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (phase === "steal" && steal) {
    return (
      <div className="stage-inner">
        <div className="stage-row">
          {audio}
          <div className="place-panel steal-panel">
            <Countdown deadline={steal.deadline} total={state.settings.stealSeconds} offset={p.clockOffset} />
            {canSteal ? (
              <>
                <div className="stage-msg">
                  <b>{activeName}</b> locked in their spot. Think they're wrong?
                </div>
                {steal.index === null ? (
                  <div className="drag-source">
                    <div
                      className="steal-token big draggable"
                      onPointerDown={(e) => startDrag(e, `tl${activeTeam}`, (g) => emit("turn:move", g))}
                    >
                      <TokenIcon />
                    </div>
                    <div className="hint">Drag your token onto their timeline, or tap a gap.</div>
                  </div>
                ) : (
                  <div className="hint">Tap another gap to move your token.</div>
                )}
                <div className="btn-row">
                  <button className="btn primary" disabled={steal.index === null} onClick={() => emit("steal:confirm", steal.index)}>
                    Steal! (1 token)
                  </button>
                  <button className="btn ghost" onClick={() => emit("steal:pass")}>Pass</button>
                </div>
              </>
            ) : (
              <div className="stage-msg">
                {me.team === activeTeam ? "Locked in! " : ""}
                Waiting to see if <b>{otherName}</b> wants to steal…
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (phase === "reveal" && reveal) {
    const activeT = teams[reveal.activeTeam].name;
    return (
      <div className="stage-inner">
        <div className="stage-row">
          {audio}
          <div className="reveal-card">
            {reveal.card.cover && <img src={reveal.card.cover} alt="" className="cover" />}
            <SongCard card={reveal.card} />
          </div>
          <div className="place-panel reveal-panel">
            <div className={`verdict ${reveal.activeCorrect ? "good" : "bad"}`}>
              {reveal.bought
                ? `${activeT} spent ${BUY_COST} tokens to get the card for free.`
                : reveal.activeCorrect
                  ? `${activeT} got it right!`
                  : `${activeT} missed. It's from ${reveal.card.year}.`}
            </div>
            {(reveal.guessTitle || reveal.guessArtist) && (
              <div className="guess-result">
                Guessed “{reveal.guessTitle || "-"}” by {reveal.guessArtist || "-"}:{" "}
                <span className={reveal.titleCorrect ? "good" : "bad"}>title {reveal.titleCorrect ? "✓" : "✗"}</span>{" "}
                <span className={reveal.artistCorrect ? "good" : "bad"}>artist {reveal.artistCorrect ? "✓" : "✗"}</span>
                {reveal.tokenEarned && <span className="good"> · +1 token</span>}
                {reveal.titleCorrect && reveal.artistCorrect && !reveal.tokenEarned && <span className="muted"> · already at 5 tokens</span>}
              </div>
            )}
            {reveal.steal && (
              <div className={`verdict small ${reveal.steal.correct ? "good" : "bad"}`}>
                {reveal.steal.correct
                  ? `Stolen! ${teams[reveal.steal.team].name} takes the card.`
                  : `${teams[reveal.steal.team].name}'s steal failed and the token is lost.`}
              </div>
            )}
            {!reveal.activeCorrect && !reveal.steal?.correct && <div className="muted">The card is discarded.</div>}
            {reveal.overtimeTo !== null && (
              <div className="verdict small overtime">
                Tied at {reveal.overtimeTo - 1} after equal turns! Overtime: first to {reveal.overtimeTo} cards.
              </div>
            )}
            {state.winner === null && state.redemption !== null && (
              <div className="verdict small overtime">
                {teams[state.redemption === 0 ? 1 : 0].name} reached {state.target} cards, but {teams[state.redemption].name} gets an equal number of turns to tie it up.
              </div>
            )}
            {me.team !== null && (
              <button className="btn primary" onClick={() => emit("turn:next")}>
                {state.winner !== null ? (state.mode === "solo" ? "See your result" : "See the winner") : state.mode === "solo" ? "Next song" : "Next turn"}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return null;
}

/** Shown while the trailing team still has a chance to tie the game before the round ends. */
function RedemptionBanner({ state, me }: { state: RoomState; me: PublicPlayer }) {
  const trailing = state.redemption!;
  const leader: TeamIndex = trailing === 0 ? 1 : 0;
  const { teams } = state;
  const mine = me.team === trailing;
  const theirTurn = state.activeTeam === trailing;
  return (
    <div className="redemption-banner">
      <b>{mine ? "Redemption round!" : "Last turn of the round"}</b>{" "}
      {teams[leader].name} has {teams[leader].timeline.length} cards.{" "}
      {theirTurn
        ? `${mine ? "Get" : `${teams[trailing].name} needs`} this card right to tie it up and force overtime.`
        : `${mine ? "Steal" : `${teams[trailing].name} must steal`} this card to tie it up and force overtime.`}
    </div>
  );
}

function Countdown({ deadline, total, offset }: { deadline: number; total: number; offset: React.RefObject<number> }) {
  const [now, setNow] = useState(() => Date.now() + (offset.current ?? 0));
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() + (offset.current ?? 0)), 100);
    return () => clearInterval(id);
  }, [offset]);
  const left = Math.max(0, deadline - now);
  return (
    <div className="countdown">
      <div className="countdown-bar" style={{ width: `${(left / (total * 1000)) * 100}%` }} />
      <span>{Math.ceil(left / 1000)}s to steal</span>
    </div>
  );
}

function soloBestKey(s: RoomState["settings"]) {
  const deck = s.pack ?? ([...s.genres].sort().join("+") || "all");
  // The trailing ":all" is from when decades could be filtered; kept so earlier bests still count.
  return `rewind:solo-best:${s.cardsToWin}:${deck}:all`;
}

function SoloOver({ state, me }: { state: RoomState; me: PublicPlayer }) {
  const team = state.teams[0];
  const mine = me.team === 0;
  // Personal best (fewest mistakes) for this target and deck, kept in this browser.
  const [best] = useState(() => {
    if (!mine) return null;
    const key = soloBestKey(state.settings);
    const prev = localStorage.getItem(key);
    const prevBest = prev === null ? null : Number(prev);
    const isNew = prevBest === null || team.mistakes < prevBest;
    if (isNew) localStorage.setItem(key, String(team.mistakes));
    return { prevBest, isNew };
  });
  const m = team.mistakes;
  return (
    <div className="stage-inner game-over">
      <div className="trophy">{m === 0 ? "🏆" : "🎶"}</div>
      <h2>{m === 0 ? "Flawless!" : "Timeline complete!"}</h2>
      <div className="solo-result">
        {mine ? "You" : team.name} built a timeline of <b>{team.timeline.length}</b> cards with <b>{m}</b> {m === 1 ? "mistake" : "mistakes"}.
      </div>
      {best && (
        <div className={best.isNew && best.prevBest !== null ? "good" : "muted"}>
          {best.prevBest === null
            ? "That's your first score with these settings."
            : best.isNew
              ? `New personal best! (was ${best.prevBest})`
              : `Your best with these settings: ${best.prevBest} ${best.prevBest === 1 ? "mistake" : "mistakes"}.`}
        </div>
      )}
      {me.isHost ? (
        <div className="btn-row">
          <button className="btn primary" onClick={() => emit("game:start")}>Play again</button>
          <button className="btn ghost" onClick={() => emit("game:lobby")}>Back to lobby</button>
        </div>
      ) : (
        <div className="muted">Waiting for the next game…</div>
      )}
    </div>
  );
}

function GameOver({ state, me }: { state: RoomState; me: PublicPlayer }) {
  if (state.mode === "solo") return <SoloOver state={state} me={me} />;
  const w = state.winner;
  const won = w !== null && me.team === w;
  return (
    <div className="stage-inner game-over">
      <div className="trophy">{won ? "🏆" : "🎶"}</div>
      <h2>{w !== null ? `${state.teams[w].name} wins!` : "Game over"}</h2>
      <div className="muted">
        {state.teams[0].name} {state.teams[0].timeline.length} · {state.teams[1].name} {state.teams[1].timeline.length}
      </div>
      {me.isHost ? (
        <div className="btn-row">
          <button className="btn primary" onClick={() => emit("game:start")}>Play again</button>
          <button className="btn ghost" onClick={() => emit("game:lobby")}>Back to lobby</button>
        </div>
      ) : (
        <div className="muted">Waiting for the host to start a rematch…</div>
      )}
    </div>
  );
}

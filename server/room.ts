import { randomBytes, randomUUID } from "node:crypto";
import { BONUS_GENRES, STANDARD_GENRES, type GenreId, type Song } from "../shared/songs.ts";
import { artistMatches, titleMatches } from "../shared/match.ts";
import {
  BUY_COST,
  MAX_TOKENS,
  START_TOKENS,
  type Card,
  type Phase,
  type RevealState,
  type RoomState,
  type Settings,
  type StealState,
  type TeamIndex,
  type TeamState,
  type CurrentTurn,
  type Mode,
} from "../shared/types.ts";
import { filterSongs, getPreview } from "./library.ts";

export interface Player {
  id: string;
  token: string; // private: lets a player rejoin after a refresh
  name: string;
  team: TeamIndex | null;
  socketId: string | null;
  joinedAt: number;
}

const MAX_TEAM_SIZE = 2;

/** Is `year` a correct fit for gap `index` (0 = before the first card) in a sorted timeline? */
export function fits(timeline: Card[], index: number, year: number): boolean {
  if (index < 0 || index > timeline.length) return false;
  const left = timeline[index - 1];
  const right = timeline[index];
  return (!left || left.year <= year) && (!right || year <= right.year);
}

function insertSorted(timeline: Card[], card: Card) {
  let i = 0;
  while (i < timeline.length && timeline[i].year <= card.year) i++;
  timeline.splice(i, 0, card);
}

function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export interface TurnEnd {
  winner: TeamIndex | null;
  target: number;
  /** The round ended in a tie at or above the target, so the target went up. */
  overtime: boolean;
  /** The team that is one card behind and still gets a chance to tie before the round ends. */
  redemption: TeamIndex | null;
}

/**
 * Decides what happens after a turn. Both teams always get the same number of turns: the game is
 * only decided at the end of a round (after the team that went second has played), unless the
 * trailing team can no longer catch up in the turn that is left (one turn moves at most one card).
 * A tie at or above the target means overtime: one more card is needed to win.
 */
export function decideTurnEnd(counts: [number, number], target: number, playedTeam: TeamIndex, startTeam: TeamIndex): TurnEnd {
  const [a, b] = counts;
  const high = Math.max(a, b);
  const leader: TeamIndex | null = a > b ? 0 : b > a ? 1 : null;
  const none = { winner: null, target, overtime: false, redemption: null };
  if (high < target) return none;
  if (playedTeam !== startTeam) {
    // The round is complete and both teams have played the same number of turns.
    if (leader !== null) return { ...none, winner: leader };
    return { ...none, target: high + 1, overtime: true };
  }
  // Mid-round: the team that went second still has its turn.
  if (leader !== null && Math.abs(a - b) >= 2) return { ...none, winner: leader };
  const trailing: TeamIndex | null = leader === null ? null : leader === 0 ? 1 : 0;
  return { ...none, redemption: trailing };
}

function toCard(song: Song, cover?: string): Card {
  return { songId: song.id, year: song.year, title: song.title, artist: song.artist, cover };
}

export class Room {
  code: string;
  players: Player[] = [];
  hostId = "";
  phase: Phase = "lobby";
  settings: Settings = { cardsToWin: 10, genres: [], pack: null, decades: [], stealSeconds: 20 };
  teams: [TeamState, TeamState] = [this.blankTeam(0), this.blankTeam(1)];
  activeTeam: TeamIndex = 0;
  turn = 0;
  current: (CurrentTurn & { song: Song; cover?: string }) | null = null;
  steal: StealState | null = null;
  reveal: RevealState | null = null;
  winner: TeamIndex | null = null;
  target = 10;
  startTeam: TeamIndex = 0;
  redemption: TeamIndex | null = null;
  lastActivity = Date.now();

  private deck: Song[] = [];
  private used = new Set<string>();
  private playCounter = 0;
  private stealTimer: NodeJS.Timeout | null = null;
  private busy = false; // guards async song loading

  constructor(
    code: string,
    private onChange: (room: Room) => void,
    readonly mode: Mode = "versus",
  ) {
    this.code = code;
  }

  private blankTeam(i: number): TeamState {
    return { name: i === 0 ? "Team Sunset" : "Team Midnight", tokens: START_TOKENS, timeline: [], mistakes: 0 };
  }

  // ---------------------------------------------------------------- players

  addPlayer(name: string, socketId: string): Player {
    const p: Player = {
      id: randomUUID().slice(0, 8),
      token: randomBytes(16).toString("hex"),
      name: name.trim().slice(0, 20) || "Player",
      team: null,
      socketId,
      joinedAt: Date.now(),
    };
    if (this.mode === "solo") {
      // Solo: the first player plays, anyone else who joins just watches.
      if (this.teamPlayers(0).length === 0) p.team = 0;
    } else if (this.phase === "lobby") {
      // Auto-assign to the emptier team while in the lobby.
      const sizes = [0, 1].map((t) => this.teamPlayers(t as TeamIndex).length);
      const t: TeamIndex = sizes[1] < sizes[0] ? 1 : 0;
      if (sizes[t] < MAX_TEAM_SIZE) p.team = t;
    }
    this.players.push(p);
    if (!this.hostId) this.hostId = p.id;
    this.touch();
    return p;
  }

  reconnect(token: string, socketId: string): Player | null {
    const p = this.players.find((x) => x.token === token);
    if (!p) return null;
    p.socketId = socketId;
    this.touch();
    return p;
  }

  disconnect(socketId: string) {
    const p = this.players.find((x) => x.socketId === socketId);
    if (!p) return;
    p.socketId = null;
    if (this.phase === "lobby") {
      // In the lobby, people who don't come back within 20s (e.g. after a refresh) are removed.
      setTimeout(() => {
        if (!p.socketId && this.phase === "lobby" && this.players.includes(p)) this.leave(p.id);
      }, 20_000);
    }
    if (this.hostId === p.id) {
      const next = this.players.find((x) => x.socketId);
      if (next) this.hostId = next.id;
    }
    this.touch();
  }

  leave(playerId: string) {
    const p = this.player(playerId);
    if (!p) return;
    this.players = this.players.filter((x) => x !== p);
    if (this.hostId === p.id) this.hostId = this.players.find((x) => x.socketId)?.id ?? this.players[0]?.id ?? "";
    this.touch();
  }

  player(id: string) {
    return this.players.find((p) => p.id === id);
  }

  teamPlayers(t: TeamIndex) {
    return this.players.filter((p) => p.team === t);
  }

  isEmpty() {
    return this.players.every((p) => !p.socketId);
  }

  // ---------------------------------------------------------------- lobby

  setTeam(playerId: string, team: TeamIndex | null) {
    if (this.phase !== "lobby") return this.fail("Teams are locked once the game starts.");
    const p = this.player(playerId);
    if (!p) return;
    if (this.mode === "solo" && team !== null) return this.fail("This is a solo game: only the host plays.");
    if (team !== null && this.teamPlayers(team).filter((x) => x !== p).length >= MAX_TEAM_SIZE)
      return this.fail("That team is full (max 2 players).");
    p.team = team;
    this.touch();
  }

  renameTeam(playerId: string, team: TeamIndex, name: string) {
    const p = this.player(playerId);
    if (!p || (p.team !== team && p.id !== this.hostId)) return;
    const clean = name.trim().slice(0, 24);
    if (clean) this.teams[team].name = clean;
    this.touch();
  }

  updateSettings(playerId: string, patch: Partial<Settings>) {
    if (playerId !== this.hostId || this.phase !== "lobby") return;
    const s = { ...this.settings };
    if (patch.cardsToWin !== undefined) s.cardsToWin = Math.min(20, Math.max(3, Math.round(patch.cardsToWin)));
    if (patch.stealSeconds !== undefined) s.stealSeconds = Math.min(60, Math.max(5, Math.round(patch.stealSeconds)));
    const pick = (list: unknown[], allowed: GenreId[]) => [...new Set(list)].filter((g): g is GenreId => allowed.includes(g as GenreId));
    if (Array.isArray(patch.genres)) s.genres = pick(patch.genres, STANDARD_GENRES);
    if (patch.pack !== undefined) s.pack = BONUS_GENRES.includes(patch.pack as GenreId) ? patch.pack : null;
    // Picking standard genres switches back from a bonus pack to the normal deck.
    if (Array.isArray(patch.genres) && patch.pack === undefined) s.pack = null;
    if (Array.isArray(patch.decades)) s.decades = [...new Set(patch.decades.map(Number))].filter((d) => Number.isInteger(d));
    this.settings = s;
    this.touch();
  }

  start(playerId: string) {
    if (playerId !== this.hostId) return this.fail("Only the host can start the game.");
    if (this.phase !== "lobby" && this.phase !== "over") return;
    if (this.mode === "solo" ? this.teamPlayers(0).length === 0 : this.teamPlayers(0).length === 0 || this.teamPlayers(1).length === 0)
      return this.fail(this.mode === "solo" ? "Nobody is playing this solo game." : "Both teams need at least one player.");
    const pool = filterSongs(this.settings);
    if (pool.length < this.settings.cardsToWin * 2 + 20)
      return this.fail(`Only ${pool.length} songs match those filters. Pick more genres or decades.`);

    this.deck = shuffle([...pool]);
    this.used.clear();
    this.teams = [
      { ...this.blankTeam(0), name: this.teams[0].name },
      { ...this.blankTeam(1), name: this.teams[1].name },
    ];
    if (this.mode === "solo") {
      this.teams[0].timeline = [toCard(this.draw()!)];
      this.activeTeam = 0;
      this.startTeam = 0;
      this.target = this.settings.cardsToWin;
      this.redemption = null;
      this.turn = 1;
      this.winner = null;
      this.reveal = null;
      this.steal = null;
      this.current = null;
      this.phase = "ready";
      this.touch();
      void this.prefetch();
      return;
    }
    // Each team starts with one revealed card. Different years make "who starts" unambiguous.
    const a = this.draw()!;
    let b = this.draw()!;
    while (b.year === a.year && this.deck.length) b = this.draw()!;
    this.teams[0].timeline = [toCard(a)];
    this.teams[1].timeline = [toCard(b)];
    // Official rule: the player with the oldest card starts.
    this.activeTeam = a.year <= b.year ? 0 : 1;
    this.startTeam = this.activeTeam;
    this.target = this.settings.cardsToWin;
    this.redemption = null;
    this.turn = 1;
    this.winner = null;
    this.reveal = null;
    this.steal = null;
    this.current = null;
    this.phase = "ready";
    this.touch();
    void this.prefetch();
  }

  backToLobby(playerId: string) {
    if (playerId !== this.hostId) return;
    this.clearStealTimer();
    this.phase = "lobby";
    this.current = null;
    this.steal = null;
    this.reveal = null;
    this.winner = null;
    this.redemption = null;
    this.teams = [
      { ...this.blankTeam(0), name: this.teams[0].name },
      { ...this.blankTeam(1), name: this.teams[1].name },
    ];
    // Drop players who disconnected mid-game.
    this.players = this.players.filter((p) => p.socketId);
    if (!this.player(this.hostId)) this.hostId = this.players[0]?.id ?? "";
    this.touch();
  }

  // ---------------------------------------------------------------- deck

  private draw(): Song | null {
    if (this.deck.length === 0) {
      // Reshuffle every song not on a timeline.
      const onBoard = new Set(this.teams.flatMap((t) => t.timeline.map((c) => c.songId)));
      this.deck = shuffle(filterSongs(this.settings).filter((s) => !onBoard.has(s.id)));
      this.used.clear();
    }
    const s = this.deck.pop() ?? null;
    if (s) this.used.add(s.id);
    return s;
  }

  /** Warm the preview cache for the next card so "Play" is instant. */
  private async prefetch() {
    const next = this.deck[this.deck.length - 1];
    if (next) await getPreview(next.deezerId);
  }

  // ---------------------------------------------------------------- turn

  private onActiveTeam(playerId: string) {
    return this.player(playerId)?.team === this.activeTeam;
  }

  async play(playerId: string) {
    if (this.phase !== "ready" || !this.onActiveTeam(playerId) || this.busy) return;
    this.busy = true;
    try {
      for (let attempt = 0; attempt < 6; attempt++) {
        const song = this.draw();
        if (!song) break;
        const preview = await getPreview(song.deezerId);
        if (!preview) continue; // no preview available right now: silently draw another
        this.current = {
          song,
          cover: preview.cover,
          playId: ++this.playCounter,
          audioUrl: preview.url,
          placedIndex: null,
          movedBy: null,
        };
        this.phase = "placing";
        this.touch();
        void this.prefetch();
        return;
      }
      return this.fail("Couldn't load a song preview. Check the server's internet connection and try again.");
    } finally {
      this.busy = false;
    }
  }

  /** Replace an unplayable song (e.g. the preview won't load in browsers). */
  async replaceSong(playerId: string, playId: number) {
    // Only for previews that fail to load in the browser (not a free skip), and once per song.
    if (this.phase !== "placing" || !this.onActiveTeam(playerId) || this.current?.playId !== playId) return;
    if (this.current.placedIndex !== null) return;
    this.phase = "ready";
    this.current = null;
    await this.play(playerId);
  }

  move(playerId: string, index: number | null) {
    if (this.phase === "placing" && this.current && this.onActiveTeam(playerId)) {
      const tl = this.teams[this.activeTeam].timeline;
      if (index !== null && (index < 0 || index > tl.length)) return;
      this.current.placedIndex = index;
      this.current.movedBy = playerId;
      this.touch();
    } else if (this.phase === "steal" && this.steal && !this.steal.committed && this.player(playerId)?.team === this.steal.byTeam) {
      const tl = this.teams[this.activeTeam].timeline;
      if (index !== null && (index < 0 || index > tl.length || index === this.current?.placedIndex)) return;
      this.steal.index = index;
      this.touch();
    }
  }

  private pendingGuess = { title: "", artist: "" };

  confirm(playerId: string, index: number, guessTitle = "", guessArtist = "") {
    if (this.phase !== "placing" || !this.current || !this.onActiveTeam(playerId)) return;
    const tl = this.teams[this.activeTeam].timeline;
    if (!Number.isInteger(index) || index < 0 || index > tl.length) return;
    this.current.placedIndex = index;
    this.pendingGuess = { title: String(guessTitle).slice(0, 120), artist: String(guessArtist).slice(0, 120) };

    const other: TeamIndex = this.activeTeam === 0 ? 1 : 0;
    if (this.teams[other].tokens > 0 && this.teamPlayers(other).some((p) => p.socketId)) {
      this.phase = "steal";
      this.steal = { byTeam: other, deadline: Date.now() + this.settings.stealSeconds * 1000, index: null, committed: false };
      this.clearStealTimer();
      this.stealTimer = setTimeout(() => this.resolve(), this.settings.stealSeconds * 1000 + 250);
      this.touch();
    } else {
      this.resolve();
    }
  }

  /** Spend BUY_COST tokens to have the current song placed correctly, with no guessing (and no steal). */
  buyCard(playerId: string) {
    if (this.phase !== "placing" || !this.current || !this.onActiveTeam(playerId)) return;
    const team = this.teams[this.activeTeam];
    if (team.tokens < BUY_COST) return this.fail(`You need ${BUY_COST} tokens for a free card.`);
    team.tokens -= BUY_COST;
    const { song, cover } = this.current;
    const card = toCard(song, cover);
    insertSorted(team.timeline, card);
    this.reveal = {
      card,
      activeTeam: this.activeTeam,
      activeIndex: team.timeline.indexOf(card),
      activeCorrect: true,
      guessTitle: "",
      guessArtist: "",
      titleCorrect: false,
      artistCorrect: false,
      tokenEarned: false,
      bought: true,
      steal: null,
      cardTo: this.activeTeam,
      overtimeTo: null,
    };
    this.pendingGuess = { title: "", artist: "" };
    this.finishReveal();
  }

  commitSteal(playerId: string, index: number) {
    if (this.phase !== "steal" || !this.steal || this.steal.committed) return;
    if (this.player(playerId)?.team !== this.steal.byTeam) return;
    const tl = this.teams[this.activeTeam].timeline;
    if (!Number.isInteger(index) || index < 0 || index > tl.length) return;
    if (index === this.current?.placedIndex) return this.fail("Pick a different spot than theirs.");
    if (this.teams[this.steal.byTeam].tokens < 1) return;
    this.teams[this.steal.byTeam].tokens -= 1;
    this.steal.index = index;
    this.steal.committed = true;
    this.resolve();
  }

  passSteal(playerId: string) {
    if (this.phase !== "steal" || !this.steal || this.player(playerId)?.team !== this.steal.byTeam) return;
    this.steal.index = null;
    this.resolve();
  }

  private clearStealTimer() {
    if (this.stealTimer) clearTimeout(this.stealTimer);
    this.stealTimer = null;
  }

  private resolve() {
    if (!this.current || (this.phase !== "placing" && this.phase !== "steal")) return;
    this.clearStealTimer();
    const { song, cover, placedIndex } = this.current;
    const active = this.activeTeam;
    const tl = this.teams[active].timeline;
    const card = toCard(song, cover);
    const activeIndex = placedIndex ?? 0;
    const activeCorrect = fits(tl, activeIndex, song.year);
    if (!activeCorrect) this.teams[active].mistakes += 1;

    const titleCorrect = titleMatches(this.pendingGuess.title, song.title);
    const artistCorrect = artistMatches(this.pendingGuess.artist, song.artist, { surname: song.genres.includes("classical") });
    // Token for naming title AND artist, earned even if the placement is wrong. Max 5.
    const tokenEarned = titleCorrect && artistCorrect && this.teams[active].tokens < MAX_TOKENS;
    if (tokenEarned) this.teams[active].tokens += 1;

    let steal: RevealState["steal"] = null;
    if (this.steal?.committed && this.steal.index !== null) {
      // If the active team was right, the steal fails, even if the stealer's spot would also fit.
      const correct = !activeCorrect && fits(tl, this.steal.index, song.year);
      steal = { index: this.steal.index, correct, team: this.steal.byTeam };
    }

    let cardTo: TeamIndex | null = null;
    if (activeCorrect) cardTo = active;
    else if (steal?.correct) cardTo = steal.team;
    if (cardTo !== null) insertSorted(this.teams[cardTo].timeline, card);

    this.reveal = {
      card,
      activeTeam: active,
      activeIndex,
      activeCorrect,
      guessTitle: this.pendingGuess.title,
      guessArtist: this.pendingGuess.artist,
      titleCorrect,
      artistCorrect,
      tokenEarned,
      bought: false,
      steal,
      cardTo,
      overtimeTo: null,
    };
    this.pendingGuess = { title: "", artist: "" };
    this.finishReveal();
  }

  private finishReveal() {
    this.steal = null;
    if (this.mode === "solo") {
      this.winner = this.teams[0].timeline.length >= this.settings.cardsToWin ? 0 : null;
      this.phase = "reveal";
      this.touch();
      return;
    }
    const end = decideTurnEnd(
      [this.teams[0].timeline.length, this.teams[1].timeline.length],
      this.target,
      this.activeTeam,
      this.startTeam,
    );
    this.winner = end.winner;
    this.target = end.target;
    this.redemption = end.redemption;
    if (end.overtime && this.reveal) this.reveal.overtimeTo = end.target;
    this.phase = "reveal";
    this.touch();
  }

  next(playerId: string) {
    if (this.phase !== "reveal" || !this.player(playerId)) return;
    if (this.winner !== null) {
      this.phase = "over";
    } else {
      if (this.mode !== "solo") this.activeTeam = this.activeTeam === 0 ? 1 : 0;
      this.turn += 1;
      this.phase = "ready";
    }
    this.current = null;
    this.touch();
  }

  // ---------------------------------------------------------------- state

  /** Errors go back only to the player who caused them (see server/index.ts). */
  private fail(msg: string): string {
    return msg;
  }

  touch() {
    this.lastActivity = Date.now();
    this.onChange(this);
  }

  publicState(): RoomState {
    return {
      code: this.code,
      mode: this.mode,
      phase: this.phase,
      settings: this.settings,
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        team: p.team,
        connected: !!p.socketId,
        isHost: p.id === this.hostId,
      })),
      teams: this.teams,
      activeTeam: this.activeTeam,
      turn: this.turn,
      // Never leak the song itself before the reveal: only the audio URL.
      current: this.current
        ? { playId: this.current.playId, audioUrl: this.current.audioUrl, placedIndex: this.current.placedIndex, movedBy: this.current.movedBy }
        : null,
      steal: this.steal,
      reveal: this.phase === "reveal" || this.phase === "over" ? this.reveal : null,
      winner: this.winner,
      target: this.phase === "lobby" ? this.settings.cardsToWin : this.target,
      startTeam: this.startTeam,
      redemption: this.redemption,
      poolSize: filterSongs(this.settings).length,
      serverNow: Date.now(),
    };
  }

  dispose() {
    this.clearStealTimer();
  }
}

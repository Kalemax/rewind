import type { GenreId } from "./songs.ts";

export type TeamIndex = 0 | 1;
export type Phase = "lobby" | "ready" | "placing" | "steal" | "reveal" | "over";

/** A song card whose details are public (already revealed). */
export interface Card {
  songId: string;
  year: number;
  title: string;
  artist: string;
  cover?: string;
}

export interface PublicPlayer {
  id: string;
  name: string;
  team: TeamIndex | null; // null = spectator
  connected: boolean;
  isHost: boolean;
}

export interface TeamState {
  name: string;
  tokens: number;
  timeline: Card[]; // always sorted by year
}

export interface Settings {
  cardsToWin: number;
  genres: GenreId[]; // standard genres; empty = all of them
  /**
   * A bonus pack (K-pop, J-pop, classical, ...) played on its own. When set, the deck is only
   * that pack: no standard genres and no other packs. null = the standard genres.
   */
  pack: GenreId | null;
  decades: number[]; // e.g. [1980, 1990]; 0 = before 1950; empty = all
  stealSeconds: number;
}

export interface CurrentTurn {
  playId: number; // increments every time a new song starts
  audioUrl: string | null;
  /** Where the active team currently has the mystery card (gap index in their timeline). */
  placedIndex: number | null;
  /** Who moved the card last (for showing teammates' drags). */
  movedBy: string | null;
}

export interface StealState {
  byTeam: TeamIndex;
  deadline: number; // epoch ms
  index: number | null;
  committed: boolean;
}

export interface RevealState {
  card: Card;
  activeTeam: TeamIndex;
  activeIndex: number;
  activeCorrect: boolean;
  guessTitle: string;
  guessArtist: string;
  titleCorrect: boolean;
  artistCorrect: boolean;
  tokenEarned: boolean;
  /** The active team spent tokens to have the card placed for them. */
  bought: boolean;
  steal: { index: number; correct: boolean; team: TeamIndex } | null;
  /** Who ended up with the card. */
  cardTo: TeamIndex | null;
}

export interface RoomState {
  code: string;
  phase: Phase;
  settings: Settings;
  players: PublicPlayer[];
  teams: [TeamState, TeamState];
  activeTeam: TeamIndex;
  turn: number;
  current: CurrentTurn | null;
  steal: StealState | null;
  reveal: RevealState | null;
  winner: TeamIndex | null;
  poolSize: number; // songs matching the current filters
  serverNow: number;
}

export const MAX_TOKENS = 5;
export const START_TOKENS = 1;
/** Tokens a team can spend on its turn to have the song placed correctly for free. */
export const BUY_COST = 3;

export interface JoinResult {
  ok: boolean;
  error?: string;
  code?: string;
  playerId?: string;
  token?: string;
}

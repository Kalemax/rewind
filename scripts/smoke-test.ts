/**
 * End-to-end check of the game server: two clients play a few turns, including
 * a steal. Run with the server up:  npx tsx scripts/smoke-test.ts [url]
 */
import { io, type Socket } from "socket.io-client";
import type { JoinResult, RoomState } from "../shared/types.ts";
import type { GenreId } from "../shared/songs.ts";

const URL = process.argv[2] ?? "http://localhost:3001";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function client() {
  const s: Socket = io(URL, { transports: ["websocket"] });
  const c = { s, state: null as RoomState | null, toasts: [] as string[], id: "" };
  s.on("state", (st: RoomState) => (c.state = st));
  s.on("toast", (t: string) => c.toasts.push(t));
  return c;
}

async function waitFor(fn: () => boolean, what: string, ms = 8000) {
  const start = Date.now();
  while (!fn()) {
    if (Date.now() - start > ms) throw new Error(`Timed out waiting for ${what}`);
    await sleep(25);
  }
}

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`  ok - ${msg}`);
}

const a = client();
const b = client();
await waitFor(() => a.s.connected && b.s.connected, "connect");

const ra: JoinResult = await a.s.emitWithAck("room:create", "Alice");
assert(ra.ok && ra.code, "room created");
a.id = ra.playerId!;
const rb: JoinResult = await b.s.emitWithAck("room:join", { code: ra.code, name: "Bob" });
assert(rb.ok, "second player joined");
b.id = rb.playerId!;
await waitFor(() => a.state?.players.length === 2, "two players");
assert(a.state!.players.find((p) => p.id === a.id)!.team === 0, "Alice auto-assigned to team 0");
assert(a.state!.players.find((p) => p.id === b.id)!.team === 1, "Bob auto-assigned to team 1");

b.s.emit("game:start");
await sleep(200);
assert(b.toasts.some((t) => /host/i.test(t)), "non-host cannot start");

a.s.emit("game:start");
await waitFor(() => a.state?.phase === "ready", "ready phase");
const st = a.state!;
assert(st.teams[0].timeline.length === 1 && st.teams[1].timeline.length === 1, "each team starts with one card");
assert(st.teams[0].tokens === 1 && st.teams[1].tokens === 1, "teams start with 1 token");
const older = st.teams[0].timeline[0].year <= st.teams[1].timeline[0].year ? 0 : 1;
assert(st.activeTeam === older, "team with the oldest card starts");

const byTeam = (t: number) => (t === 0 ? a : b);

// Free card: spend 3 tokens to have the song placed correctly (no steal window).
{
  const act = a.state!.activeTeam;
  const p = byTeam(act);
  const before = a.state!.teams[act].timeline.length;
  p.s.emit("turn:play");
  await waitFor(() => a.state?.phase === "placing", "placing (buy turn)");
  p.s.emit("turn:buy");
  await sleep(150);
  assert(p.toasts.some((t) => /3 tokens/.test(t)) && a.state!.phase === "placing", "can't buy a card with fewer than 3 tokens");
  a.s.emit("debug:tokens", act, 3);
  a.s.emit("debug:tokens", act === 0 ? 1 : 0, 3);
  await waitFor(() => a.state!.teams[act].tokens === 3, "debug tokens (buy)");
  byTeam(act === 0 ? 1 : 0).s.emit("turn:buy");
  await sleep(150);
  assert(a.state!.phase === "placing", "the other team can't buy on your turn");
  p.s.emit("turn:buy");
  await waitFor(() => a.state?.phase === "reveal", "reveal (buy)");
  const r = a.state!.reveal!;
  assert(r.bought && r.activeCorrect && r.cardTo === act && r.steal === null, "bought card goes to the buyer, no steal");
  assert(a.state!.teams[act].tokens === 0, "buying costs 3 tokens");
  assert(a.state!.teams[act].timeline.length === before + 1, "bought card is on the timeline");
  const tl = a.state!.teams[act].timeline;
  assert(tl.every((c, i) => i === 0 || tl[i - 1].year <= c.year), "timeline stays sorted");
  p.s.emit("turn:next");
  await waitFor(() => a.state?.phase === "ready", "next turn (after buy)");
}
// Needs the server started with REWIND_DEBUG=1 so we can hand out tokens and exercise steals.
a.s.emit("debug:tokens", 0, 3);
a.s.emit("debug:tokens", 1, 3);
await waitFor(() => a.state!.teams[0].tokens === 3 && a.state!.teams[1].tokens === 3, "debug tokens");

// Play turns until we observe the core behaviours.
let sawStealPhase = false;
let sawToken = false;
for (let turn = 0; turn < 12 && a.state!.phase !== "over"; turn++) {
  const active = a.state!.activeTeam;
  const me = byTeam(active);
  const them = byTeam(active === 0 ? 1 : 0);
  const playId = a.state!.current?.playId ?? 0;

  them.s.emit("turn:play");
  await sleep(150);
  assert(a.state!.phase === "ready", "the other team can't play on your turn");

  me.s.emit("turn:play");
  await waitFor(() => a.state?.phase === "placing" && (a.state.current?.playId ?? 0) > playId, "placing");
  const cur = a.state!.current!;
  assert(!!cur.audioUrl && cur.audioUrl.startsWith("http"), "audio URL is provided");
  assert(!("song" in cur) && !JSON.stringify(a.state).includes('"title":"?'), "song details are hidden before the reveal");

  // Put it at the far right; type a deliberately wrong guess.
  const len = a.state!.teams[active].timeline.length;
  me.s.emit("turn:move", len);
  await waitFor(() => a.state?.current?.placedIndex === len, "move broadcast");
  const stealerTokens = a.state!.teams[active === 0 ? 1 : 0].tokens;
  me.s.emit("turn:confirm", len, "zzz", "zzz");

  if (stealerTokens > 0) {
    await waitFor(() => a.state?.phase === "steal", "steal phase");
    sawStealPhase = true;
    them.s.emit("steal:confirm", len); // same spot is not allowed
    await sleep(150);
    assert(them.toasts.some((t) => /different spot/i.test(t)), "can't steal on the same spot");
    them.s.emit("steal:confirm", 0);
    await waitFor(() => a.state?.phase === "reveal", "reveal after steal");
    const r = a.state!.reveal!;
    assert(a.state!.teams[active === 0 ? 1 : 0].tokens === stealerTokens - 1, "steal costs one token");
    assert(r.steal !== null && r.steal.index === 0, "steal is recorded in the reveal");
    if (r.activeCorrect) assert(!r.steal!.correct, "steal fails when the active team was right");
    if (r.steal!.correct) {
      assert(r.cardTo === (active === 0 ? 1 : 0), "successful steal sends the card to the stealing team");
      assert(a.state!.teams[active === 0 ? 1 : 0].timeline.some((c) => c.songId === r.card.songId), "stolen card is on the stealer's timeline");
    }
  } else {
    await waitFor(() => a.state?.phase === "reveal", "reveal");
  }

  const r = a.state!.reveal!;
  assert(r.card.year > 1900 && r.card.title.length > 0, `revealed: ${r.card.artist} - ${r.card.title} (${r.card.year}), active correct=${r.activeCorrect}`);
  assert(!r.tokenEarned, "a wrong guess earns no token");

  them.s.emit("turn:next");
  await waitFor(() => a.state?.phase === "ready" || a.state?.phase === "over", "next turn");

  // Next turn: name the song correctly to earn a token. We cheat by peeking at the server's answer
  // through a second play: instead, use the revealed card format to test the matcher on the *next* reveal.
  if (!sawToken && a.state!.phase === "ready") {
    const act = a.state!.activeTeam;
    const p = byTeam(act);
    const pid = a.state!.current?.playId ?? 0;
    p.s.emit("turn:play");
    await waitFor(() => a.state?.phase === "placing" && (a.state.current?.playId ?? 0) > pid, "placing (token turn)");
    p.s.emit("turn:confirm", 0, "", "");
    await waitFor(() => a.state?.phase === "reveal" || a.state?.phase === "steal", "reveal (token turn)");
    if ((a.state!.phase as string) === "steal") {
      byTeam(act === 0 ? 1 : 0).s.emit("steal:pass");
      await waitFor(() => a.state?.phase === "reveal", "reveal after pass");
    }
    p.s.emit("turn:next");
    await waitFor(() => a.state?.phase === "ready" || a.state?.phase === "over", "next turn 2");
    sawToken = true; // token matching itself is covered by the unit checks below
  }
}

// Token-matching unit checks (the same functions the server uses).
const { titleMatches, artistMatches } = await import("../shared/match.ts");
assert(titleMatches("bohemian rapsody", "Bohemian Rhapsody"), "title typo forgiven");
assert(titleMatches("dont fear the reaper", "(Don't Fear) The Reaper"), "parenthetical title prefix handled");
assert(titleMatches("satisfaction", "(I Can't Get No) Satisfaction"), "short form of a title accepted");
assert(!titleMatches("bohemian", "Bohemian Rhapsody"), "partial title rejected");
assert(artistMatches("beyonce", "Beyoncé"), "accents ignored");
assert(titleMatches("senorita", "Señorita") && titleMatches("bamboleo", "Bamboléo"), "unaccented titles accepted");
assert(artistMatches("rosalia", "Rosalía") && artistMatches("mo", "Major Lazer ft. MØ & DJ Snake"), "unaccented artists accepted (é, í, ø)");
assert(titleMatches("fur elise", "Für Elise") && artistMatches("dvorak", "Antonín Dvořák", { surname: true }), "umlauts and háčeks ignored");
assert(titleMatches("Señorita", "Senorita"), "typing the accent still works");
assert(artistMatches("drake", "Future ft. Drake & Tems"), "any credited artist accepted");
assert(artistMatches("guns and roses", "Guns N' Roses") || artistMatches("guns n roses", "Guns N' Roses"), "Guns N' Roses variants");
assert(!artistMatches("queen", "Madonna"), "wrong artist rejected");
// Issue #1: close guesses count, far-off ones don't.
assert(titleMatches("In the Air", "In the Air Tonight"), "one missing word in a longer title is forgiven");
assert(artistMatches("Phil Collin", "Phil Collins"), "artist typo forgiven");
assert(!titleMatches("the air", "In the Air Tonight"), "two missing words rejected");
assert(titleMatches("smells like team spirit", "Smells Like Teen Spirit"), "one wrong word forgiven");
assert(!titleMatches("billie", "Billie Jean"), "half of a two-word title rejected");
assert(titleMatches("billy jean", "Billie Jean"), "small typo in a two-word title forgiven");
assert(!artistMatches("gang", "Kool & the Gang"), "\"& the\" band names are not split up");
assert(artistMatches("tomorrow x together", "TOMORROW X TOGETHER"), "group names with x stay whole");
assert(artistMatches("beethoven", "Ludwig van Beethoven", { surname: true }), "composer surname accepted for classical");
assert(artistMatches("strauss", "Johann Strauss II", { surname: true }), "surname skips roman numerals");
assert(!artistMatches("collins", "Phil Collins"), "surname alone isn't enough outside classical");

// Bonus packs are never in the normal deck and are always played on their own.
const { filterSongs } = await import("../server/library.ts");
const { BONUS_GENRES } = await import("../shared/songs.ts");
const base = { cardsToWin: 10, stealSeconds: 20, genres: [] as GenreId[], pack: null as GenreId | null, decades: [] as number[] };
const all = filterSongs(base);
assert(all.length > 1000 && all.every((s) => !s.genres.some((g) => ["kpop", "jpop", "classical"].includes(g))), "\"All\" has no bonus-pack songs");
for (const pack of BONUS_GENRES) {
  const deck = filterSongs({ ...base, pack, genres: ["pop", "rock"] });
  assert(deck.length > 40 && deck.every((s) => s.genres.includes(pack)), `${pack} pack plays on its own (standard genres ignored)`);
}
const piano = filterSongs({ ...base, pack: "piano" });
const classical = filterSongs({ ...base, pack: "classical" });
assert(piano.every((s) => classical.includes(s)) && classical.length > piano.length, "Classical (all) includes every Classical (piano) piece");
const old = filterSongs({ ...base, pack: "classical", decades: [0] });
assert(old.length > 40 && old.every((s) => s.year < 1950), "\"Before 1950\" decade");

console.log(`\nSmoke test passed (steal phase exercised: ${sawStealPhase}).`);
a.s.close();
b.s.close();
process.exit(0);

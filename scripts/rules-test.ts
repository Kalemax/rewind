/**
 * Checks the end-of-game rules (equal turns, redemption turn, overtime) by driving a real Room
 * directly. The test reads the hidden song year so it can place cards right or wrong on purpose.
 * Needs internet access for Deezer previews.   npx tsx scripts/rules-test.ts
 */
import { Room, decideTurnEnd, fits } from "../server/room.ts";
import type { TeamIndex } from "../shared/types.ts";

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`  ok - ${msg}`);
}

// ---- the decision itself (team 0 goes first, 10 cards to win) ----
const d = (a: number, b: number, played: TeamIndex, target = 10) => decideTurnEnd([a, b], target, played, 0);
assert(d(10, 8, 0).winner === 0, "first team reaches the target, other team 2 behind: game over");
assert(d(10, 9, 0).winner === null && d(10, 9, 0).redemption === 1, "first team reaches it, other team 1 behind: redemption turn");
assert(d(10, 9, 1).winner === 0, "redemption turn missed: first team wins");
const tie = d(10, 10, 1);
assert(tie.winner === null && tie.overtime && tie.target === 11, "redemption turn ties it: overtime, first to 11");
assert(d(11, 10, 0, 11).redemption === 1, "overtime uses the same redemption rule");
assert(d(11, 11, 1, 11).target === 12, "a tie in overtime raises the target again");
assert(d(9, 10, 1).winner === 1, "second team reaches it on its own turn: turns are equal, it wins");
assert(d(9, 10, 0).winner === null && d(9, 10, 0).redemption === 0, "second team reaches it by stealing mid-round: first team can still steal back on the last turn");
assert(d(9, 9, 0).winner === null && d(9, 9, 1).winner === null, "nobody at the target: keep playing");

// ---- the same rules in a real room ----
async function game(cardsToWin: number) {
  const room = new Room("TEST", () => {});
  room.settings.cardsToWin = cardsToWin;
  const p0 = room.addPlayer("A", "sock-a");
  const p1 = room.addPlayer("B", "sock-b");
  room.start(p0.id);
  const ids: Record<TeamIndex, string> = { 0: p0.id, 1: p1.id };
  if (p0.team !== 0) [ids[0], ids[1]] = [p1.id, p0.id];
  const turn = async (right: boolean) => {
    const t = room.activeTeam;
    await room.play(ids[t]);
    if (room.phase !== "placing" || !room.current) throw new Error("song didn't load");
    room.teams[0].tokens = room.teams[1].tokens = 0; // no steals: keep the test deterministic
    const tl = room.teams[t].timeline;
    const year = room.current.song.year;
    const gaps = Array.from({ length: tl.length + 1 }, (_, i) => i);
    const index = gaps.find((i) => fits(tl, i, year) === right);
    if (index === undefined) return turn(right); // every spot fits (rare): just play again
    room.confirm(ids[t], index);
    if ((room.phase as string) !== "reveal") throw new Error(`expected reveal, got ${room.phase}`);
    room.next(ids[t]);
  };
  const score = () => [room.teams[room.startTeam].timeline.length, room.teams[room.startTeam === 0 ? 1 : 0].timeline.length].join("-");
  return { room, turn, score, first: room.startTeam, second: (room.startTeam === 0 ? 1 : 0) as TeamIndex };
}

{
  const g = await game(3);
  await g.turn(true); // 2-1
  await g.turn(true); // 2-2
  await g.turn(true); // 3-2: first team reached 3
  assert(g.room.phase === "ready" && g.room.winner === null && g.room.redemption === g.second, `3-2 after the first team's turn: redemption turn (${g.score()})`);
  await g.turn(true); // 3-3
  assert(g.room.phase === "ready" && g.room.target === 4 && g.room.reveal?.overtimeTo === 4, `redemption ties it: overtime to 4 (${g.score()})`);
  await g.turn(true); // 4-3
  assert(g.room.phase === "ready" && g.room.redemption === g.second, `overtime: another redemption turn (${g.score()})`);
  await g.turn(false); // 4-3, round over
  assert(g.room.phase === "over" && g.room.winner === g.first, `missed redemption: first team wins 4-3 (${g.score()})`);
}
{
  const g = await game(3);
  await g.turn(true); // 2-1
  await g.turn(false); // 2-1
  await g.turn(true); // 3-1
  assert(g.room.phase === "over" && g.room.winner === g.first, `3-1: two behind, no redemption turn (${g.score()})`);
}
{
  const g = await game(3);
  await g.turn(false); // 1-1
  await g.turn(true); // 1-2
  await g.turn(false); // 1-2
  await g.turn(true); // 1-3
  assert(g.room.phase === "over" && g.room.winner === g.second, `second team reaches 3 with equal turns: it wins (${g.score()})`);
}
// ---- solo mode ----
{
  const room = new Room("SOLO", () => {}, "solo");
  room.settings.cardsToWin = 3;
  const me = room.addPlayer("Solo", "sock-s");
  const watcher = room.addPlayer("Watcher", "sock-w");
  assert(me.team === 0 && watcher.team === null, "solo: the first player plays, others watch");
  assert(typeof room.setTeam(watcher.id, 1) === "string" && watcher.team === null, "solo: watchers can't join a team");
  room.start(me.id);
  assert(room.phase === "ready" && room.teams[0].timeline.length === 1 && room.teams[1].timeline.length === 0, "solo: one starting card");
  const turn = async (right: boolean) => {
    await room.play(me.id);
    if (room.phase !== "placing" || !room.current) throw new Error("song didn't load");
    const tl = room.teams[0].timeline;
    const year = room.current.song.year;
    const index = Array.from({ length: tl.length + 1 }, (_, i) => i).find((i) => fits(tl, i, year) === right);
    if (index === undefined) return turn(right);
    room.teams[1].tokens = 5; // even with tokens on the empty side, there is nobody to steal
    room.confirm(me.id, index);
    if ((room.phase as string) !== "reveal") throw new Error(`expected reveal, got ${room.phase}`);
    room.next(me.id);
  };
  await turn(true);
  await turn(false);
  assert(room.activeTeam === 0 && room.teams[0].mistakes === 1 && room.teams[0].timeline.length === 2, "solo: a wrong placement counts as a mistake, no steal");
  await turn(false);
  await turn(true);
  assert(room.phase === "over" && room.winner === 0 && room.teams[0].mistakes === 2 && room.teams[0].timeline.length === 3, "solo: game ends at the target with 2 mistakes");
}

console.log("\nRules test passed.");
process.exit(0);

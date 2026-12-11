# Rewind

An online music timeline game for 1v1 or 2v2 with friends. Hear a song, guess where its release year fits on your timeline, and steal your opponents' cards when they get it wrong.

Inspired by the card game Hitster. Rewind is an independent fan project and is not affiliated with Hitster or its publisher.

## How to play

1. Two teams of one or two players. Each team starts with one revealed song on its timeline. The team whose starting song is older goes first.
2. On your turn, play a song. Drag the mystery card into your timeline (or tap a gap) where you think it belongs, then confirm.
3. If the spot is right, you keep the card. If it's wrong, the card is discarded, unless the other team steals it.
4. **Tokens.** Each team starts with 1. Before confirming, type the song title and artist. Get both right and your team earns 1 token (max 5), even if the placement is wrong. Small typos are forgiven, and in longer names one missing or wrong word is too ("In the Air" by "Phil Collin" counts for "In the Air Tonight" by Phil Collins).
5. **Stealing.** Once the active team confirms, the other team gets a short window to spend 1 token and put it on a different spot on the active team's timeline. If the active team was wrong and the stealers are right, the card goes onto the stealers' timeline. If the active team was right, the token is lost.
6. **Free card.** On your turn, a team with 3 tokens can spend them to have the current song placed in the right spot automatically, with no guess and no steal.
7. The first team to reach the target number of cards (10 by default) wins, but both teams always get the same number of turns. If the team that went first reaches the target and the other team is one card behind, the other team gets a redemption turn to tie it up (more than one card behind and it's over). A tie after equal turns means overtime: the target goes up by one, and the same rule applies until one team is ahead after equal turns.

**Solo mode.** Pick "Play solo" on the home screen to play alone: fill your timeline to the target number of cards with as few mistakes (wrong placements) as possible. Tokens and the 3-token free card work as usual; there are no steals. Your best score for each target and deck is saved in your browser. Friends can watch with the room code.

Host settings: cards to win, genres, bonus packs (K-Pop, J-Pop, Bollywood, Classical (all) and Classical (piano); a pack is always played on its own, with no other genres or packs mixed in, and its songs are never part of "All"), decades, and how long the steal window lasts. While a song plays you can scrub through the 30-second preview or skip ahead 5 seconds.

## Running locally

Requires Node 20+.

```bash
npm install
npm run dev        # server on :3001, client on http://localhost:5173
```

Open the client URL in two browser tabs (or send the invite link to a friend on your network) to play.

Production build:

```bash
npm run build
npm start          # serves the built client and the game server on $PORT (default 3001)
```

## Deploying (Render, free)

The repo includes a `render.yaml` blueprint.

1. Sign in at [render.com](https://render.com) with GitHub.
2. Choose **New → Blueprint** and pick this repository.
3. Render builds and deploys it. Share the `*.onrender.com` URL with friends.

Free Render services sleep after about 15 minutes of inactivity, so the first visit after a while takes 30–60 seconds to wake up. Games live in memory, so a restart or redeploy ends games in progress.

### Website on Vercel, game server on Render

The website can be hosted on Vercel while the game server stays on Render:

1. Deploy to Render as above and copy its URL (e.g. `https://rewind-xxxx.onrender.com`).
2. In Vercel, import this repository. `vercel.json` already sets the build. Before deploying, add an environment variable `VITE_SERVER_URL` set to the Render URL.
3. In Render, add an environment variable `SITE_URL` set to your Vercel URL (e.g. `https://rewind-music-game.vercel.app`). Anyone who opens the Render URL is then redirected to the Vercel site (invite links keep their `?room=` code), and only that site can connect to the game server. To allow additional sites, set `CLIENT_ORIGINS` to a comma-separated list of them.

If you change `VITE_SERVER_URL` later, redeploy on Vercel: the value is baked in at build time.

Any Node host that supports WebSockets works the same way (Railway, Fly.io, and so on): build with `npm run build`, start with `npm start`.

## Songs

- The hand-curated song lists are in `data/songs/<genre>.txt` (`year | artist | title | extra genres | deezer search`). The year is the original release year (for classical pieces, the year it was composed). The optional last field is the text used to find the track on Deezer when it differs from the title. It can also be `#<deezer track id>` to pin an exact recording. Run `npx tsx scripts/resolve-songs.ts --refresh=<genre>` to re-match one genre from scratch.
- `npm run songs:resolve` matches every song to a Deezer track and writes `data/songs.json`. It also writes `data/resolve-report.txt`, which lists songs it couldn't find and years that look suspicious (for example, when Deezer has the song on an album older than our year).
- Audio comes from Deezer's free 30-second previews, fetched by the server right before each song plays. No API key or Deezer account is needed.

## Tech

- `server/`: Node, Express, and Socket.IO. The server is authoritative for rooms, turns, scoring, and steals. Clients never see a song's title or year until the reveal.
- `client/`: React and Vite.
- `shared/`: types, the song list parser, and fuzzy answer matching.

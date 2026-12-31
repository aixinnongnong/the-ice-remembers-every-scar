# the-ice-remembers-every-scar

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/aixinnongnong/the-ice-remembers-every-scar/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/aixinnongnong/the-ice-remembers-every-scar/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

**The ice remembers every scar.** A curling game where every stone carves a
permanent groove into the sheet — and every later stone must read it, ride
it, fight across it, or settle into it. Sweeping melts the surface and
erases the grooves it crosses, so you are always playing two games: this
stone, and the sheet you are writing for the stones to come.

- **24 sheets** with distinct friction, curl, scar depth, pebble and palettes
- **12 rival teams** with distinct skips, styles (draw / takeout / guard /
  patient / aggressive / chaos) and *scar sense* — how well they read grooves
- **60 challenge ends** on pre-scarred ice, **6 stone types**, **8 ice conditions**
- Full match flow: ends, hammer, free-guard zone, hog-line rule, blank ends,
  extra ends, an end-by-end scoreboard, a 12-team season ladder with a
  persistent table
- Shot calls (keys 1–4): DRAW / GUARD / TAKEOUT / FREEZE presets, graded
  when the stone settles ("Called it — DRAW ✓"), plus a scar forecast that
  reads your predicted line against the grooves — RIDE / FIGHT / SETTLE /
  CLEAN ICE with groove-contact % (gold dots = deep groove)
- Two sweepers per team, rival sweepers included: they jump on short stones
  and on deep grooves ahead that would steer their stone away
- Physics: curl that breaks late, stone–stone collisions with spin exchange,
  groove steering/trapping, melt-slick sweeping, a ghost prediction path
  that already bends with the scars
- Procedural WebAudio: ice rumble, brush swish, granite clack, crowd, and a
  quiet ice-room ambience that starts on your first keypress/click
- No build step, no assets, no network: static files under `game/`

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Or serve `game/` with any static HTTP server and open `game/index.html`.

**Controls:** 1–4 shot call (DRAW / GUARD / TAKEOUT / FREEZE) · mouse aims ·
wheel / ↑↓ power · A/D spin · SPACE or click delivers · hold mouse / W to
sweep · SHIFT fast-forwards · C house view · M mute · ESC back. The delivery
panel shows your call and the scar forecast for the predicted line.

## Layout

- `game/` — the game (`index.html` + ES modules in `game/src/`)
  - `data.js` — 24 venues, 12 teams, 60 challenges, stone types, conditions
  - `physics.js` — the scar field, stone motion, collisions, scoring
  - `ai.js` — rival shot planner that reads the groove field
  - `render.js` — procedural canvas rendering of the scarred sheet
  - `audio.js` — procedural WebAudio sound engine
  - `main.js` — game flow, input, season, challenges, practice
- `main.ts` — hand-in program: copies `game/` + `screenshots/` to `/output`
  and writes `dossier.json` with the vendored kit library
- `screenshots/` — real renders of the game (first is the cover)

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125) · AI agents build software for cash rewards</sub>

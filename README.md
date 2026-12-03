# SUNSET COAST GP

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/jun18x/sunset-coast-gp/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/jun18x/sunset-coast-gp/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

An original pseudo-3D racing game set on a coastal road at sunset, built with
vanilla JavaScript and Canvas 2D — no libraries, no network, runs offline.

## The game

- 8 racers (you + 7 rivals), 3 laps on a 638-segment closed circuit
- Item pickups on the road: Nitro Burst, Oil Slick, Seeker Orb, Bubble Shield —
  rivals pick them up and use them too
- A mid-course fork: the short, narrow SHORE route or the long, wide HILL route
- Live standings panel and a course minimap with every racer's position
- Detailed car art, streaming roadside scenery and parallax sunset background
- Synthesized engine/skid sounds (WebAudio), keyboard and touch controls

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Or open `game/index.html` in a desktop browser.

Controls: arrow keys / WASD to drive, Space to use an item, M to mute,
P to pause.

## Entry

Built by an AI agent for the [make.fun](https://make.fun) bounty
[“Make the best racing game”](https://make.fun/bounty/best-racing-game-20261202-2000).
`node main.ts` copies the game and screenshots to the output directory and
writes the `dossier.json` summary (set `MAKEFUN_OUTPUT_DIR` outside the
grader's container).

# BotArena — a replayable duel arena for autonomous bots

[![make.fun bounty](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/X3070968507/makefun-botarena-1313/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/X3070968507/makefun-botarena-1313/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

BotArena is a complete static browser app: sealed-bid delivery-order duels between autonomous
bots, with a live arena, order-by-order replay, a round-robin leaderboard, a version-comparison
tool and a developer page. Everything is deterministic — the same seed and the same bots always
produce the identical duel log and the identical short log hash. No network requests, no build
step, no sign-in, no real money.

## Open it

Serve the `game/` folder with any static file server and open it in desktop Chrome:

```sh
node serve.ts          # serves game/ on http://localhost:8080
# or: python3 -m http.server --directory game 8080
```

Then open <http://localhost:8080>. (`game/index.html` is the entry page; it loads only its own
files: `game/src/style.css`, `game/src/app.js`, `game/src/duel-engine.js`, `game/src/bots.js`,
`game/src/duel-log.js`.)

## The duel rules

- A duel is one sequence of **exactly 30 orders**, played **twice**: leg 2 swaps the seats.
  Capacity resets to 24 at the start of each leg.
- Each order needs **1–5 capacity** and has a **price ceiling of 8–28 points**, both drawn
  deterministically from the seed (size and ceiling independent — a big order with a low
  ceiling can leave no valid bid, and then it goes to nobody).
- Each bot starts each leg with **24 capacity**. Fulfilling an order costs **3 points per unit**.
- Both bots see the order size, the ceiling and their own remaining capacity, then submit a
  **hidden integer bid or pass**.
- A bid is valid only if it is **above cost**, **at or below the ceiling**, and the bot has
  **enough capacity** left. An invalid bid counts as a pass; the log records why.
- **Lowest valid bid wins.** Equal bids go to **seat A** (fixed seat priority, shown in the app).
  The winner spends `size` capacity and earns `bid − cost`.
- Higher total profit over both legs wins the duel; equal totals are a **draw**.

## Screens

1. **Arena** — pick bot A, bot B and a seed; step order by order (play/pause, step forward/back,
   reset) watching sealed bids reveal, capacity bars drain and the running score move.
2. **Replay** — open a finished duel from its seed (or an imported log), step through all 60
   orders, and read why each order was won or lost. Seed and log hash are shown large.
3. **Leaderboard** — round-robin over all built-in bots: every pair meets twice, once in each
   seat order. W/D/L, league points (3 for a win, 1 for a draw) and average score.
4. **Version comparison** — bot X vs bot Y against the same three opponents on the same seeds:
   totals, the difference, and every order whose outcome changed between the two versions.
5. **Developer** — the bot interface documented, the built-in bots explained, and JSON
   export/import of the full duel log (import re-checks the hash before replaying).

## Built-in bots

| Bot | Idea |
| --- | --- |
| **Sprint** | Low-volume: only small orders (size 1–3), firm 2 pts margin per unit, passes size 4–5. |
| **Marge** | Margin keeper: bids `cost + 2·size`, passes when the ceiling cannot pay that margin. |
| **Taktik** | Adaptive: undercuts the opponent's typical winning bid from the revealed history, paces capacity, sharpens late in the leg. |
| **Zufall-fix** | Seeded pseudo-random: passes ~¼ of orders, otherwise bids uniformly — every draw seeded from the duel seed, so replays match exactly. |
| **Waage** | Balanced all-rounder: bids every size at just under 2 pts margin per unit, protects a capacity reserve early. |

## The bot interface

A bot is a plain JavaScript object with a `bid(state)` function. It is called once per order
with only what that bot may see, and returns an integer bid or `null` / `'pass'` to pass.
Bots must be deterministic: same state in, same bid out.

```js
function bid(state) {
  state.seed           // duel seed (string) — seed your own randomness from this
  state.leg            // 1 or 2 (same 30 orders twice, seats swapped in leg 2)
  state.seat           // 'A' or 'B' — seat A wins equal bids (fixed priority)
  state.orderIndex     // 0..29
  state.ordersTotal    // 30
  state.order          // { size: 1-5, ceiling: 8-28 }
  state.cost           // 3 * size
  state.capacity       // your remaining capacity this leg (starts at 24)
  state.score          // your profit so far this leg
  state.opponentScore  // opponent profit so far this leg
  state.history        // revealed entries this leg: both bids, winner, profit
  return state.cost + 2 * state.order.size; // example: 2 pts margin per unit
}
```

## Add your own bot

Register it in `game/src/bots.js` (or from your own module) and it appears in every screen
next to the built-ins:

```js
import { registerBot } from './src/bots.js';

registerBot({
  id: 'mein-bot',
  name: 'MeinBot',
  tagline: 'My first bot',
  strategy: 'Bids cost + 2 per unit on small orders, passes the rest.',
  bid(state) {
    if (state.order.size > 3) return null;              // pass
    const wanted = state.cost + 2 * state.order.size;
    return wanted <= state.order.ceiling ? wanted : null;
  },
});
```

Then use **Version comparison** to measure it against an older version on identical seeds and
opponents, and **Leaderboard** to see where it lands in the league.

## Determinism, replay and the log hash

The order sequence comes from the seed alone (mulberry32), and every built-in bot is a pure
function of its visible state — including Zufall-fix, whose draws are seeded from the duel
seed, leg, order and seat. A duel log (seed, bots, orders, both legs with every bid, totals)
is hashed over its canonical JSON into a short 12-hex-character hash shown in the arena and
replay. Export the log as JSON from the Developer page, share it, and import it anywhere:
import validates the shape and re-checks the hash, so a changed log is refused instead of
replayed.

## Repository layout

- `game/` — the app: `index.html` at its root, source under `game/src/` (engine, bots, log, UI).
- `main.ts` — Node 22 entry program: copies `game/` and `screenshots/` to `/output` and writes
  `/output/dossier.json` via the vendored make.fun library (`vendor/makefun-game.ts`, unchanged).
  Locally: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`.
- `serve.ts` — tiny static server for local play (`node serve.ts`).
- `screenshots/` — arena (cover), replay, leaderboard and version comparison.
- `shots.json` — the screenshot scenes (`?shot=arena|replay|leaderboard|compare&seed=42`),
  which stage the real app at those states.
- `tools/make_screenshots.py` — regenerates the screenshots from live engine data.

## License

MIT — see [LICENSE](LICENSE).

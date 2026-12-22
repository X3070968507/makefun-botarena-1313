// The bot interface and the five built-in bots.
//
// A bot is an object { id, name, tagline, strategy, bid(state) }.
// bid(state) is called once per order, with only what that bot may see:
//   state.seed           the duel seed (string), so a bot may seed its own randomness from it
//   state.leg            1 or 2 (the order sequence is played twice, seats swapped)
//   state.seat           'A' or 'B' — seat A wins equal bids (fixed seat priority)
//   state.orderIndex     0..29
//   state.ordersTotal    30
//   state.order          { size, ceiling } — capacity needed (1-5) and price ceiling (8-28)
//   state.cost           fulfilling cost, 3 points per unit of size
//   state.capacity       this bot's remaining capacity this leg (starts at 24)
//   state.score          this bot's profit so far this leg
//   state.opponentScore  the opponent's profit so far this leg (scores are public after each order)
//   state.history        this leg's revealed entries so far (both bids, winner, profit)
// Return an integer bid, or null / 'pass' to pass. A bid only counts when it is above cost,
// at or below the ceiling, and the bot still has enough capacity; anything else is a pass
// and the log records why. Lowest valid bid wins the order; the winner spends `size` capacity
// and earns bid - cost. Bots must be deterministic: same state in, same bid out.

const pass = null;

/** Clamp a wanted bid into the valid window, or pass when no valid bid exists. */
function validBid(wanted, state) {
  const { ceiling } = state.order;
  if (ceiling <= state.cost) return pass; // no bid can be both above cost and at/below ceiling
  if (state.capacity < state.order.size) return pass;
  return Math.max(state.cost + 1, Math.min(ceiling, Math.round(wanted)));
}

/** Deterministic 0..1 value from a string key — Zufall-fix's seeded pseudo-random source. */
function seededUnit(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export const BOTS = [
  {
    id: 'sprint',
    name: 'Sprint',
    tagline: 'Low-volume sprinter',
    strategy:
      'Only chases small orders (size 1-3) at a firm 2 points margin per unit, so it wins ' +
      'many cheap orders and never ties up capacity in a big one. Passes every size 4-5 order.',
    bid(state) {
      if (state.order.size > 3) return pass;
      return validBid(state.cost + 2 * state.order.size, state);
    },
  },
  {
    id: 'marge',
    name: 'Marge',
    tagline: 'Margin keeper',
    strategy:
      'Bids only when the margin is at least 2 points per unit of capacity: bid = cost + 2*size. ' +
      'If the ceiling cannot pay that margin, Marge passes and keeps its capacity.',
    bid(state) {
      const wanted = state.cost + 2 * state.order.size;
      if (wanted > state.order.ceiling) return pass;
      return validBid(wanted, state);
    },
  },
  {
    id: 'taktik',
    name: 'Taktik',
    tagline: 'Adaptive undercutter',
    strategy:
      'Watches the revealed history: it aims one point under the opponent\u2019s typical winning ' +
      'bid for orders of this size, paces its capacity over the orders left, and bids keener ' +
      'near the end of a leg when spare capacity would otherwise expire worthless.',
    bid(state) {
      const { size, ceiling } = state.order;
      const ordersLeft = state.ordersTotal - state.orderIndex;
      // Capacity pacing: if capacity is scarce relative to the orders left, only take
      // small orders or orders whose ceiling pays a fat margin.
      const scarce = state.capacity < ordersLeft * 0.8;
      if (scarce && size >= 4 && ceiling < state.cost + 2 * size) return pass;
      // What has the opponent actually won similar orders for?
      const oppWins = state.history.filter(
        (e) => e.winnerBot && e.winnerBot !== undefined && e.size === size && e.winningBid !== null && e.wonByOpponent,
      );
      let wanted;
      if (oppWins.length > 0) {
        const typical = oppWins.reduce((sum, e) => sum + e.winningBid, 0) / oppWins.length;
        wanted = Math.floor(typical) - 1;
      } else {
        wanted = state.cost + 2 * size; // opening probe: a full 2 points margin per unit
      }
      wanted = Math.max(wanted, state.cost + Math.ceil(1.5 * size));
      // End of leg: leftover capacity earns nothing, so sharpen towards cost + 1.
      if (ordersLeft <= 6 && state.capacity >= size) wanted = Math.min(wanted, state.cost + size + 1);
      // Behind on score late: take the order even at a thin margin.
      if (state.score < state.opponentScore && ordersLeft <= 10) wanted = Math.min(wanted, state.cost + 1);
      return validBid(wanted, state);
    },
  },
  {
    id: 'zufall-fix',
    name: 'Zufall-fix',
    tagline: 'Seeded pseudo-random',
    strategy:
      'Passes about a quarter of orders and otherwise bids uniformly between cost+1 and the ' +
      'ceiling. Every draw is seeded from the duel seed, leg, order and seat, so a replay ' +
      'reproduces its bids exactly — random-looking, never actually random.',
    bid(state) {
      const key = `${state.seed}|zufall-fix|leg${state.leg}|order${state.orderIndex}|seat${state.seat}`;
      if (seededUnit(key + '|pass') < 0.25) return pass;
      const lo = state.cost + Math.ceil(1.2 * state.order.size);
      const hi = state.order.ceiling;
      if (hi < lo) return pass;
      return validBid(lo + Math.floor(seededUnit(key + '|bid') * (hi - lo + 1)), state);
    },
  },
  {
    id: 'waage',
    name: 'Waage',
    tagline: 'Balanced all-rounder',
    strategy:
      'Bids on every size at just under 2 points margin per unit, but protects a capacity ' +
      'reserve early in the leg so it can still answer a good late order.',
    bid(state) {
      const { size, ceiling } = state.order;
      const early = state.orderIndex < 18;
      if (early && state.capacity - size < 5 && ceiling < state.cost + 2 * size) return pass;
      return validBid(state.cost + Math.ceil(1.9 * size), state);
    },
  },
];

const byId = new Map(BOTS.map((bot) => [bot.id, bot]));

/** Look a built-in bot up by id; throws on an unknown id so typos fail loudly. */
export function getBot(id) {
  const bot = byId.get(id);
  if (!bot) throw new Error(`Unknown bot "${id}". Known bots: ${[...byId.keys()].join(', ')}`);
  return bot;
}

/**
 * Register your own bot so it appears in every screen next to the built-ins.
 * `bot` needs { id, name, bid(state) }; tagline and strategy are shown on the Developer page.
 * See README.md ("Add your own bot") for a worked example.
 */
export function registerBot(bot) {
  if (!bot || typeof bot.id !== 'string' || typeof bot.bid !== 'function') {
    throw new Error('registerBot needs { id: string, name: string, bid(state) }');
  }
  if (byId.has(bot.id)) throw new Error(`A bot with id "${bot.id}" is already registered.`);
  const entry = { tagline: 'Custom bot', strategy: '', ...bot };
  BOTS.push(entry);
  byId.set(entry.id, entry);
  return entry;
}

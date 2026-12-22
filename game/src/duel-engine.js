// BotArena duel engine: sealed-bid delivery orders, exactly as the brief lays them out.
//
// Rules implemented here (and shown in the app):
//   * A duel is one sequence of exactly 30 orders, played twice: leg 2 swaps the seats.
//   * Each order needs 1-5 capacity and has a price ceiling of 8-28 points.
//   * Each bot starts each leg with 24 capacity. Fulfilling costs 3 points per unit.
//   * Both bots see the order size, the ceiling and their own remaining capacity, then
//     submit a hidden integer bid or pass.
//   * A bid is valid only if it is above cost, at or below the ceiling, and the bot has
//     enough capacity left. An invalid bid counts as a pass and the log says why.
//   * Lowest valid bid wins; equal bids go to seat A (fixed seat priority, shown in the app).
//     The winner spends `size` capacity and earns bid - cost. No valid bid: nobody wins.
//   * Higher total profit over both legs wins the duel; equal totals are a draw.
// Everything is deterministic: the order sequence comes from the seed alone, and every
// built-in bot is a pure function of its visible state.

import { BOTS, getBot } from './bots.js';
import { hashDuelLog } from './duel-log.js';

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const MIN_SIZE = 1;
export const MAX_SIZE = 5;
export const MIN_CEILING = 8;
export const MAX_CEILING = 28;
export const TIE_SEAT = 'A'; // fixed seat priority on equal bids

/** Hash any seed (number or string) to a uint32, so "42" and 42 are the same duel. */
export function seedToUint32(seed) {
  const text = String(seed);
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return h >>> 0;
}

/** mulberry32: tiny deterministic PRNG; same seed, same stream, everywhere. */
export function mulberry32(seed) {
  let a = seedToUint32(seed);
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The 30 orders for a seed: size uniform 1-5, ceiling uniform 8-28, drawn independently.
 * A large order with a low ceiling can leave no bid above cost; that order goes to nobody.
 */
export function generateOrders(seed) {
  const next = mulberry32(seed);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    orders.push({
      size: MIN_SIZE + Math.floor(next() * (MAX_SIZE - MIN_SIZE + 1)),
      ceiling: MIN_CEILING + Math.floor(next() * (MAX_CEILING - MIN_CEILING + 1)),
    });
  }
  return orders;
}

/** Why a raw bid does or does not count. Returns { valid, bid, reason }. */
export function validateBid(raw, order, capacity) {
  const cost = COST_PER_UNIT * order.size;
  if (raw === null || raw === undefined || raw === 'pass') {
    return { valid: false, bid: null, reason: 'pass' };
  }
  if (!Number.isInteger(raw)) return { valid: false, bid: null, reason: `invalid: bid ${raw} is not an integer` };
  if (raw <= cost) return { valid: false, bid: raw, reason: `invalid: bid ${raw} is not above cost ${cost}` };
  if (raw > order.ceiling) return { valid: false, bid: raw, reason: `invalid: bid ${raw} is above ceiling ${order.ceiling}` };
  if (capacity < order.size) {
    return { valid: false, bid: raw, reason: `invalid: needs ${order.size} capacity, only ${capacity} left` };
  }
  return { valid: true, bid: raw, reason: 'valid' };
}

/** The visible state handed to one bot for one order (see bots.js for the full contract). */
function visibleState({ seed, leg, seat, orderIndex, order, capacity, score, opponentScore, history }) {
  return {
    seed: String(seed),
    leg,
    seat,
    orderIndex,
    ordersTotal: ORDERS_PER_DUEL,
    order: { size: order.size, ceiling: order.ceiling },
    cost: COST_PER_UNIT * order.size,
    capacity,
    score,
    opponentScore,
    history,
  };
}

/** History as one bot sees it: revealed entries, flagged with who won from its point of view. */
function historyFor(entries, seat) {
  return entries.map((e) => ({
    orderIndex: e.index,
    size: e.size,
    ceiling: e.ceiling,
    myBid: seat === 'A' ? e.bidA : e.bidB,
    opponentBid: seat === 'A' ? e.bidB : e.bidA,
    winningBid: e.winner === 'A' ? e.bidA : e.winner === 'B' ? e.bidB : null,
    wonByMe: e.winner === seat,
    wonByOpponent: e.winner !== null && e.winner !== seat,
    winnerBot: e.winnerBot,
    profit: e.profit,
  }));
}

/** One leg: botA in seat A, botB in seat B, both starting at 24 capacity. */
export function runLeg(botA, botB, orders, seed, leg) {
  const seats = { A: botA, B: botB };
  const capacity = { A: START_CAPACITY, B: START_CAPACITY };
  const score = { A: 0, B: 0 };
  const entries = [];

  for (let index = 0; index < orders.length; index++) {
    const order = orders[index];
    const cost = COST_PER_UNIT * order.size;
    const raw = {};
    const checked = {};
    for (const seat of ['A', 'B']) {
      const other = seat === 'A' ? 'B' : 'A';
      raw[seat] = seats[seat].bid(visibleState({
        seed, leg, seat, orderIndex: index, order,
        capacity: capacity[seat], score: score[seat], opponentScore: score[other],
        history: historyFor(entries, seat),
      }));
      checked[seat] = validateBid(raw[seat], order, capacity[seat]);
    }

    let winner = null;
    let reason;
    const a = checked.A;
    const b = checked.B;
    if (a.valid && b.valid) {
      if (a.bid < b.bid) { winner = 'A'; reason = `${botA.name} bid ${a.bid}, lower than ${botB.name}\u2019s ${b.bid}`; }
      else if (b.bid < a.bid) { winner = 'B'; reason = `${botB.name} bid ${b.bid}, lower than ${botA.name}\u2019s ${a.bid}`; }
      else { winner = TIE_SEAT; reason = `equal bids at ${a.bid} — seat ${TIE_SEAT} has fixed priority, so ${seats[TIE_SEAT].name} wins`; }
    } else if (a.valid) {
      winner = 'A';
      reason = `${botA.name} made the only valid bid (${a.bid}); ${botB.name}: ${b.reason}`;
    } else if (b.valid) {
      winner = 'B';
      reason = `${botB.name} made the only valid bid (${b.bid}); ${botA.name}: ${a.reason}`;
    } else {
      reason = `no valid bid (${botA.name}: ${a.reason}; ${botB.name}: ${b.reason}) — order goes to nobody`;
    }

    let profit = 0;
    if (winner) {
      profit = checked[winner].bid - cost;
      capacity[winner] -= order.size;
      score[winner] += profit;
    }

    entries.push({
      leg, index, size: order.size, ceiling: order.ceiling, cost,
      bidA: a.bid, bidB: b.bid,
      validA: a.valid, validB: b.valid,
      noteA: a.reason, noteB: b.reason,
      winner, winnerBot: winner ? seats[winner].id : null,
      profit,
      capacityA: capacity.A, capacityB: capacity.B,
      scoreA: score.A, scoreB: score.B,
      reason,
    });
  }

  return {
    leg,
    seatA: botA.id,
    seatB: botB.id,
    entries,
    scoreA: score.A,
    scoreB: score.B,
    capacityA: capacity.A,
    capacityB: capacity.B,
  };
}

/**
 * A full duel between two bot ids at a seed: the same 30 orders twice, seats swapped in
 * leg 2, capacity reset to 24 each leg. Returns the complete log (with its short hash),
 * which is what the arena steps through, the replay replays and the Developer page exports.
 */
export function runDuel(botAId, botBId, seed) {
  const botA = getBot(botAId);
  const botB = getBot(botBId);
  const orders = generateOrders(seed);
  const leg1 = runLeg(botA, botB, orders, seed, 1);
  const leg2 = runLeg(botB, botA, orders, seed, 2);
  const totals = {
    [botAId]: leg1.scoreA + leg2.scoreB,
    [botBId]: leg1.scoreB + leg2.scoreA,
  };
  const winner = totals[botAId] > totals[botBId] ? botAId
    : totals[botBId] > totals[botAId] ? botBId : null;
  const log = {
    kind: 'botarena-duel-log',
    version: 1,
    seed: String(seed),
    bots: [botAId, botBId],
    tieSeat: TIE_SEAT,
    startCapacity: START_CAPACITY,
    costPerUnit: COST_PER_UNIT,
    orders,
    legs: [leg1, leg2],
    totals,
    winner,
    result: winner ? `${getBot(winner).name} wins ${totals[botAId]}–${totals[botBId]}` : `Draw ${totals[botAId]}–${totals[botBId]}`,
  };
  log.hash = hashDuelLog(log);
  return log;
}

/**
 * Round-robin league over all registered bots: every pair meets twice, once in each seat
 * order (return fixture on a neighbouring seed, so the order sequence differs too).
 * League points: 3 for a duel win, 1 each for a draw. Returns ranked rows plus fixtures.
 */
export function runRoundRobin(baseSeed) {
  const rows = new Map(BOTS.map((bot) => [bot.id, {
    bot: bot.id, name: bot.name, played: 0, won: 0, drawn: 0, lost: 0,
    points: 0, scoreFor: 0, scoreAgainst: 0,
  }]));
  const fixtures = [];
  let pairIndex = 0;
  for (let i = 0; i < BOTS.length; i++) {
    for (let j = i + 1; j < BOTS.length; j++) {
      const first = BOTS[i].id;
      const second = BOTS[j].id;
      const legs = [
        { a: first, b: second, seed: String(Number(baseSeed) + pairIndex) },
        { a: second, b: first, seed: String(Number(baseSeed) + 100 + pairIndex) },
      ];
      for (const fixture of legs) {
        const log = runDuel(fixture.a, fixture.b, fixture.seed);
        fixtures.push({
          a: fixture.a, b: fixture.b, seed: fixture.seed, hash: log.hash,
          scoreA: log.totals[fixture.a], scoreB: log.totals[fixture.b], winner: log.winner,
        });
        for (const [me, other] of [[fixture.a, fixture.b], [fixture.b, fixture.a]]) {
          const row = rows.get(me);
          row.played += 1;
          row.scoreFor += log.totals[me];
          row.scoreAgainst += log.totals[other];
          if (log.winner === me) { row.won += 1; row.points += 3; }
          else if (log.winner === null) { row.drawn += 1; row.points += 1; }
          else row.lost += 1;
        }
      }
      pairIndex += 1;
    }
  }
  const table = [...rows.values()]
    .map((row) => ({ ...row, avgScore: row.played ? row.scoreFor / row.played : 0 }))
    .sort((x, y) => y.points - x.points || y.avgScore - x.avgScore || x.name.localeCompare(y.name));
  return { baseSeed: String(baseSeed), table, fixtures };
}

/** How one order turned out for the focal bot: 'won +5', 'lost', or 'nobody'. */
function focalOutcome(entry, focalId) {
  if (entry.winnerBot === focalId) return `won +${entry.profit}`;
  if (entry.winnerBot === null) return 'nobody';
  return 'lost';
}

/**
 * Version comparison: bot X and bot Y (two versions of an idea) each face the same
 * opponents on the same seeds, from the same seat. Reports both totals, the difference,
 * and every order whose outcome changed between the X-duel and the Y-duel.
 */
export function compareVersions(xId, yId, opponentIds, seeds) {
  const matches = [];
  const changedOrders = [];
  const summary = {
    [xId]: { won: 0, drawn: 0, lost: 0, score: 0 },
    [yId]: { won: 0, drawn: 0, lost: 0, score: 0 },
  };
  for (const opponentId of opponentIds) {
    for (const seed of seeds) {
      const xLog = runDuel(xId, opponentId, seed);
      const yLog = runDuel(yId, opponentId, seed);
      matches.push({
        opponent: opponentId, seed: String(seed),
        xScore: xLog.totals[xId], xAgainst: xLog.totals[opponentId], xHash: xLog.hash,
        yScore: yLog.totals[yId], yAgainst: yLog.totals[opponentId], yHash: yLog.hash,
        diff: xLog.totals[xId] - yLog.totals[yId],
      });
      for (const [id, log] of [[xId, xLog], [yId, yLog]]) {
        summary[id].score += log.totals[id];
        if (log.winner === id) summary[id].won += 1;
        else if (log.winner === null) summary[id].drawn += 1;
        else summary[id].lost += 1;
      }
      for (let leg = 0; leg < 2; leg++) {
        for (let index = 0; index < ORDERS_PER_DUEL; index++) {
          const xEntry = xLog.legs[leg].entries[index];
          const yEntry = yLog.legs[leg].entries[index];
          const xOutcome = focalOutcome(xEntry, xId);
          const yOutcome = focalOutcome(yEntry, yId);
          if (xOutcome !== yOutcome) {
            changedOrders.push({
              opponent: opponentId, seed: String(seed), leg: leg + 1, index,
              size: xEntry.size, ceiling: xEntry.ceiling, xOutcome, yOutcome,
            });
          }
        }
      }
    }
  }
  return {
    x: xId, y: yId, opponents: opponentIds, seeds: seeds.map(String),
    matches, changedOrders, summary,
    diff: summary[xId].score - summary[yId].score,
  };
}

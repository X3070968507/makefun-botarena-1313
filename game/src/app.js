// BotArena screens, all driven by the real duel engine (duel-engine.js) — no hard-coded
// results anywhere: every number on every screen comes from runDuel / runRoundRobin /
// compareVersions, or from an imported duel log whose hash has been re-checked.

import { BOTS, getBot } from './bots.js';
import { runDuel, runRoundRobin, compareVersions, START_CAPACITY } from './duel-engine.js';
import { exportDuelLogJson, importDuelLogJson } from './duel-log.js';

const $ = (id) => document.getElementById(id);
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const botName = (id) => { try { return getBot(id).name; } catch { return id; } };
const botTagline = (id) => { try { return getBot(id).tagline; } catch { return ''; } };

function fillBotSelect(select, selectedId) {
  select.innerHTML = BOTS.map((bot) =>
    `<option value="${esc(bot.id)}"${bot.id === selectedId ? ' selected' : ''}>${esc(bot.name)} — ${esc(bot.tagline)}</option>`,
  ).join('');
}

/** All 60 entries of a duel in play order: leg 1 orders 1-30, then leg 2 (seats swapped). */
const flatEntries = (log) => log.legs.flatMap((leg) => leg.entries);

/**
 * Running state after `step` revealed orders (0..60), from the log alone:
 * who sits in each seat right now, capacities and leg scores, and total scores.
 */
function stateAt(log, step) {
  const entries = flatEntries(log);
  const legIndex = step > 30 ? 1 : 0;
  const leg = log.legs[legIndex];
  const revealed = entries.slice(0, step);
  const inLeg = revealed.filter((e) => e.leg === legIndex + 1);
  const last = inLeg[inLeg.length - 1];
  const total = { [log.bots[0]]: 0, [log.bots[1]]: 0 };
  for (const e of revealed) if (e.winnerBot) total[e.winnerBot] += e.profit;
  return {
    leg: legIndex + 1,
    seatA: leg.seatA,
    seatB: leg.seatB,
    capacityA: last ? last.capacityA : START_CAPACITY,
    capacityB: last ? last.capacityB : START_CAPACITY,
    legScoreA: last ? last.scoreA : 0,
    legScoreB: last ? last.scoreB : 0,
    total,
    current: step > 0 ? entries[step - 1] : null,
    next: step < entries.length ? entries[step] : null,
    finished: step >= entries.length,
  };
}

function botCardHtml({ seat, botId, bid, note, capacity, legScore, totalScore, isWinner }) {
  const bidHtml = bid === undefined ? '<span class="muted">sealed…</span>'
    : bid === null ? '<span class="pass">pass</span>'
    : `${bid} pts`;
  return `
    <div class="seat">SEAT ${seat}${seat === 'A' ? ' · WINS EQUAL BIDS' : ''}</div>
    <div class="name">${esc(botName(botId))}</div>
    <div class="tagline">${esc(botTagline(botId))}</div>
    <div class="bid">Bid: ${bidHtml}</div>
    ${note && note !== 'valid' ? `<div class="muted">${esc(note)}</div>` : ''}
    <div class="stat-row"><span>Capacity left</span><b>${capacity} / ${START_CAPACITY}</b></div>
    <div class="bar"><div style="width:${(capacity / START_CAPACITY) * 100}%"></div></div>
    <div class="stat-row"><span>Leg score</span><b>${legScore}</b></div>
    <div class="stat-row"><span>Duel total</span><b>${totalScore}</b></div>
    ${isWinner ? '<div class="stat-row"><span></span><b style="color:var(--good)">★ won this order</b></div>' : ''}`;
}

function orderCardHtml(log, state) {
  const entry = state.current;
  const shown = entry || state.next;
  if (!shown) {
    return `<div class="kicker">DUEL FINISHED</div>
      <div class="big">${esc(log.result)}</div>
      <div class="detail">Seed ${esc(log.seed)} · log hash <b>${esc(log.hash)}</b><br>
      Same seed + same bots always replay to this exact log.</div>`;
  }
  const verdict = entry
    ? (entry.winner
      ? `<div class="verdict">${esc(botName(entry.winnerBot))} wins +${entry.profit} pts</div>`
      : '<div class="verdict none">No valid bid — order goes to nobody</div>')
    : '<div class="verdict" style="color:var(--muted)">Bids sealed — step to reveal</div>';
  return `
    <div class="kicker">LEG ${shown.leg} · ORDER ${shown.index + 1} / 30${shown.leg === 2 ? ' · SEATS SWAPPED' : ''}</div>
    <div class="big">Size ${shown.size} · Ceiling ${shown.ceiling}</div>
    <div class="detail">Needs ${shown.size} capacity · fulfilling cost ${shown.cost} pts (3/unit)<br>
    A valid bid must be &gt; ${shown.cost} and &le; ${shown.ceiling}. Lowest valid bid wins.</div>
    ${verdict}`;
}

function renderDuel(prefix, log, step) {
  const state = stateAt(log, step);
  const entry = state.current;
  // Before leg 2 starts (step exactly 30) keep showing leg 1's final state.
  const view = step === 30 ? stateAt(log, 30) : state;
  const cardA = $(`${prefix}-card-a`);
  const cardB = $(`${prefix}-card-b`);
  cardA.innerHTML = botCardHtml({
    seat: 'A', botId: view.seatA,
    bid: entry && entry.leg === view.leg ? entry.bidA : undefined,
    note: entry && entry.leg === view.leg ? entry.noteA : '',
    capacity: view.capacityA, legScore: view.legScoreA,
    totalScore: view.total[view.seatA], isWinner: !!(entry && entry.winner === 'A'),
  });
  cardB.innerHTML = botCardHtml({
    seat: 'B', botId: view.seatB,
    bid: entry && entry.leg === view.leg ? entry.bidB : undefined,
    note: entry && entry.leg === view.leg ? entry.noteB : '',
    capacity: view.capacityB, legScore: view.legScoreB,
    totalScore: view.total[view.seatB], isWinner: !!(entry && entry.winner === 'B'),
  });
  cardA.classList.toggle('winner', !!(entry && entry.winner === 'A'));
  cardB.classList.toggle('winner', !!(entry && entry.winner === 'B'));
  $(`${prefix}-order`).innerHTML = orderCardHtml(log, view);
  return view;
}

function logTableHtml(log, revealUpTo) {
  const rows = flatEntries(log).map((e, i) => {
    if (i >= revealUpTo) return '';
    const bid = (value, valid) => value === null ? '<td class="pass">pass</td>'
      : `<td class="${valid ? '' : 'pass'}">${value}${valid ? '' : ' ✗'}</td>`;
    return `<tr class="${e.leg === 2 ? 'leg2' : ''}${i === revealUpTo - 1 ? ' current' : ''}">
      <td>L${e.leg} #${e.index + 1}</td><td>${e.size}</td><td>${e.ceiling}</td><td>${e.cost}</td>
      ${bid(e.bidA, e.validA)}${bid(e.bidB, e.validB)}
      <td class="${e.winner ? 'win' : 'pass'}">${e.winner ? `${esc(botName(e.winnerBot))} +${e.profit}` : 'nobody'}</td>
      <td>${e.capacityA} / ${e.capacityB}</td><td>${e.scoreA} – ${e.scoreB}</td>
      <td class="muted">${esc(e.reason)}</td></tr>`;
  }).join('');
  return `<thead><tr><th>Order</th><th>Size</th><th>Ceiling</th><th>Cost</th>
    <th>Seat A bid</th><th>Seat B bid</th><th>Winner</th><th>Capacity A/B</th><th>Leg score</th><th>Why</th></tr></thead>
    <tbody>${rows}</tbody>`;
}

const seedLineHtml = (log, extra = '') =>
  `<span>Seed <b>${esc(log.seed)}</b></span>
   <span>Log hash <span class="hash">${esc(log.hash)}</span></span>
   <span>${esc(botName(log.bots[0]))} vs ${esc(botName(log.bots[1]))}</span>
   <span class="muted">${esc(log.result)}</span>${extra}`;

// ---- Tabs -----------------------------------------------------------------
function showTab(name) {
  document.querySelectorAll('.tab').forEach((tab) => tab.classList.toggle('is-active', tab.dataset.tab === name));
  document.querySelectorAll('.screen').forEach((screen) =>
    screen.classList.toggle('is-active', screen.id === `screen-${name}`));
}
document.querySelectorAll('.tab').forEach((tab) => tab.addEventListener('click', () => showTab(tab.dataset.tab)));

// ---- 1. Arena --------------------------------------------------------------
const arena = { log: null, step: 0, timer: null };

function arenaRender() {
  renderDuel('arena', arena.log, arena.step);
  $('arena-seedline').innerHTML = seedLineHtml(arena.log,
    `<span class="muted">order ${Math.min(arena.step, 60)} / 60 revealed</span>`);
  $('arena-progress').textContent = `— ${arena.step} of 60 orders revealed`;
  $('arena-log').innerHTML = logTableHtml(arena.log, arena.step);
  const scroller = $('arena-log').closest('.log-scroll');
  scroller.scrollTop = scroller.scrollHeight;
  $('arena-back').disabled = arena.step === 0;
  $('arena-step').disabled = arena.step >= 60;
  $('arena-play').innerHTML = arena.timer ? '&#10073;&#10073; Pause' : '&#9654; Play';
}

function arenaStop() {
  if (arena.timer) { clearInterval(arena.timer); arena.timer = null; }
}

function arenaNewDuel() {
  arenaStop();
  arena.log = runDuel($('arena-bot-a').value, $('arena-bot-b').value, $('arena-seed').value.trim() || '42');
  arena.step = 0;
  arenaRender();
}

$('arena-new').addEventListener('click', arenaNewDuel);
$('arena-step').addEventListener('click', () => { arenaStop(); arena.step = Math.min(60, arena.step + 1); arenaRender(); });
$('arena-back').addEventListener('click', () => { arenaStop(); arena.step = Math.max(0, arena.step - 1); arenaRender(); });
$('arena-reset').addEventListener('click', () => { arenaStop(); arena.step = 0; arenaRender(); });
$('arena-play').addEventListener('click', () => {
  if (arena.timer) { arenaStop(); arenaRender(); return; }
  if (arena.step >= 60) arena.step = 0;
  arena.timer = setInterval(() => {
    arena.step += 1;
    if (arena.step >= 60) arenaStop();
    arenaRender();
  }, 650);
  arenaRender();
});

// ---- 2. Replay --------------------------------------------------------------
const replay = { log: null, step: 1 }; // step = orders revealed; slider picks the order shown

function replayRender() {
  const log = replay.log;
  const entry = flatEntries(log)[replay.step - 1];
  renderDuel('replay', log, replay.step);
  $('replay-seedline').innerHTML = seedLineHtml(log);
  $('replay-slider').value = String(replay.step - 1);
  $('replay-prev').disabled = replay.step <= 1;
  $('replay-next').disabled = replay.step >= 60;
  const seatName = (seat) => botName(seat === 'A' ? log.legs[entry.leg - 1].seatA : log.legs[entry.leg - 1].seatB);
  $('replay-why').innerHTML = `
    <h2>Leg ${entry.leg}, order ${entry.index + 1}: why ${entry.winner ? `${esc(botName(entry.winnerBot))} won` : 'nobody won'}</h2>
    <p>Order: size <b>${entry.size}</b>, ceiling <b>${entry.ceiling}</b>, cost <b>${entry.cost}</b>.
    ${esc(seatName('A'))} (seat A) bid <b>${entry.bidA ?? 'pass'}</b> (${esc(entry.noteA)});
    ${esc(seatName('B'))} (seat B) bid <b>${entry.bidB ?? 'pass'}</b> (${esc(entry.noteB)}).</p>
    <p>${esc(entry.reason)}.${entry.winner
      ? ` Profit ${entry.winner === 'A' ? entry.bidA : entry.bidB} − ${entry.cost} = <b>+${entry.profit}</b>,
          capacity spent ${entry.size}.`
      : ' No capacity spent, no profit.'}
    Capacity after: A ${entry.capacityA}, B ${entry.capacityB}. Leg score: ${entry.scoreA} – ${entry.scoreB}.</p>`;
  $('replay-log').innerHTML = logTableHtml(log, 60);
  const current = $('replay-log').querySelector('tr.current');
  // Highlight the selected order even though the whole log is visible in replay.
  $('replay-log').querySelectorAll('tbody tr').forEach((row, i) =>
    row.classList.toggle('current', i === replay.step - 1));
  if (current) current.scrollIntoView({ block: 'nearest' });
}

function replayLoad(log) {
  replay.log = log;
  replay.step = 1;
  replayRender();
}

$('replay-load').addEventListener('click', () => {
  replayLoad(runDuel($('replay-bot-a').value, $('replay-bot-b').value, $('replay-seed').value.trim() || '42'));
});
$('replay-prev').addEventListener('click', () => { replay.step = Math.max(1, replay.step - 1); replayRender(); });
$('replay-next').addEventListener('click', () => { replay.step = Math.min(60, replay.step + 1); replayRender(); });
$('replay-slider').addEventListener('input', (event) => { replay.step = Number(event.target.value) + 1; replayRender(); });

// ---- 3. Leaderboard ----------------------------------------------------------
function leagueRender() {
  const { baseSeed, table, fixtures } = runRoundRobin($('league-seed').value.trim() || '2026');
  $('league-table').innerHTML = `
    <table class="data"><thead><tr><th>#</th><th>Bot</th><th class="num">Played</th>
    <th class="num">W</th><th class="num">D</th><th class="num">L</th><th class="num">Points</th>
    <th class="num">Avg score</th><th class="num">For</th><th class="num">Against</th></tr></thead>
    <tbody>${table.map((row, i) => `<tr class="${i === 0 ? 'top' : ''}">
      <td>${i + 1}</td><td><b>${esc(row.name)}</b> <span class="muted">${esc(botTagline(row.bot))}</span></td>
      <td class="num">${row.played}</td><td class="num">${row.won}</td><td class="num">${row.drawn}</td>
      <td class="num">${row.lost}</td><td class="num"><b>${row.points}</b></td>
      <td class="num">${row.avgScore.toFixed(1)}</td><td class="num">${row.scoreFor}</td>
      <td class="num">${row.scoreAgainst}</td></tr>`).join('')}</tbody></table>
    <p class="muted">League seed ${esc(baseSeed)}: fixture seeds are ${esc(baseSeed)}+pair and
    ${esc(String(Number(baseSeed) + 100))}+pair for the return fixture with seats swapped.
    Same league seed, same table, every time.</p>`;
  $('league-fixtures').innerHTML = `
    <table class="data"><thead><tr><th>Seat A bot</th><th>Seat B bot</th><th>Seed</th>
    <th class="num">Score</th><th>Winner</th><th>Log hash</th></tr></thead>
    <tbody>${fixtures.map((f) => `<tr><td>${esc(botName(f.a))}</td><td>${esc(botName(f.b))}</td>
      <td>${esc(f.seed)}</td><td class="num">${f.scoreA} – ${f.scoreB}</td>
      <td>${f.winner ? esc(botName(f.winner)) : 'Draw'}</td>
      <td><code>${esc(f.hash)}</code></td></tr>`).join('')}</tbody></table>`;
}
$('league-run').addEventListener('click', leagueRender);

// ---- 4. Version comparison ----------------------------------------------------
function compareRender() {
  const xId = $('compare-x').value;
  const yId = $('compare-y').value;
  const opponents = BOTS.map((b) => b.id).filter((id) => id !== xId && id !== yId);
  const seeds = $('compare-seeds').value.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  $('compare-opponents').textContent = opponents.length
    ? `Same ${opponents.length} opponents for both: ${opponents.map(botName).join(', ')}`
    : 'Pick two different versions.';
  if (!opponents.length || !seeds.length) return;
  const result = compareVersions(xId, yId, opponents, seeds);
  const sx = result.summary[xId];
  const sy = result.summary[yId];
  const diffClass = result.diff > 0 ? 'diff-pos' : result.diff < 0 ? 'diff-neg' : '';
  $('compare-summary').innerHTML = `
    <h2>${esc(botName(xId))} (X) vs ${esc(botName(yId))} (Y)</h2>
    <p>Against ${opponents.map(botName).join(', ')} on seeds ${seeds.map(esc).join(', ')}
    (${result.matches.length} duels each, same seat, same order sequences):
    X scored <b>${sx.score}</b> (${sx.won}W ${sx.drawn}D ${sx.lost}L),
    Y scored <b>${sy.score}</b> (${sy.won}W ${sy.drawn}D ${sy.lost}L).
    Difference X − Y: <span class="${diffClass}">${result.diff > 0 ? '+' : ''}${result.diff} points</span>.
    ${result.changedOrders.length} of ${result.matches.length * 60} orders changed outcome.</p>`;
  $('compare-matches').innerHTML = `
    <table class="data"><thead><tr><th>Opponent</th><th>Seed</th>
    <th class="num">X score</th><th class="num">Y score</th><th class="num">Diff X−Y</th>
    <th>X log hash</th><th>Y log hash</th></tr></thead>
    <tbody>${result.matches.map((m) => `<tr><td>${esc(botName(m.opponent))}</td><td>${esc(m.seed)}</td>
      <td class="num">${m.xScore} – ${m.xAgainst}</td><td class="num">${m.yScore} – ${m.yAgainst}</td>
      <td class="num ${m.diff > 0 ? 'diff-pos' : m.diff < 0 ? 'diff-neg' : ''}">${m.diff > 0 ? '+' : ''}${m.diff}</td>
      <td><code>${esc(m.xHash)}</code></td><td><code>${esc(m.yHash)}</code></td></tr>`).join('')}</tbody></table>`;
  const shown = result.changedOrders.slice(0, 60);
  $('compare-changed').innerHTML = result.changedOrders.length ? `
    <table class="data"><thead><tr><th>Opponent</th><th>Seed</th><th>Leg</th><th>Order</th>
    <th>Size</th><th>Ceiling</th><th>X outcome</th><th>Y outcome</th></tr></thead>
    <tbody>${shown.map((c) => `<tr><td>${esc(botName(c.opponent))}</td><td>${esc(c.seed)}</td>
      <td>${c.leg}</td><td>${c.index + 1}</td><td>${c.size}</td><td>${c.ceiling}</td>
      <td>${esc(c.xOutcome)}</td><td>${esc(c.yOutcome)}</td></tr>`).join('')}</tbody></table>
    ${result.changedOrders.length > shown.length
      ? `<p class="muted">Showing first ${shown.length} of ${result.changedOrders.length} changed orders.</p>` : ''}`
    : '<p>No order changed outcome — the two versions played identically on these seeds.</p>';
}
$('compare-run').addEventListener('click', compareRender);
$('compare-x').addEventListener('change', compareRender);
$('compare-y').addEventListener('change', compareRender);

// ---- 5. Developer --------------------------------------------------------------
$('dev-interface').textContent = `// A bot: { id, name, tagline, strategy, bid(state) }
// bid(state) is called once per order and returns an integer bid, or null to pass.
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
}`;

$('dev-add-bot').textContent = `import { registerBot } from './src/bots.js';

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
});`;

$('dev-bots').innerHTML = BOTS.map((bot) => `
  <div class="bot-tile"><div class="name">${esc(bot.name)}</div>
  <div class="tagline">${esc(bot.tagline)}</div><p>${esc(bot.strategy)}</p></div>`).join('');

$('dev-export').addEventListener('click', () => {
  $('dev-json').value = exportDuelLogJson(arena.log);
  $('dev-status').textContent =
    `Exported ${botName(arena.log.bots[0])} vs ${botName(arena.log.bots[1])}, seed ${arena.log.seed}, hash ${arena.log.hash}.`;
});
$('dev-download').addEventListener('click', () => {
  const blob = new Blob([exportDuelLogJson(arena.log)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `botarena-duel-seed-${arena.log.seed}-${arena.log.hash}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
});

function importLogText(text) {
  try {
    const log = importDuelLogJson(text);
    arena.log = log;
    arena.step = 60;
    arenaRender();
    replayLoad(log);
    replay.step = 60;
    replayRender();
    showTab('replay');
    $('dev-status').textContent = `Imported and hash-verified: seed ${log.seed}, hash ${log.hash}. Now replaying it.`;
  } catch (err) {
    $('dev-status').textContent = `Import refused: ${err.message}`;
  }
}
$('dev-import-text').addEventListener('click', () => importLogText($('dev-json').value));
$('dev-import-file').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  if (file) importLogText(await file.text());
});

// ---- Boot + screenshot staging (?shot=arena|replay|leaderboard|compare&seed=42) ----
fillBotSelect($('arena-bot-a'), 'taktik');
fillBotSelect($('arena-bot-b'), 'waage');
fillBotSelect($('replay-bot-a'), 'marge');
fillBotSelect($('replay-bot-b'), 'zufall-fix');
fillBotSelect($('compare-x'), 'taktik');
fillBotSelect($('compare-y'), 'waage');

const params = new URLSearchParams(location.search);
const shotSeed = params.get('seed');
if (shotSeed) {
  $('arena-seed').value = shotSeed;
  $('replay-seed').value = shotSeed;
}
arenaNewDuel();
replayLoad(runDuel($('replay-bot-a').value, $('replay-bot-b').value, $('replay-seed').value));
leagueRender();
compareRender();

const shot = params.get('shot');
if (shot === 'arena') { showTab('arena'); arena.step = 12; arenaRender(); }
else if (shot === 'replay') { showTab('replay'); replay.step = 14; replayRender(); }
else if (shot === 'leaderboard') { showTab('leaderboard'); }
else if (shot === 'compare') { showTab('compare'); }

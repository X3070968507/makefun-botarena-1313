// Duel log identity: canonical JSON, the short log hash, and JSON export / import of a full duel.
// A duel log is plain data (seed, bots, orders, both legs, totals), so it can be exported,
// shared, imported again and replayed order by order without re-running the bots.

/** JSON with object keys sorted at every depth: one spelling per value, so hashes are stable. */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

/** cyrb53: a small deterministic 53-bit string hash (public-domain algorithm by bryc). */
function cyrb53(text, seed = 0) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/**
 * The short hash of a duel log: 12 hex characters over the canonical log without its own
 * `hash` field. Same seed and same bots always produce the same log, hence the same hash;
 * changing any bid, winner or score changes it.
 */
export function hashDuelLog(log) {
  const { hash, ...rest } = log;
  const a = cyrb53(canonicalJson(rest), 0xB07A);
  const b = cyrb53(canonicalJson(rest), 0xA12E);
  return (a.toString(16).padStart(14, '0') + b.toString(16).padStart(14, '0')).slice(0, 12);
}

/** Export a full duel log as pretty JSON text (what the Developer page downloads / copies). */
export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

/**
 * Import a duel log from JSON text. Validates the shape and re-checks the hash, so a tampered
 * or truncated log is refused with a readable reason instead of replaying nonsense.
 * Returns the log object; throws Error with a user-facing message on any problem.
 */
export function importDuelLogJson(text) {
  let log;
  try {
    log = JSON.parse(text);
  } catch {
    throw new Error('That is not valid JSON.');
  }
  if (!log || typeof log !== 'object') throw new Error('The log must be a JSON object.');
  if (log.kind !== 'botarena-duel-log') throw new Error('Missing kind: "botarena-duel-log" — not a BotArena duel log.');
  if (!Array.isArray(log.bots) || log.bots.length !== 2) throw new Error('The log needs exactly two bot ids in "bots".');
  if (!Array.isArray(log.orders) || log.orders.length !== 30) throw new Error('The log needs exactly 30 orders.');
  if (!Array.isArray(log.legs) || log.legs.length !== 2) throw new Error('The log needs exactly two legs.');
  for (const leg of log.legs) {
    if (!leg || !Array.isArray(leg.entries) || leg.entries.length !== 30) {
      throw new Error('Each leg needs exactly 30 entries, one per order.');
    }
  }
  if (typeof log.hash !== 'string') throw new Error('The log has no hash to verify.');
  const actual = hashDuelLog(log);
  if (actual !== log.hash) {
    throw new Error(`Hash mismatch: log says ${log.hash}, its contents hash to ${actual}. The log was changed after export.`);
  }
  return log;
}

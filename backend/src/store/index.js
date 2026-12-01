// Storage: Postgres when DATABASE_URL is set, otherwise in-memory.
// Both expose the same interface:
//   init(), close(), kind
//   recordEvents(events, cursor?) -> { inserted, duplicates }   (idempotent on (txHash, logIndex);
//                                     cursor, if given, is saved atomically with the events)
//   getCursor() -> { block, hash } | null      setCursor({ block, hash })
//   deleteFromBlock(n) -> removed               (reorg rollback: drops events with block >= n)
//   snapshot() -> { launches, trades, bets, settlements, claims }
//   counts() -> { events, byName }
// Addresses are checksummed 0x strings, amounts are decimal wei strings, ts are unix seconds.
import pg from 'pg';
import { eventKey, toTypedRow } from '../events.js';

const TABLES = ['launches', 'trades', 'bets', 'settlements', 'claims'];

// ---------------------------------------------------------------- memory
export class MemoryStore {
  kind = 'memory';
  constructor() {
    this.events = new Map();
    this.tables = Object.fromEntries(TABLES.map((t) => [t, []]));
    this.cursor = null;
  }
  async init() {}
  async close() {}
  async recordEvents(events, cursor) {
    let inserted = 0, duplicates = 0;
    for (const ev of events) {
      const key = eventKey(ev);
      if (this.events.has(key)) { duplicates++; continue; }
      this.events.set(key, ev);
      const typed = toTypedRow(ev);
      if (typed) this.tables[typed.table].push(typed.row);
      inserted++;
    }
    if (cursor) this.cursor = { ...cursor };
    return { inserted, duplicates };
  }
  async getCursor() { return this.cursor ? { ...this.cursor } : null; }
  async setCursor(cursor) { this.cursor = cursor ? { ...cursor } : null; }
  async deleteFromBlock(n) {
    let removed = 0;
    for (const [k, ev] of this.events) if (ev.blockNumber >= n) { this.events.delete(k); removed++; }
    for (const t of TABLES) this.tables[t] = this.tables[t].filter((r) => r.block_number < n);
    return removed;
  }
  async snapshot() {
    return Object.fromEntries(TABLES.map((t) => [t, [...this.tables[t]]]));
  }
  async counts() {
    const byName = {};
    for (const ev of this.events.values()) byName[ev.name] = (byName[ev.name] || 0) + 1;
    return { events: this.events.size, byName };
  }
}

// ---------------------------------------------------------------- postgres
// Tables are prefixed stv_ so they never collide with the legacy pre-port tables.
const PK = 'tx_hash TEXT NOT NULL, log_index INT NOT NULL, block_number BIGINT NOT NULL, ts BIGINT NOT NULL';
const W = 'NUMERIC(78,0)';
const SCHEMA = `
CREATE TABLE IF NOT EXISTS stv_indexer_state (key TEXT PRIMARY KEY, value JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS stv_events (
  tx_hash TEXT NOT NULL, log_index INT NOT NULL, block_number BIGINT NOT NULL, block_hash TEXT, ts BIGINT,
  name TEXT NOT NULL, args JSONB NOT NULL, inserted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS stv_events_block_idx ON stv_events(block_number);
CREATE TABLE IF NOT EXISTS stv_launches (${PK},
  token TEXT NOT NULL, creator TEXT NOT NULL, name TEXT, symbol TEXT, uri TEXT, target_mcap ${W},
  launch_ts BIGINT, deadline BIGINT, reveal_end BIGINT, bond ${W}, platform_fee ${W},
  PRIMARY KEY (tx_hash, log_index));
CREATE INDEX IF NOT EXISTS stv_launches_token_idx ON stv_launches(token);
CREATE INDEX IF NOT EXISTS stv_launches_creator_idx ON stv_launches(creator);
CREATE TABLE IF NOT EXISTS stv_trades (${PK},
  token TEXT NOT NULL, trader TEXT NOT NULL, is_buy BOOLEAN NOT NULL, native_amount ${W} NOT NULL, token_amount ${W} NOT NULL,
  platform_fee ${W}, creator_fee ${W}, virtual_native ${W}, virtual_tokens ${W}, mcap ${W},
  PRIMARY KEY (tx_hash, log_index));
CREATE INDEX IF NOT EXISTS stv_trades_token_idx ON stv_trades(token);
CREATE TABLE IF NOT EXISTS stv_bets (${PK},
  kind TEXT NOT NULL, token TEXT NOT NULL, bettor TEXT NOT NULL, commitment TEXT, side SMALLINT, amount ${W} NOT NULL,
  PRIMARY KEY (tx_hash, log_index));
CREATE INDEX IF NOT EXISTS stv_bets_token_idx ON stv_bets(token);
CREATE INDEX IF NOT EXISTS stv_bets_bettor_idx ON stv_bets(bettor);
CREATE TABLE IF NOT EXISTS stv_settlements (${PK},
  token TEXT NOT NULL, survived BOOLEAN NOT NULL, twap_mcap ${W}, target_mcap ${W},
  survive_pool ${W}, die_pool ${W}, bonus_pool ${W}, unrevealed ${W},
  PRIMARY KEY (tx_hash, log_index));
CREATE TABLE IF NOT EXISTS stv_claims (${PK},
  token TEXT NOT NULL, recipient TEXT NOT NULL, kind SMALLINT NOT NULL, amount ${W} NOT NULL,
  PRIMARY KEY (tx_hash, log_index));
CREATE INDEX IF NOT EXISTS stv_claims_recipient_idx ON stv_claims(recipient);
`;

const SNAPSHOT_LIMIT = 20_000;
const NUMERIC_INT = ['ts', 'block_number', 'log_index', 'launch_ts', 'deadline', 'reveal_end', 'side', 'kind'];
const WEI = ['target_mcap', 'bond', 'platform_fee', 'native_amount', 'token_amount', 'creator_fee', 'virtual_native', 'virtual_tokens', 'mcap', 'amount', 'twap_mcap', 'survive_pool', 'die_pool', 'bonus_pool', 'unrevealed'];

// pg returns BIGINT/NUMERIC as strings; small ints become numbers, wei stays a string.
export function normRow(r) {
  const out = { ...r };
  for (const k of NUMERIC_INT) if (out[k] != null) out[k] = Number(out[k]);
  for (const k of WEI) if (out[k] != null) out[k] = String(out[k]);
  return out;
}

export class PostgresStore {
  kind = 'postgres';
  constructor(url, log) {
    const ssl = /sslmode=disable/.test(url) || /localhost|127\.0\.0\.1|\.railway\.internal/.test(url) ? false : { rejectUnauthorized: false };
    this.pool = new pg.Pool({ connectionString: url, ssl, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 10_000 });
    this.pool.on('error', (err) => log?.error({ err }, 'pg pool error'));
  }
  async init() { await this.pool.query(SCHEMA); }
  async close() { await this.pool.end(); }

  async recordEvents(events, cursor) {
    const client = await this.pool.connect();
    let inserted = 0, duplicates = 0;
    try {
      await client.query('BEGIN');
      for (const ev of events) {
        const ins = await client.query(
          'INSERT INTO stv_events(tx_hash, log_index, block_number, block_hash, ts, name, args) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING',
          [ev.txHash, ev.logIndex, ev.blockNumber, ev.blockHash, ev.ts, ev.name, JSON.stringify(ev.args)],
        );
        if (ins.rowCount === 0) { duplicates++; continue; }
        inserted++;
        const typed = toTypedRow(ev);
        if (typed) {
          const cols = Object.keys(typed.row);
          await client.query(
            `INSERT INTO stv_${typed.table}(${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) ON CONFLICT DO NOTHING`,
            cols.map((c) => typed.row[c]),
          );
        }
      }
      if (cursor) await this.#saveCursor(client, cursor);
      await client.query('COMMIT');
      return { inserted, duplicates };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  #saveCursor(q, cursor) {
    return q.query(
      `INSERT INTO stv_indexer_state(key, value) VALUES ('cursor', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [JSON.stringify(cursor)],
    );
  }
  async getCursor() {
    const r = await this.pool.query(`SELECT value FROM stv_indexer_state WHERE key = 'cursor'`);
    return r.rows[0]?.value ?? null;
  }
  async setCursor(cursor) {
    if (!cursor) { await this.pool.query(`DELETE FROM stv_indexer_state WHERE key = 'cursor'`); return; }
    await this.#saveCursor(this.pool, cursor);
  }
  async deleteFromBlock(n) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const r = await client.query('DELETE FROM stv_events WHERE block_number >= $1', [n]);
      for (const t of TABLES) await client.query(`DELETE FROM stv_${t} WHERE block_number >= $1`, [n]);
      await client.query('COMMIT');
      return r.rowCount;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async snapshot() {
    const q = (t) => this.pool.query(`SELECT * FROM stv_${t} ORDER BY block_number DESC, log_index DESC LIMIT ${SNAPSHOT_LIMIT}`).then((r) => r.rows.map(normRow));
    const rows = await Promise.all(TABLES.map(q));
    return Object.fromEntries(TABLES.map((t, i) => [t, rows[i]]));
  }

  async counts() {
    const r = await this.pool.query('SELECT name, count(*)::int AS n FROM stv_events GROUP BY name');
    const byName = Object.fromEntries(r.rows.map((x) => [x.name, x.n]));
    return { events: Object.values(byName).reduce((a, b) => a + b, 0), byName };
  }
}

export async function createStore(cfg, log) {
  if (!cfg.databaseUrl) {
    log.info('DATABASE_URL not set; using in-memory store (data is lost on restart, the indexer re-syncs from DEPLOY_BLOCK)');
    return new MemoryStore();
  }
  const store = new PostgresStore(cfg.databaseUrl, log);
  try {
    await store.init();
    log.info('postgres store ready (tables ensured)');
    return store;
  } catch (err) {
    log.error({ err: err.message }, 'postgres init failed; falling back to in-memory store');
    await store.close().catch(() => {});
    return new MemoryStore();
  }
}

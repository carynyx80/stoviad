// Polling log indexer for the Stoxhome contract.
//
// Each tick:
//   1. head = eth_blockNumber; safe = head - CONFIRMATIONS (only confirmed blocks are indexed).
//   2. Reorg check: if the block hash saved with the cursor no longer matches the chain, roll back
//      REORG_DEPTH blocks (delete their events) and re-index them. Inserts are idempotent on
//      (txHash, logIndex), so replaying a range is always safe.
//   3. eth_getLogs(address = STOVIA_ADDRESS) over [cursor+1, safe] in chunks of at most
//      MAX_BLOCK_RANGE blocks (the range halves automatically if the RPC rejects it), decode with
//      viem, attach block timestamps, store, and advance the cursor atomically with the events.
// Errors never crash the process: the loop backs off exponentially (up to 60s) and retries.
import { zeroAddress } from 'viem';
import { decodeLog } from './events.js';

const MAX_BACKOFF_MS = 60_000;
const sleep = (ms, signal) => new Promise((resolve) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
});

const isRangeError = (err) => /range|too many|limit|exceed|10000|query returned more|block range|response size/i.test(`${err?.message} ${err?.details ?? ''} ${err?.cause?.message ?? ''}`);

export class Indexer {
  constructor({ cfg, store, client, log, onData }) {
    this.cfg = cfg;
    this.store = store;
    this.client = client;
    this.log = log;
    this.onData = onData ?? (() => {});
    this.range = cfg.maxBlockRange;
    this.state = { running: false, indexedBlock: null, headBlock: null, safeBlock: null, lastError: null, lastErrorAt: null, lastSyncAt: null, events: 0, reorgs: 0 };
    this.abort = null;
    this.loopPromise = null;
  }

  status() {
    const s = this.state;
    return { ...s, lagBlocks: s.safeBlock != null && s.indexedBlock != null ? Math.max(0, s.safeBlock - s.indexedBlock) : null, maxBlockRange: this.range };
  }

  async start() {
    if (this.loopPromise) return;
    const cursor = await this.store.getCursor().catch(() => null);
    this.state.indexedBlock = cursor?.block ?? null;
    if (this.cfg.stoviaAddress === zeroAddress) {
      this.log?.warn('STOVIA_ADDRESS not set (contract not deployed yet): indexer idle');
      return;
    }
    this.abort = new AbortController();
    this.state.running = true;
    this.loopPromise = this.#loop(this.abort.signal);
  }

  async stop() {
    this.abort?.abort();
    await this.loopPromise?.catch(() => {});
    this.loopPromise = null;
    this.state.running = false;
  }

  async #loop(signal) {
    let backoff = this.cfg.pollMs;
    while (!signal.aborted) {
      try {
        await this.tick();
        if (this.state.lastError) this.log?.info('indexer recovered');
        this.state.lastError = null;
        backoff = this.cfg.pollMs;
        await sleep(this.cfg.pollMs, signal);
      } catch (err) {
        this.state.lastError = err?.shortMessage || err?.message || String(err);
        this.state.lastErrorAt = new Date().toISOString();
        backoff = Math.min(MAX_BACKOFF_MS, Math.max(this.cfg.pollMs, backoff * 2));
        this.log?.warn({ err: this.state.lastError, retryInMs: backoff }, 'indexer tick failed');
        await sleep(backoff, signal);
      }
    }
  }

  /** One sync pass up to the current safe head. Exposed for tests. Returns the number of events stored. */
  async tick() {
    const { client, store, cfg } = this;
    const head = Number(await client.getBlockNumber());
    const safe = head - cfg.confirmations;
    this.state.headBlock = head;
    this.state.safeBlock = safe;

    let cursor = await store.getCursor();
    if (cursor?.hash && cursor.block <= head) {
      const blk = await client.getBlock({ blockNumber: BigInt(cursor.block) });
      if (blk?.hash && blk.hash.toLowerCase() !== cursor.hash.toLowerCase()) {
        const back = Math.max(cfg.deployBlock - 1, cursor.block - cfg.reorgDepth);
        const removed = await store.deleteFromBlock(back + 1);
        cursor = { block: back, hash: null };
        await store.setCursor(cursor);
        this.state.reorgs++;
        this.log?.warn({ at: cursor.block, rewoundTo: back, removed }, 'reorg detected; rolled back');
        if (removed) this.onData();
      }
    }

    let from = cursor ? cursor.block + 1 : cfg.deployBlock;
    let stored = 0;
    while (from <= safe) {
      const to = Math.min(from + this.range - 1, safe);
      let logs;
      try {
        logs = await client.getLogs({ address: cfg.stoviaAddress, fromBlock: BigInt(from), toBlock: BigInt(to) });
      } catch (err) {
        if (isRangeError(err) && this.range > 1) {
          this.range = Math.max(1, Math.floor(this.range / 2));
          this.log?.warn({ range: this.range }, 'getLogs range rejected; shrinking');
          continue;
        }
        throw err;
      }
      const events = await this.#decode(logs);
      const toBlock = await client.getBlock({ blockNumber: BigInt(to) });
      const next = { block: to, hash: toBlock?.hash ? toBlock.hash.toLowerCase() : null };
      const { inserted } = await store.recordEvents(events, next);
      stored += inserted;
      this.state.events += inserted;
      this.state.indexedBlock = to;
      if (inserted) {
        this.log?.info({ from, to, inserted, names: [...new Set(events.map((e) => e.name))] }, 'indexed logs');
        this.onData();
      }
      from = to + 1;
    }
    this.state.indexedBlock = (await store.getCursor())?.block ?? this.state.indexedBlock;
    this.state.lastSyncAt = new Date().toISOString();
    return stored;
  }

  async #decode(logs) {
    const decoded = logs.map((l) => ({ log: l, ev: decodeLog(l) })).filter((x) => x.ev);
    // Block timestamps (eth_getLogs carries none unless the node adds blockTimestamp).
    const need = [...new Set(decoded.filter((x) => x.ev.ts == null).map((x) => x.ev.blockNumber))];
    const tsByBlock = new Map();
    for (let i = 0; i < need.length; i += 10) {
      const batch = need.slice(i, i + 10);
      const blocks = await Promise.all(batch.map((n) => this.client.getBlock({ blockNumber: BigInt(n) })));
      blocks.forEach((b, j) => tsByBlock.set(batch[j], Number(b.timestamp)));
    }
    return decoded.map(({ ev }) => (ev.ts == null ? { ...ev, ts: tsByBlock.get(ev.blockNumber) ?? null } : ev));
  }
}

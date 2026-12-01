import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keccak256, toHex } from 'viem';
import { Indexer } from '../src/indexer.js';
import { MemoryStore } from '../src/store/index.js';
import { fakeLogs } from '../scripts/fake-events.js';

const cfg = { stoviaAddress: '0x000000000000000000000000000000000005707A', deployBlock: 100, confirmations: 2, pollMs: 1000, maxBlockRange: 5, reorgDepth: 10 };

function fakeClient(logs, { head = 140, maxRange = Infinity } = {}) {
  const c = {
    head, salt: '', calls: [],
    async getBlockNumber() { return BigInt(c.head); },
    async getBlock({ blockNumber }) {
      const n = Number(blockNumber);
      const ts = logs.find((x) => Number(x.log.blockNumber) === n)?.ts ?? 1_700_000_000 + n;
      return { number: blockNumber, hash: keccak256(toHex(`block:${n}${c.salt}`)), timestamp: BigInt(ts) };
    },
    async getLogs({ fromBlock, toBlock }) {
      c.calls.push([Number(fromBlock), Number(toBlock)]);
      if (Number(toBlock) - Number(fromBlock) + 1 > maxRange) throw new Error('query exceeds max block range');
      return logs.filter((x) => { const n = Number(x.log.blockNumber); return n >= fromBlock && n <= toBlock; }).map((x) => ({ ...x.log, blockNumber: BigInt(x.log.blockNumber), logIndex: Number(x.log.logIndex) }));
    },
  };
  return c;
}

test('indexer syncs in chunks to head - confirmations and is idempotent', async () => {
  const logs = fakeLogs(1_800_000_000);
  const store = new MemoryStore();
  const client = fakeClient(logs);
  const ix = new Indexer({ cfg, store, client });
  const n = await ix.tick();
  assert.equal(n, logs.length);
  assert.equal((await store.getCursor()).block, 138);
  assert.ok(client.calls.every(([a, b]) => b - a + 1 <= 5));
  assert.equal(client.calls[0][0], 100);
  const snap = await store.snapshot();
  assert.equal(snap.launches[0].ts, logs[0].ts);
  // nothing new: no re-insert
  assert.equal(await ix.tick(), 0);
  assert.equal(ix.status().lagBlocks, 0);
});

test('indexer never indexes unconfirmed blocks', async () => {
  const logs = fakeLogs(1_800_000_000);
  const store = new MemoryStore();
  const client = fakeClient(logs, { head: 110 });
  const ix = new Indexer({ cfg, store, client });
  await ix.tick();
  assert.equal((await store.getCursor()).block, 108);
  assert.ok((await store.snapshot()).launches.every((r) => r.block_number <= 108));
});

test('indexer shrinks the block range when the RPC rejects it', async () => {
  const logs = fakeLogs(1_800_000_000);
  const store = new MemoryStore();
  const ix = new Indexer({ cfg, store, client: fakeClient(logs, { maxRange: 2 }) });
  assert.equal(await ix.tick(), logs.length);
  assert.ok(ix.status().maxBlockRange <= 2);
});

test('indexer rolls back and re-indexes on a reorg', async () => {
  const logs = fakeLogs(1_800_000_000);
  const store = new MemoryStore();
  const client = fakeClient(logs);
  const ix = new Indexer({ cfg, store, client });
  await ix.tick();
  const before = (await store.counts()).events;
  client.salt = 'reorg'; // every block hash changes
  await ix.tick();
  assert.equal(ix.status().reorgs, 1);
  assert.equal((await store.counts()).events, before);
  assert.equal((await store.getCursor()).block, 138);
});

test('indexer with the zero address stays idle', async () => {
  const ix = new Indexer({ cfg: { ...cfg, stoviaAddress: '0x0000000000000000000000000000000000000000' }, store: new MemoryStore(), client: fakeClient([]) });
  await ix.start();
  assert.equal(ix.status().running, false);
  await ix.stop();
});

test('indexer loop survives RPC failures and backs off', async () => {
  const store = new MemoryStore();
  let calls = 0;
  const client = { async getBlockNumber() { calls++; throw new Error('fetch failed'); } };
  const ix = new Indexer({ cfg: { ...cfg, pollMs: 250 }, store, client });
  await ix.start();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(ix.status().lastError, 'fetch failed');
  assert.equal(ix.status().running, true);
  await ix.stop();
  assert.equal(calls, 1);
});

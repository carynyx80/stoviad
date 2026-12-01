import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEther } from 'viem';
import { decodeLog, toTypedRow } from '../src/events.js';
import { MemoryStore } from '../src/store/index.js';
import { encodeLog, fakeEvents, FAKE } from '../scripts/fake-events.js';

test('decodeLog decodes every indexed Stovia event and ignores others', () => {
  const evs = fakeEvents(1_800_000_000);
  assert.ok(evs.every(Boolean), 'all fake logs decode');
  assert.deepEqual(new Set(evs.map((e) => e.name)), new Set(['TokenLaunched', 'Trade', 'BetCommitted', 'BetRevealed', 'MarketSettled', 'Claimed']));
  const other = encodeLog('FeesUpdated', { platformFeeBps: 10, creatorFeeBps: 10 }, { block: 1 });
  assert.equal(decodeLog(other), null);
  assert.equal(decodeLog({ ...other, removed: true }), null);
  assert.equal(decodeLog({ topics: [], data: '0x' }), null);
});

test('toTypedRow projects TokenLaunched with string wei and checksummed addresses', () => {
  const log = encodeLog('TokenLaunched', {
    token: FAKE.tokenOpen.toLowerCase(), creator: FAKE.creator, name: 'N', symbol: 'S', uri: 'u', targetMcap: parseEther('100'),
    launchTs: 10n, deadline: 20n, revealEnd: 30n, bond: parseEther('1'), platformFee: 5n,
  }, { block: 42, logIndex: 3 });
  const ev = decodeLog(log, 11);
  assert.equal(ev.blockNumber, 42);
  assert.equal(ev.logIndex, 3);
  const { table, row } = toTypedRow(ev);
  assert.equal(table, 'launches');
  assert.equal(row.token, FAKE.tokenOpen);
  assert.equal(row.target_mcap, '100000000000000000000');
  assert.equal(row.bond, '1000000000000000000');
  assert.equal(row.deadline, 20);
  assert.equal(row.reveal_end, 30);
  assert.equal(row.ts, 11);
  assert.equal(row.tx_hash, log.transactionHash.toLowerCase());
});

test('toTypedRow projects bets, settlements and claims', () => {
  const commit = toTypedRow(decodeLog(encodeLog('BetCommitted', { token: FAKE.tokenOpen, bettor: FAKE.alice, commitment: `0x${'ab'.repeat(32)}`, amount: 7n }, { block: 1 }), 1));
  assert.equal(commit.table, 'bets');
  assert.deepEqual([commit.row.kind, commit.row.side, commit.row.amount, commit.row.commitment], ['commit', null, '7', `0x${'ab'.repeat(32)}`]);
  const reveal = toTypedRow(decodeLog(encodeLog('BetRevealed', { token: FAKE.tokenOpen, bettor: FAKE.alice, side: 2, amount: 7n }, { block: 2 }), 2));
  assert.deepEqual([reveal.row.kind, reveal.row.side, reveal.row.commitment], ['reveal', 2, null]);
  const st = toTypedRow(decodeLog(encodeLog('MarketSettled', { token: FAKE.tokenOpen, survived: false, twapMcap: 1n, targetMcap: 2n, survivePool: 3n, diePool: 4n, bonusPool: 5n, unrevealed: 6n }, { block: 3 }), 3));
  assert.equal(st.table, 'settlements');
  assert.equal(st.row.survived, false);
  assert.equal(st.row.bonus_pool, '5');
  const cl = toTypedRow(decodeLog(encodeLog('Claimed', { token: FAKE.tokenOpen, recipient: FAKE.bob, kind: 1, amount: 9n }, { block: 4 }), 4));
  assert.deepEqual([cl.table, cl.row.kind, cl.row.recipient, cl.row.amount], ['claims', 1, FAKE.bob, '9']);
});

test('MemoryStore is idempotent on (txHash, logIndex) and rolls back by block', async () => {
  const s = new MemoryStore();
  const evs = fakeEvents(1_800_000_000);
  const first = await s.recordEvents(evs, { block: 500, hash: '0xabc' });
  assert.equal(first.inserted, evs.length);
  const again = await s.recordEvents(evs);
  assert.deepEqual(again, { inserted: 0, duplicates: evs.length });
  assert.deepEqual(await s.getCursor(), { block: 500, hash: '0xabc' });
  const snap = await s.snapshot();
  assert.equal(snap.launches.length, 4);
  assert.equal(snap.claims.length, 2);
  const cut = evs[10].blockNumber;
  const removed = await s.deleteFromBlock(cut);
  assert.equal(removed, evs.filter((e) => e.blockNumber >= cut).length);
  const after = await s.snapshot();
  assert.ok(Object.values(after).flat().every((r) => r.block_number < cut));
  assert.equal((await s.counts()).events, evs.length - removed);
  // replaying restores the same state
  await s.recordEvents(evs);
  assert.equal((await s.counts()).events, evs.length);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveStatus, computePayout, buildViews } from '../src/views.js';
import { MemoryStore } from '../src/store/index.js';
import { fakeEvents, FAKE } from '../scripts/fake-events.js';

const NOW = 1_800_000_000;

test('deriveStatus: open -> revealing -> settleable -> survived/died', () => {
  const m = { deadline: 100, revealEnd: 200 };
  assert.equal(deriveStatus(m, 99), 'open');
  assert.equal(deriveStatus(m, 100), 'revealing');
  assert.equal(deriveStatus(m, 199), 'revealing');
  assert.equal(deriveStatus(m, 200), 'settleable');
  assert.equal(deriveStatus({ ...m, settlement: { survived: true } }, 150), 'survived');
  assert.equal(deriveStatus({ ...m, settlement: { survived: false } }, 500), 'died');
});

test('computePayout mirrors the contract formula', () => {
  const st = { survived: true, survive_pool: '1000', die_pool: '3000', bonus_pool: '0' };
  assert.deepEqual(computePayout({ revealed: true, side: 1, amount: '1000' }, st), { payoutWei: '4000', refund: false });
  assert.deepEqual(computePayout({ revealed: true, side: 2, amount: '3000' }, st), { payoutWei: '0', refund: false });
  const died = { survived: false, survive_pool: '100', die_pool: '200', bonus_pool: '50' };
  assert.equal(computePayout({ revealed: true, side: 2, amount: '100' }, died).payoutWei, String(100 + Math.floor(100 * 150 / 200)));
  const nobodyWon = { survived: true, survive_pool: '0', die_pool: '500', bonus_pool: '0' };
  assert.deepEqual(computePayout({ revealed: true, side: 2, amount: '500' }, nobodyWon), { payoutWei: '500', refund: true });
  assert.equal(computePayout({ revealed: false, side: null, amount: '1' }, st).payoutWei, null);
  assert.equal(computePayout({ revealed: true, side: 1, amount: '1' }, null).payoutWei, null);
});

async function views() {
  const s = new MemoryStore();
  await s.recordEvents(fakeEvents(NOW));
  return buildViews(await s.snapshot(), NOW);
}

test('markets get the derived status and aggregate pools', async () => {
  const v = await views();
  const byToken = Object.fromEntries(v.markets.map((m) => [m.token, m]));
  assert.equal(byToken[FAKE.tokenOpen].status, 'open');
  assert.equal(byToken[FAKE.tokenRevealing].status, 'revealing');
  assert.equal(byToken[FAKE.tokenSettleable].status, 'settleable');
  assert.equal(byToken[FAKE.tokenSurvived].status, 'survived');
  assert.equal(byToken[FAKE.tokenOpen].poolWei, '750000000000000000');
  assert.equal(byToken[FAKE.tokenRevealing].revealed.surviveWei, '1000000000000000000');
  assert.equal(byToken[FAKE.tokenSurvived].settlement.survived, true);
  assert.equal(v.token(FAKE.tokenOpen).volumeWei, '2000000000000000000');
  assert.equal(v.token(FAKE.tokenOpen).trades, 2);
  assert.equal(v.creator(FAKE.creator).survived, 1);
  assert.equal(v.stats.settledMarkets, 1);
});

test('unrevealed bets never expose a side', async () => {
  const v = await views();
  const open = v.market(FAKE.tokenOpen);
  assert.equal(open.bets.length, 2);
  for (const b of open.bets) { assert.equal(b.revealed, false); assert.ok(!('side' in b)); }
  const rv = v.market(FAKE.tokenRevealing);
  const alice = rv.bets.find((b) => b.bettor === FAKE.alice);
  const bob = rv.bets.find((b) => b.bettor === FAKE.bob);
  assert.equal(alice.side, 'survive');
  assert.ok(!('side' in bob));
  assert.ok(!JSON.stringify(v.portfolio(FAKE.bob).bets.filter((b) => !b.revealed)).includes('"side"'));
});

test('portfolio shows commitment, amount, reveal, payout and claim status', async () => {
  const v = await views();
  const p = v.portfolio(FAKE.alice);
  assert.equal(p.bets.length, 3);
  const won = p.bets.find((b) => b.token === FAKE.tokenSurvived);
  assert.deepEqual([won.outcome, won.claimed, won.payoutWei, won.payoutSource, won.side], ['won', true, '4000000000000000000', 'claimed', 'survive']);
  assert.match(won.commitment, /^0x[0-9a-f]{64}$/);
  const bobLost = v.portfolio(FAKE.bob).bets.find((b) => b.token === FAKE.tokenSurvived);
  assert.deepEqual([bobLost.outcome, bobLost.claimed, bobLost.payoutWei], ['lost', false, '0']);
  const pending = p.bets.find((b) => b.token === FAKE.tokenOpen);
  assert.deepEqual([pending.outcome, pending.payoutWei, pending.marketStatus], ['pending', null, 'open']);
  assert.equal(v.portfolio(FAKE.bob).totals.toReveal, 1);
  assert.equal(p.claims.length, 1);
  assert.deepEqual(v.portfolio(FAKE.trader).bets, []);
  const created = v.portfolio(FAKE.creator).launches;
  assert.equal(created.length, 4);
  assert.ok(created.some((l) => l.token === FAKE.tokenSurvived && l.marketStatus === 'survived'));
  assert.deepEqual(v.portfolio(FAKE.trader).launches, []);
});

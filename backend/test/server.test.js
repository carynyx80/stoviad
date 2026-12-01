import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config.js';
import { buildServer } from '../src/server.js';
import { MemoryStore } from '../src/store/index.js';
import { fakeEvents, FAKE } from '../scripts/fake-events.js';

const env = { LOG_LEVEL: 'silent', RPC_URL: 'http://127.0.0.1:9' };

async function app() {
  const store = new MemoryStore();
  await store.recordEvents(fakeEvents());
  return buildServer({ cfg: loadConfig(env), store });
}

test('config: refuses unknown chains unless ALLOW_ANY_CHAIN=1', () => {
  assert.equal(loadConfig({}).chainId, 99801);
  assert.equal(loadConfig({ CHAIN_ID: '99901' }).chainName, 'Elysium');
  assert.throws(() => loadConfig({ CHAIN_ID: '1' }), /ALLOW_ANY_CHAIN/);
  assert.equal(loadConfig({ CHAIN_ID: '31337', ALLOW_ANY_CHAIN: '1' }).chainId, 31337);
  assert.throws(() => loadConfig({ STOVIA_ADDRESS: 'nope' }), /STOVIA_ADDRESS/);
  assert.equal(loadConfig({ STOVIA_ADDRESS: FAKE.alice.toLowerCase() }).stoviaAddress, FAKE.alice);
});

test('routes keep their shapes', async () => {
  const a = await app();
  const health = (await a.inject('/health')).json();
  assert.deepEqual([health.ok, health.chainId, health.contractDeployed, health.db], [true, 99801, false, 'memory']);
  assert.ok('indexedBlock' in health);
  const cfg = (await a.inject('/config')).json();
  assert.equal(cfg.chain.nativeSymbol, 'HYPE');
  assert.ok(!JSON.stringify(cfg).match(/privacy|ring|helius|solana/i));
  const markets = (await a.inject('/markets?status=revealing')).json();
  assert.equal(markets.total, 1);
  assert.equal(markets.items[0].token, FAKE.tokenRevealing);
  assert.equal((await a.inject('/markets?status=bogus')).statusCode, 400);
  assert.equal((await a.inject('/markets?status=settled')).json().total, 1);
  const m = (await a.inject(`/markets/${FAKE.tokenOpen.toLowerCase()}`)).json();
  assert.equal(m.bets.length, 2);
  assert.equal((await a.inject('/markets/0x123')).statusCode, 400);
  assert.equal((await a.inject(`/markets/${FAKE.alice}`)).statusCode, 404);
  assert.equal((await a.inject('/tokens')).json().total, 4);
  assert.equal((await a.inject(`/tokens/${FAKE.tokenSurvived}`)).json().twapWei, '120000000000000000000');
  assert.equal((await a.inject(`/creators/${FAKE.creator}`)).json().launches, 4);
  assert.equal((await a.inject('/stats')).json().indexer.events, fakeEvents().length);
  const p = (await a.inject(`/portfolio/${FAKE.bob}`)).json();
  assert.equal(p.bets.length, 4);
  assert.ok(p.bets.filter((b) => !b.revealed).every((b) => !('side' in b)));
  await a.close();
});

test('/rpc rejects non-allowlisted methods without touching upstream', async () => {
  const a = await app();
  const r = await a.inject({ method: 'POST', url: '/rpc', payload: { jsonrpc: '2.0', id: 1, method: 'eth_sendRawTransaction', params: ['0x'] } });
  assert.equal(r.json().error.code, -32601);
  const down = await a.inject({ method: 'POST', url: '/rpc', payload: [{ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber' }, { jsonrpc: '2.0', id: 2, method: 'personal_sign' }] });
  assert.equal(down.statusCode, 502);
  assert.deepEqual(down.json().map((x) => x.error.code), [-32603, -32601]);
  assert.equal((await a.inject({ method: 'POST', url: '/rpc', payload: [] })).statusCode, 400);
  await a.close();
});

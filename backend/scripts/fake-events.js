// Fake Stovia logs for local testing (no network).
// The logs are ABI-encoded with viem exactly as the contract would emit them, then run through the
// real decoder, so they exercise the same path as the indexer.
//
//   node scripts/fake-events.js            print the resulting API views (memory store) as JSON
//   DATABASE_URL=... node scripts/fake-events.js --write   insert them into Postgres
//   DEV_SEED=1 npm start                   seed the in-memory store of a running server
import { encodeAbiParameters, encodeEventTopics, keccak256, parseEther, toHex, getAddress } from 'viem';
import { stoviaAbi } from '../src/abi.js';
import { decodeLog } from '../src/events.js';

const addr = (n) => getAddress(`0x${n.toString(16).padStart(40, '0')}`);
export const FAKE = Object.freeze({
  creator: addr(0xc0ffee),
  trader: addr(0x7ade),
  alice: addr(0xa11ce),
  bob: addr(0xb0b),
  tokenOpen: addr(0x1001),
  tokenRevealing: addr(0x1002),
  tokenSettleable: addr(0x1003),
  tokenSurvived: addr(0x1004),
});

/** ABI-encode one event into a raw RPC log. */
export function encodeLog(eventName, args, { block, logIndex = 0, tx }) {
  const ev = stoviaAbi.find((x) => x.type === 'event' && x.name === eventName);
  if (!ev) throw new Error(`unknown event ${eventName}`);
  const topics = encodeEventTopics({ abi: [ev], eventName, args: Object.fromEntries(ev.inputs.filter((i) => i.indexed).map((i) => [i.name, args[i.name]])) });
  const data = encodeAbiParameters(ev.inputs.filter((i) => !i.indexed), ev.inputs.filter((i) => !i.indexed).map((i) => args[i.name]));
  const txHash = tx ?? keccak256(toHex(`${eventName}:${block}:${logIndex}`));
  return { address: addr(0x5707a), topics, data, blockNumber: toHex(block), blockHash: keccak256(toHex(`block:${block}`)), transactionHash: txHash, logIndex: toHex(logIndex), removed: false };
}

const commitment = (token, bettor, side) => keccak256(toHex(`${token}${bettor}${side}`));

/** Raw logs + their block timestamps for a small, varied scenario relative to `now`. */
export function fakeLogs(now = Math.floor(Date.now() / 1000)) {
  const H = 3600, D = 86400;
  const out = [];
  let block = 100;
  const push = (name, args, ts) => { block++; out.push({ log: encodeLog(name, args, { block }), ts }); };
  const launch = (token, launchTs, duration, name, symbol) => push('TokenLaunched', {
    token, creator: FAKE.creator, name, symbol, uri: `https://example.invalid/${symbol}.json`,
    targetMcap: parseEther('100'), launchTs: BigInt(launchTs), deadline: BigInt(launchTs + duration), revealEnd: BigInt(launchTs + duration + D),
    bond: parseEther('0.999'), platformFee: parseEther('0.001'),
  }, launchTs);
  const trade = (token, ts, isBuy, native, mcap) => push('Trade', {
    token, trader: FAKE.trader, isBuy, nativeAmount: parseEther(native), tokenAmount: parseEther('1000000'),
    platformFee: parseEther(native) / 1000n, creatorFee: parseEther(native) / 1000n,
    virtualNative: parseEther('31'), virtualTokens: parseEther('1038000000'), mcap: parseEther(mcap),
  }, ts);
  const commit = (token, bettor, side, amount, ts) => push('BetCommitted', { token, bettor, commitment: commitment(token, bettor, side), amount: parseEther(amount) }, ts);
  const reveal = (token, bettor, side, amount, ts) => push('BetRevealed', { token, bettor, side, amount: parseEther(amount) }, ts);

  // 1. Open market: trading and sealed commits.
  launch(FAKE.tokenOpen, now - 2 * H, 7 * D, 'Open Token', 'OPEN');
  trade(FAKE.tokenOpen, now - H, true, '1.5', '32');
  trade(FAKE.tokenOpen, now - H / 2, false, '0.5', '31.5');
  commit(FAKE.tokenOpen, FAKE.alice, 1, '0.25', now - H / 3);
  commit(FAKE.tokenOpen, FAKE.bob, 2, '0.5', now - H / 4);

  // 2. Revealing: deadline passed, alice revealed, bob not yet.
  launch(FAKE.tokenRevealing, now - 3 * D, 2 * D + 12 * H, 'Reveal Token', 'RVL');
  commit(FAKE.tokenRevealing, FAKE.alice, 1, '1', now - 2 * D);
  commit(FAKE.tokenRevealing, FAKE.bob, 2, '2', now - 2 * D);
  reveal(FAKE.tokenRevealing, FAKE.alice, 1, '1', now - H);

  // 3. Settleable: past revealEnd, nobody settled yet.
  launch(FAKE.tokenSettleable, now - 10 * D, 2 * D, 'Late Token', 'LATE');
  commit(FAKE.tokenSettleable, FAKE.bob, 2, '0.1', now - 9 * D);

  // 4. Survived: settled, alice (survive) won and claimed, bob (die) lost, creator claimed bond.
  launch(FAKE.tokenSurvived, now - 20 * D, 3 * D, 'Moon Token', 'MOON');
  trade(FAKE.tokenSurvived, now - 19 * D, true, '80', '150');
  commit(FAKE.tokenSurvived, FAKE.alice, 1, '1', now - 18 * D);
  commit(FAKE.tokenSurvived, FAKE.bob, 2, '3', now - 18 * D);
  reveal(FAKE.tokenSurvived, FAKE.alice, 1, '1', now - 16 * D);
  reveal(FAKE.tokenSurvived, FAKE.bob, 2, '3', now - 16 * D);
  push('MarketSettled', {
    token: FAKE.tokenSurvived, survived: true, twapMcap: parseEther('120'), targetMcap: parseEther('100'),
    survivePool: parseEther('1'), diePool: parseEther('3'), bonusPool: 0n, unrevealed: 0n,
  }, now - 15 * D);
  push('Claimed', { token: FAKE.tokenSurvived, recipient: FAKE.alice, kind: 0, amount: parseEther('4') }, now - 14 * D);
  push('Claimed', { token: FAKE.tokenSurvived, recipient: FAKE.creator, kind: 2, amount: parseEther('0.999') }, now - 14 * D);
  return out;
}

/** Decoded, store-ready events. */
export function fakeEvents(now) {
  return fakeLogs(now).map(({ log, ts }) => decodeLog(log, ts));
}

// ---- CLI
if (import.meta.url === `file://${process.argv[1]}`) {
  const { MemoryStore, PostgresStore } = await import('../src/store/index.js');
  const events = fakeEvents();
  if (process.argv.includes('--write')) {
    if (!process.env.DATABASE_URL) { console.error('--write needs DATABASE_URL'); process.exit(1); }
    const store = new PostgresStore(process.env.DATABASE_URL, console);
    await store.init();
    console.log(await store.recordEvents(events));
    await store.close();
  } else {
    const { buildViews } = await import('../src/views.js');
    const store = new MemoryStore();
    await store.recordEvents(events);
    const v = buildViews(await store.snapshot());
    console.log(JSON.stringify({ stats: v.stats, markets: v.markets, portfolio: v.portfolio(FAKE.alice) }, null, 2));
  }
}

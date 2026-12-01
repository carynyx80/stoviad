import { test } from "node:test";
import assert from "node:assert/strict";
import { decideActions, sweepableAmount, Status, Keeper } from "../src/keeper.js";
import { loadConfig, parsePrivateKey } from "../src/config.js";
import { Worker } from "../src/worker.js";
import { buildServer } from "../src/server.js";

const E = 10n ** 18n;
const TOKEN = "0x00000000000000000000000000000000000000a1";
const STOVIA = "0x00000000000000000000000000000000000000b2";

function market(over = {}) {
  return {
    creator: "0x0000000000000000000000000000000000000001", name: "Test", symbol: "TST", uri: "",
    launchTs: 1000n, deadline: 5000n, revealEnd: 5000n + 86400n, status: Status.Open,
    targetMcap: 100n * E, virtualNative: 30n * E, virtualTokens: 1_073_000_000n * E, realNative: 0n, realTokens: 0n,
    twapCumulative: 0n, lastTwapTs: 1000n, lastMcap: 0n, twapMcap: 0n, bond: E, bondClaimed: false,
    committedTotal: 0n, revealedTotal: 0n, survivePool: 0n, diePool: 0n, bonusPool: 0n,
    commitCount: 0, revealCount: 0, swept: false, creatorFeesAccrued: 0n,
    ...over,
  };
}
const opts = { pokeEnabled: true, pokeIntervalSecs: 600 };
const actions = (m, now, o = opts) => decideActions(m, now, o).map((a) => a.action);

test("poke: open, pre-deadline, idle >= interval", () => {
  assert.deepEqual(actions(market(), 1599n), []);
  assert.deepEqual(actions(market(), 1600n), ["poke"]);
  assert.deepEqual(actions(market({ lastTwapTs: 1500n }), 1600n), [], "a recent trade counts as accrual");
});

test("poke: respects our own pending poke, the flag, and the deadline", () => {
  assert.deepEqual(actions(market(), 2000n, { ...opts, lastPokeAt: 1900 }), []);
  assert.deepEqual(actions(market(), 2000n, { ...opts, pokeEnabled: false }), []);
  assert.deepEqual(actions(market(), 5000n), [], "post-deadline time never counts toward TWAP");
  assert.deepEqual(actions(market(), 6000n), [], "reveal window: nothing to do");
});

test("settle: open and now >= revealEnd", () => {
  assert.deepEqual(actions(market(), 5000n + 86399n), []);
  assert.deepEqual(actions(market(), 5000n + 86400n), ["settle"]);
  assert.deepEqual(actions(market(), 10n ** 9n, { pokeEnabled: false }), ["settle"]);
});

test("sweep: settled with unrevealed stakes, once", () => {
  const settled = { status: Status.Survived, committedTotal: 5n * E, revealedTotal: 3n * E, survivePool: 2n * E, diePool: E };
  assert.deepEqual(actions(market(settled), 10n ** 9n), ["sweep"]);
  assert.equal(sweepableAmount(market(settled)), 2n * E);
  assert.deepEqual(actions(market({ ...settled, swept: true }), 10n ** 9n), []);
  assert.deepEqual(actions(market({ ...settled, revealedTotal: 5n * E }), 10n ** 9n), []);
});

test("sweep: orphaned bond when the winning side is empty (Died, no DIE revealers)", () => {
  const m = market({ status: Status.Died, committedTotal: 2n * E, revealedTotal: 2n * E, survivePool: 2n * E, diePool: 0n, bonusPool: E });
  assert.equal(sweepableAmount(m), E);
  assert.deepEqual(actions(m, 10n ** 9n), ["sweep"]);
  const paid = market({ status: Status.Died, committedTotal: 2n * E, revealedTotal: 2n * E, diePool: 2n * E, bonusPool: E });
  assert.deepEqual(actions(paid, 10n ** 9n), [], "bonus belongs to DIE winners");
});

test("decideActions accepts number status and number now", () => {
  assert.deepEqual(actions(market({ status: 0 }), 1_000_000), ["settle"]);
});

test("config: key parsed then removed from env; dry-run without key", () => {
  const env = { KEEPER_PRIVATE_KEY: "0x" + "11".repeat(32), STOVIA_ADDRESS: STOVIA, CHAIN_ID: "99801", RPC_URL: "http://127.0.0.1:1" };
  const c = loadConfig(env, {});
  assert.equal(env.KEEPER_PRIVATE_KEY, undefined);
  assert.equal(c.dryRun, false);
  assert.match(c.account.address, /^0x[0-9a-fA-F]{40}$/);
  assert.equal(c.chainId, 99801);
  const d = loadConfig({}, { chain: { id: 99801, rpcUrl: "http://x" } });
  assert.equal(d.dryRun, true);
  assert.equal(d.deployed, false);
  assert.equal(parsePrivateKey(""), null);
  assert.throws(() => parsePrivateKey("0x1234"), (e) => !e.message.includes("1234"));
});

function fakeKeeper(markets, now, { simulateFails = new Set() } = {}) {
  const sent = [];
  const tokens = Object.keys(markets);
  const publicClient = {
    async getBlock() { return { timestamp: now }; },
    async readContract({ functionName, args }) {
      if (functionName === "tokenCount") return BigInt(tokens.length);
      if (functionName === "allTokens") return tokens.slice(Number(args[0]), Number(args[0] + args[1]));
      if (functionName === "getMarket") return markets[args[0]];
      throw new Error("unexpected " + functionName);
    },
    async simulateContract(call) {
      if (simulateFails.has(call.args[0])) throw Object.assign(new Error("revert"), { shortMessage: "reverted" });
      return { request: call };
    },
    async waitForTransactionReceipt() { return { status: "success" }; },
  };
  const walletClient = { async writeContract(req) { sent.push([req.functionName, req.args[0]]); return "0xhash"; } };
  const log = { info() {}, warn() {}, error() {} };
  return { publicClient, walletClient, log, sent };
}

test("Keeper.run: simulates, sends, skips reverts", async () => {
  const A = "0x00000000000000000000000000000000000000a1", B = "0x00000000000000000000000000000000000000a2", C = "0x00000000000000000000000000000000000000a3";
  const markets = {
    [A]: market(),
    [B]: market({ status: Status.Survived, committedTotal: 2n, revealedTotal: 1n, survivePool: 1n }),
    [C]: market({ lastTwapTs: 1500n }),
  };
  const f = fakeKeeper(markets, 200_000n, { simulateFails: new Set([B]) });
  const config = { stoviaAddress: STOVIA, deployed: true, dryRun: false, account: { address: "0x1" }, pokeEnabled: true, pokeIntervalSecs: 600 };
  const k = new Keeper({ config, ...f });
  const { results } = await k.run();
  assert.deepEqual(f.sent, [["settle", A], ["settle", C]]);
  assert.equal(results.find((r) => r.token === B).result, "skipped");
});

test("Keeper.run: dry-run sends nothing; pokes are rate-limited locally", async () => {
  const f = fakeKeeper({ [TOKEN]: market() }, 2000n);
  const dry = new Keeper({ config: { stoviaAddress: STOVIA, deployed: true, dryRun: true, account: null, pokeEnabled: true, pokeIntervalSecs: 600 }, ...f, walletClient: null });
  const r = await dry.run();
  assert.equal(r.results[0].result, "dry-run");
  assert.equal(f.sent.length, 0);

  const live = new Keeper({ config: { stoviaAddress: STOVIA, deployed: true, dryRun: false, account: { address: "0x1" }, pokeEnabled: true, pokeIntervalSecs: 600 }, ...f });
  await live.run();
  await live.run(); // market still says lastTwapTs=1000 (fake), but our pending poke blocks a repeat
  assert.deepEqual(f.sent, [["poke", TOKEN]]);
});

test("Worker survives an unreachable RPC and records the error; /health reports it", async () => {
  const keeper = { async run() { throw new Error("fetch failed"); }, async plan() { throw new Error("fetch failed"); } };
  const log = { info() {}, warn() {}, error() {} };
  const worker = new Worker({ keeper, intervalMs: 1000, log });
  await worker.tick();
  assert.equal(worker.lastError, "fetch failed");
  assert.ok(worker.lastRunAt);
  const config = { chainId: 99801, deployed: true, stoviaAddress: STOVIA, account: null, dryRun: true };
  const app = buildServer({ config, keeper, worker, logger: false });
  const h = await app.inject({ method: "GET", url: "/health" });
  assert.deepEqual(h.json(), { ok: true, chainId: 99801, stoviaAddress: STOVIA, keeper: null, dryRun: true, lastRunAt: worker.lastRunAt, lastError: "fetch failed" });
  const q = await app.inject({ method: "GET", url: "/queue" });
  assert.equal(q.statusCode, 503);
  await app.close();
});

test("/queue serializes bigint plans", async () => {
  const keeper = { async plan() { return { now: 123n, items: [{ token: TOKEN, symbol: "TST", action: "poke", reason: "x" }] }; } };
  const worker = { lastRunAt: null, lastError: null, lastResults: [] };
  const app = buildServer({ config: { chainId: 1, deployed: true, stoviaAddress: STOVIA, account: null, dryRun: true }, keeper, worker, logger: false });
  const q = await app.inject({ method: "GET", url: "/queue" });
  assert.equal(q.json().now, "123");
  assert.equal(q.json().items[0].action, "poke");
  await app.close();
});

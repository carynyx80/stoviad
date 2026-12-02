// Keeper core: a pure decision function plus the chain I/O that applies it.
// Every call the keeper makes (poke, settle, sweep) is permissionless on the Stoxhome contract; the
// keeper wallet only pays gas and never holds user funds.
import { createPublicClient, createWalletClient, defineChain, http } from "viem";
import { stoviaAbi } from "./abi.js";

export const Status = Object.freeze({ Open: 0, Survived: 1, Died: 2 });
const PAGE = 200n;

/** Native amount `sweep` would move to the treasury right now (mirrors Stoxhome.sweep). */
export function sweepableAmount(m) {
  if (Number(m.status) === Status.Open || m.swept) return 0n;
  let amount = BigInt(m.committedTotal) - BigInt(m.revealedTotal);
  const winPool = Number(m.status) === Status.Survived ? BigInt(m.survivePool) : BigInt(m.diePool);
  if (winPool === 0n) amount += BigInt(m.bonusPool);
  return amount;
}

/**
 * Decide which calls a market needs. Pure: depends only on the market struct, `now` (unix seconds,
 * ideally the latest block timestamp) and options.
 *   - poke:   Open, before the deadline, and the TWAP was last accrued >= pokeIntervalSecs ago
 *             (by a trade, a poke, or our own pending poke at `lastPokeAt`).
 *   - settle: Open and now >= revealEnd.
 *   - sweep:  settled, not swept, and something to sweep (unrevealed stakes, or an orphaned bond).
 * Returns a list of { action, reason } (at most one action per market per run).
 */
export function decideActions(m, now, { pokeEnabled = true, pokeIntervalSecs = 600, lastPokeAt = 0 } = {}) {
  const t = BigInt(now);
  const status = Number(m.status);
  if (status === Status.Open) {
    if (t >= BigInt(m.revealEnd)) return [{ action: "settle", reason: "reveal window closed" }];
    if (pokeEnabled && t < BigInt(m.deadline)) {
      const last = BigInt(m.lastTwapTs) > BigInt(lastPokeAt) ? BigInt(m.lastTwapTs) : BigInt(lastPokeAt);
      if (t - last >= BigInt(pokeIntervalSecs)) return [{ action: "poke", reason: `twap idle ${t - last}s` }];
    }
    return [];
  }
  const amount = sweepableAmount(m);
  if (amount > 0n) return [{ action: "sweep", reason: `${amount} wei unclaimable` }];
  return [];
}

export function makeChain(config) {
  return defineChain({
    id: config.chainId,
    name: config.chainName,
    nativeCurrency: { name: config.nativeSymbol, symbol: config.nativeSymbol, decimals: config.nativeDecimals },
    rpcUrls: { default: { http: config.rpcUrl ? [config.rpcUrl] : [] } },
  });
}

export function makeClients(config) {
  if (!config.rpcUrl) return { publicClient: null, walletClient: null };
  const chain = makeChain(config);
  const transport = http(config.rpcUrl, { timeout: 10_000, retryCount: 1 });
  const publicClient = createPublicClient({ chain, transport });
  const walletClient = config.account ? createWalletClient({ chain, transport, account: config.account }) : null;
  return { publicClient, walletClient };
}

export class Keeper {
  /** @param {{config, publicClient, walletClient?, log}} d */
  constructor(d) {
    this.d = d;
    this.lastPoke = new Map(); // token -> unix secs of our last poke (covers not-yet-mined txs)
  }

  get address() {
    return this.d.config.stoviaAddress;
  }

  async listTokens() {
    const { publicClient } = this.d;
    const count = await publicClient.readContract({ address: this.address, abi: stoviaAbi, functionName: "tokenCount" });
    const out = [];
    for (let offset = 0n; offset < count; offset += PAGE) {
      const page = await publicClient.readContract({
        address: this.address, abi: stoviaAbi, functionName: "allTokens", args: [offset, PAGE],
      });
      out.push(...page);
    }
    return out;
  }

  async now() {
    const block = await this.d.publicClient.getBlock({ blockTag: "latest" });
    return block.timestamp;
  }

  /** Read-only plan: every market that needs a call right now. */
  async plan() {
    const { publicClient, config } = this.d;
    if (!config.deployed) return { now: null, items: [] };
    if (!publicClient) throw new Error("RPC_URL is not set");
    const [now, tokens] = await Promise.all([this.now(), this.listTokens()]);
    const items = [];
    for (const token of tokens) {
      const m = await publicClient.readContract({ address: this.address, abi: stoviaAbi, functionName: "getMarket", args: [token] });
      const actions = decideActions(m, now, {
        pokeEnabled: config.pokeEnabled,
        pokeIntervalSecs: config.pokeIntervalSecs,
        lastPokeAt: this.lastPoke.get(token) || 0,
      });
      for (const a of actions) items.push({ token, symbol: m.symbol, ...a });
    }
    return { now, items };
  }

  /** Simulate, then send (or log in dry-run). Returns a result record; never throws for one market. */
  async execute(item, now) {
    const { publicClient, walletClient, config, log } = this.d;
    const call = { address: this.address, abi: stoviaAbi, functionName: item.action, args: [item.token] };
    try {
      const { request } = await publicClient.simulateContract({ ...call, account: config.account || undefined });
      if (config.dryRun || !walletClient) {
        log.info({ ...item }, "dry-run: would send");
        return { ...item, result: "dry-run" };
      }
      const hash = await walletClient.writeContract(request);
      if (item.action === "poke") this.lastPoke.set(item.token, Number(now));
      const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 60_000 });
      log.info({ ...item, hash, status: receipt.status }, "sent");
      return { ...item, result: receipt.status, hash };
    } catch (e) {
      const msg = e?.shortMessage || e?.message || String(e);
      log.warn({ ...item, err: msg }, "skipped (simulation or send failed)");
      return { ...item, result: "skipped", error: msg };
    }
  }

  /** One full pass: plan, then execute sequentially (one nonce stream, no races). */
  async run() {
    const { now, items } = await this.plan();
    const results = [];
    for (const item of items) results.push(await this.execute(item, now));
    return { now, results };
  }
}

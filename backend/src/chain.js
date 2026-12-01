// viem public client for Elysium plus small, cached, best-effort contract reads.
// Nothing here throws to callers of the cached helpers: when the RPC is down they return the last
// known value (or null) so the API keeps serving from the index.
import { createPublicClient, defineChain, http, zeroAddress } from 'viem';
import { stoviaAbi } from './abi.js';

export const withTimeout = (p, ms) => {
  let t;
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`timeout after ${ms}ms`)), ms); })]).finally(() => clearTimeout(t));
};

export function elysiumChain(cfg) {
  return defineChain({
    id: cfg.chainId,
    name: cfg.chainName,
    nativeCurrency: { name: cfg.nativeSymbol, symbol: cfg.nativeSymbol, decimals: cfg.nativeDecimals },
    rpcUrls: { default: { http: [cfg.rpcUrl] } },
    ...(cfg.explorerUrl ? { blockExplorers: { default: { name: 'Explorer', url: cfg.explorerUrl } } } : {}),
  });
}

export function createChain(cfg, log) {
  // retryCount 0: the indexer owns retry/backoff, and API reads must fail fast.
  const client = createPublicClient({ chain: elysiumChain(cfg), transport: http(cfg.rpcUrl, { timeout: 10_000, retryCount: 0 }) });
  const cache = new Map(); // key -> { value, at, inflight }

  /** Cached read. Returns the cached value immediately if fresh; otherwise refreshes (bounded wait). */
  async function cached(key, ttlMs, fn, { waitMs = 3_000 } = {}) {
    const hit = cache.get(key) ?? { value: null, at: 0, inflight: null };
    if (Date.now() - hit.at < ttlMs) return hit.value;
    if (!hit.inflight) {
      hit.inflight = withTimeout(fn(), 8_000)
        .then((value) => { hit.value = value; hit.at = Date.now(); hit.error = null; })
        .catch((err) => { hit.at = Date.now() - ttlMs + Math.min(ttlMs, 10_000); hit.error = err.message; log?.debug?.({ key, err: err.message }, 'chain read failed'); })
        .finally(() => { hit.inflight = null; });
      cache.set(key, hit);
    }
    if (waitMs > 0) await withTimeout(hit.inflight, waitMs).catch(() => {});
    return hit.value;
  }
  /** Cached value without waiting on the network (kicks off a refresh in the background). */
  function peek(key, ttlMs, fn) {
    cached(key, ttlMs, fn, { waitMs: 0 }).catch(() => {});
    return cache.get(key)?.value ?? null;
  }

  const read = (functionName, args) => client.readContract({ address: cfg.stoviaAddress, abi: stoviaAbi, functionName, args });
  const configured = cfg.stoviaAddress !== zeroAddress;

  return {
    client,
    async contractDeployed() {
      if (!configured) return false;
      const v = await cached('deployed', 60_000, async () => {
        const code = await client.getCode({ address: cfg.stoviaAddress });
        return !!code && code !== '0x';
      });
      return v ?? false;
    },
    /** { currentMcapWei, twapWei } for a token, or null. `wait=false` never blocks on the RPC. */
    async marketLive(token, { wait = true } = {}) {
      if (!configured) return null;
      const fn = async () => {
        const [mcap, twap] = await Promise.all([read('currentMcap', [token]), read('currentTwap', [token])]);
        return { currentMcapWei: mcap.toString(), twapWei: twap.toString() };
      };
      return wait ? cached(`live:${token}`, 15_000, fn) : peek(`live:${token}`, 15_000, fn);
    },
    /** payoutOf(token, bettor) as a wei string, or null when unknown. */
    async payoutOf(token, bettor) {
      if (!configured) return null;
      return cached(`payout:${token}:${bettor}`, 15_000, async () => (await read('payoutOf', [token, bettor])).toString(), { waitMs: 2_000 });
    },
  };
}

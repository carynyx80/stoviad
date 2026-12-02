// POST /rpc: read-only JSON-RPC passthrough to RPC_URL, so the web app can use a keyed provider
// without shipping the key. Only allowlisted read methods are forwarded; anything else (including
// eth_sendRawTransaction: wallets broadcast through their own RPC) is rejected per request.
import { withTimeout } from './chain.js';

export const RPC_ALLOWLIST = new Set([
  'eth_chainId', 'net_version', 'web3_clientVersion', 'eth_blockNumber', 'eth_syncing',
  'eth_call', 'eth_estimateGas', 'eth_gasPrice', 'eth_maxPriorityFeePerGas', 'eth_feeHistory', 'eth_blobBaseFee',
  'eth_getBalance', 'eth_getCode', 'eth_getStorageAt', 'eth_getTransactionCount',
  'eth_getBlockByNumber', 'eth_getBlockByHash', 'eth_getBlockReceipts',
  'eth_getTransactionByHash', 'eth_getTransactionReceipt', 'eth_getLogs',
]);
const MAX_BATCH = 50;

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

export async function rpcProxy(app, { cfg }) {
  app.post('/rpc', {
    bodyLimit: 256 * 1024,
    config: { rateLimit: { max: cfg.rpcProxyRateMax, timeWindow: '1 minute' } },
  }, async (req, reply) => {
    const body = req.body;
    const isBatch = Array.isArray(body);
    const calls = isBatch ? body : [body];
    if (!calls.length || calls.length > MAX_BATCH || calls.some((c) => !c || typeof c !== 'object' || typeof c.method !== 'string')) {
      return reply.code(400).send(rpcError(null, -32600, `invalid request (expect a JSON-RPC object or a batch of 1..${MAX_BATCH})`));
    }
    const rejected = new Map();
    const forward = [];
    for (const c of calls) {
      if (RPC_ALLOWLIST.has(c.method)) forward.push({ jsonrpc: '2.0', id: c.id ?? null, method: c.method, params: c.params ?? [] });
      else rejected.set(c, rpcError(c.id, -32601, `method ${c.method} not allowed by the Stoxhome RPC proxy`));
    }
    let results = [];
    if (forward.length) {
      try {
        const res = await withTimeout(fetch(cfg.rpcUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(forward.length === 1 && !isBatch ? forward[0] : forward),
        }), 15_000);
        const json = await res.json();
        results = Array.isArray(json) ? json : [json];
      } catch (err) {
        req.log.warn({ err: err.message }, 'rpc upstream failed');
        const out = calls.map((c) => rejected.get(c) ?? rpcError(c.id, -32603, 'upstream RPC unavailable'));
        return reply.code(502).send(isBatch ? out : out[0]);
      }
    }
    const byId = new Map(results.map((r) => [JSON.stringify(r?.id ?? null), r]));
    const out = calls.map((c) => rejected.get(c) ?? byId.get(JSON.stringify(c.id ?? null)) ?? rpcError(c.id, -32603, 'no response from upstream'));
    return isBatch ? out : out[0];
  });
}

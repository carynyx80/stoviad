import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { getAddress, isAddress } from 'viem';
import { z } from 'zod';
import { VERSION, publicConfig } from './config.js';
import { buildViews, MARKET_STATUSES } from './views.js';
import { rpcProxy } from './rpcProxy.js';
import { withTimeout } from './chain.js';

const ListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

const toAddress = (s) => (typeof s === 'string' && isAddress(s, { strict: false }) ? getAddress(s) : null);

/**
 * @param {object} o
 * @param {object} o.cfg       loadConfig() result
 * @param {object} o.store     MemoryStore | PostgresStore
 * @param {object} [o.chain]   createChain() result (optional: tests run without it)
 * @param {object} [o.indexer] Indexer (optional)
 */
export async function buildServer({ cfg, store, chain = null, indexer = null, logger }) {
  const app = Fastify({
    ...(logger ? { loggerInstance: logger } : { logger: { level: cfg.logLevel } }),
    trustProxy: true,
    bodyLimit: 1024 * 1024,
  });

  // ---- CORS
  const allowed = new Set(cfg.corsOrigins);
  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) return cb(null, true); // curl / server-to-server
      let ok = allowed.has(origin.replace(/\/$/, ''));
      if (!ok) { try { const u = new URL(origin); ok = u.protocol === 'https:' && u.hostname.endsWith('.vercel.app'); } catch { ok = false; } }
      cb(null, ok);
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    exposedHeaders: ['Retry-After'],
    maxAge: 600,
  });

  await app.register(rateLimit, {
    max: cfg.rateLimitMax,
    timeWindow: '1 minute',
    allowList: (req) => req.url === '/health',
  });

  // ---- read-only JSON-RPC passthrough (own per-route limit)
  await app.register(rpcProxy, { cfg });

  // ---- views cache (invalidated when the indexer stores new events)
  let viewsCache = null;
  async function views() {
    if (viewsCache && Date.now() - viewsCache.at < 5_000) return viewsCache.v;
    const v = buildViews(await store.snapshot());
    viewsCache = { v, at: Date.now() };
    return v;
  }
  app.decorate('invalidateViews', () => { viewsCache = null; });

  const page = (arr, q) => {
    const { limit, offset } = ListQuery.parse(q ?? {});
    return { items: arr.slice(offset, offset + limit), total: arr.length, limit, offset };
  };

  /** Best-effort live curve data from the contract views (cached; never fails the request). */
  async function withLive(m, { wait }) {
    if (!m) return m;
    if (m.settlement) return { ...m, currentMcapWei: m.mcapWei ?? null, twapWei: m.settlement.twapMcapWei };
    const live = chain ? await chain.marketLive(m.id ?? m.address, { wait }).catch(() => null) : null;
    return { ...m, currentMcapWei: live?.currentMcapWei ?? m.mcapWei ?? null, twapWei: live?.twapWei ?? null };
  }

  const indexerStatus = () => (indexer ? indexer.status() : { running: false, indexedBlock: null });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof z.ZodError) return reply.code(400).send({ error: 'bad_request', issues: err.issues });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.code || 'error', message: err.message });
    req.log.error({ err }, 'unhandled error');
    return reply.code(500).send({ error: 'internal_error' });
  });
  app.setNotFoundHandler((req, reply) => reply.code(404).send({ error: 'not_found' }));

  // ---- routes
  app.get('/', async () => ({ name: 'stovia-api', version: VERSION, network: cfg.chainName, chainId: cfg.chainId, docs: '/config' }));

  app.get('/health', async () => {
    const ix = indexerStatus();
    let contractDeployed = false;
    if (chain) contractDeployed = await withTimeout(chain.contractDeployed(), 4_000).catch(() => false);
    return {
      ok: true,
      network: cfg.chainName,
      chainId: cfg.chainId,
      stoviaAddress: cfg.stoviaAddress,
      contractDeployed,
      db: store.kind,
      version: VERSION,
      indexedBlock: ix.indexedBlock ?? null,
      headBlock: ix.headBlock ?? null,
      indexer: { running: !!ix.running, lagBlocks: ix.lagBlocks ?? null, lastError: ix.lastError ?? null, lastSyncAt: ix.lastSyncAt ?? null },
      uptimeSec: Math.round(process.uptime()),
    };
  });

  app.get('/config', async () => publicConfig(cfg));

  app.get('/tokens', async (req) => page((await views()).tokens, req.query));
  app.get('/tokens/:address', async (req, reply) => {
    const addr = toAddress(req.params.address);
    if (!addr) return reply.code(400).send({ error: 'invalid_address' });
    const v = await views();
    const t = v.token(addr);
    if (!t) return reply.code(404).send({ error: 'token_not_found' });
    const live = await withLive(v.market(addr), { wait: true });
    return { ...t, currentMcapWei: live.currentMcapWei, twapWei: live.twapWei };
  });

  app.get('/markets', async (req, reply) => {
    const status = typeof req.query?.status === 'string' ? req.query.status : null;
    const accepted = [...MARKET_STATUSES, 'settled'];
    if (status && !accepted.includes(status)) return reply.code(400).send({ error: 'invalid_status', accepted });
    const all = (await views()).markets;
    const filtered = !status ? all : status === 'settled' ? all.filter((m) => m.settlement) : all.filter((m) => m.status === status);
    const p = page(filtered, req.query);
    p.items = await Promise.all(p.items.map((m) => withLive(m, { wait: false })));
    return p;
  });
  app.get('/markets/:address', async (req, reply) => {
    const addr = toAddress(req.params.address);
    if (!addr) return reply.code(400).send({ error: 'invalid_market_id' });
    const m = (await views()).market(addr);
    if (!m) return reply.code(404).send({ error: 'market_not_found' });
    return withLive(m, { wait: true });
  });

  app.get('/stats', async () => ({ ...(await views()).stats, indexer: { ...(await store.counts()), indexedBlock: indexerStatus().indexedBlock ?? null } }));

  app.get('/creators', async (req) => page((await views()).creators, req.query));
  app.get('/creators/:address', async (req, reply) => {
    const addr = toAddress(req.params.address);
    if (!addr) return reply.code(400).send({ error: 'invalid_address' });
    const c = (await views()).creator(addr);
    return c ?? reply.code(404).send({ error: 'creator_not_found' });
  });

  // Bets of one wallet. Sides appear only after BetRevealed; empty (not 404) for unknown wallets.
  app.get('/portfolio/:address', async (req, reply) => {
    const addr = toAddress(req.params.address);
    if (!addr) return reply.code(400).send({ error: 'invalid_address' });
    const p = (await views()).portfolio(addr);
    if (chain) {
      // Prefer the contract's payoutOf for settled, revealed, unclaimed bets (best effort).
      const found = new Map();
      await withTimeout(Promise.all(p.bets.map(async (b) => {
        if (b.claimed || !b.revealed || !['survived', 'died'].includes(b.marketStatus)) return;
        const onchain = await chain.payoutOf(b.token, addr).catch(() => null);
        if (onchain != null) found.set(b.token, onchain);
      })), 2_500).catch(() => {});
      for (const b of p.bets) if (found.has(b.token)) Object.assign(b, { payoutWei: found.get(b.token), payoutSource: 'chain' });
    }
    return p;
  });

  return app;
}

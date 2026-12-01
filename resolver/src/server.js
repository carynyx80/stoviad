// Minimal HTTP surface: health and a read-only view of pending keeper work.
import Fastify from "fastify";

const json = (v) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x)));

export function buildServer({ config, keeper, worker, logger = true }) {
  const app = Fastify({ logger });
  let cache = null; // { at, body } — /queue hits the RPC, so cache briefly

  app.get("/health", async () => ({
    ok: true,
    chainId: config.chainId,
    stoviaAddress: config.deployed ? config.stoviaAddress : null,
    keeper: config.account ? config.account.address : null,
    dryRun: config.dryRun,
    lastRunAt: worker.lastRunAt,
    lastError: worker.lastError,
  }));

  app.get("/queue", async (_req, reply) => {
    if (!config.deployed) return { deployed: false, now: null, items: [] };
    if (cache && Date.now() - cache.at < 5000) return cache.body;
    try {
      const { now, items } = await keeper.plan();
      const body = json({ deployed: true, now, items, lastResults: worker.lastResults });
      cache = { at: Date.now(), body };
      return body;
    } catch (e) {
      return reply.code(503).send({ error: "rpc_unavailable", message: e?.shortMessage || e?.message || String(e) });
    }
  });

  return app;
}

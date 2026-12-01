import pino from 'pino';
import { loadConfig, redactUrl, VERSION } from './config.js';
import { createStore } from './store/index.js';
import { createChain } from './chain.js';
import { Indexer } from './indexer.js';
import { buildServer } from './server.js';

const log = pino({ level: process.env.LOG_LEVEL || 'info', base: { service: 'stovia-api', version: VERSION } });

let cfg;
try {
  cfg = loadConfig();
} catch (err) {
  log.fatal(err.message);
  process.exit(1);
}

log.info({
  chainId: cfg.chainId, network: cfg.chainName, stoviaAddress: cfg.stoviaAddress, deployBlock: cfg.deployBlock,
  rpc: redactUrl(cfg.rpcUrl), rpcIsDefault: cfg.rpcIsDefault, confirmations: cfg.confirmations, pollMs: cfg.pollMs,
  maxBlockRange: cfg.maxBlockRange, db: cfg.databaseUrl ? 'postgres' : 'memory', cors: cfg.corsOrigins,
}, 'starting');
if (!cfg.contractConfigured) log.warn('STOVIA_ADDRESS is the zero address: contract not deployed yet, API serves empty lists');

const store = await createStore(cfg, log);
if (cfg.devSeed) {
  const { fakeEvents } = await import('../scripts/fake-events.js');
  const r = await store.recordEvents(fakeEvents());
  log.warn({ ...r }, 'DEV_SEED=1: seeded fake events (never enable in production)');
}
const chain = createChain(cfg, log);
let app;
const indexer = new Indexer({ cfg, store, client: chain.client, log: log.child({ component: 'indexer' }), onData: () => app?.invalidateViews() });
app = await buildServer({ cfg, store, chain, indexer, logger: log });

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  log.info({ signal }, 'shutting down');
  const force = setTimeout(() => { log.error('forced exit after 10s'); process.exit(1); }, 10_000);
  force.unref();
  try {
    await indexer.stop();
    await app.close();
    await store.close();
    log.info('shutdown complete');
    process.exit(0);
  } catch (err) {
    log.error({ err: err.message }, 'error during shutdown');
    process.exit(1);
  }
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (err) => log.error({ err: String(err?.message || err) }, 'unhandledRejection'));

try {
  await app.listen({ port: cfg.port, host: cfg.host });
} catch (err) {
  log.fatal({ err: err.message }, 'failed to listen');
  process.exit(1);
}

// The indexer never blocks the API: with no RPC it logs, backs off and retries.
if (cfg.indexerEnabled) indexer.start().catch((err) => log.error({ err: err.message }, 'indexer failed to start'));
else log.warn('INDEXER_ENABLED=0: indexer disabled, API serves the existing store only');

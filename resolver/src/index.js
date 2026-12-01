// Entry point: load config, wire the keeper, start HTTP + the keeper loop.
import { loadConfig } from "./config.js";
import { Keeper, makeClients } from "./keeper.js";
import { Worker } from "./worker.js";
import { buildServer } from "./server.js";

async function main() {
  const config = loadConfig(process.env); // also deletes KEEPER_PRIVATE_KEY from process.env
  const { publicClient, walletClient } = makeClients(config);

  const keeper = new Keeper({ config, publicClient, walletClient, log: console });
  const worker = new Worker({ keeper, intervalMs: config.workerIntervalMs, log: console });
  const server = buildServer({ config, keeper, worker, logger: { level: config.logLevel } });
  keeper.d.log = server.log;
  worker.log = server.log;
  await server.listen({ port: config.port, host: config.host });
  server.log.info(
    {
      chainId: config.chainId,
      rpc: config.rpcUrl || null,
      stovia: config.deployed ? config.stoviaAddress : "not deployed",
      keeper: config.account ? config.account.address : null,
      dryRun: config.dryRun,
      poke: config.pokeEnabled ? `${config.pokeIntervalSecs}s` : "off",
    },
    "stovia keeper up",
  );
  if (!config.deployed) server.log.warn("STOVIA_ADDRESS is the zero address: contract not deployed yet, keeper idles");
  else if (!config.rpcUrl) server.log.warn("RPC_URL is not set: keeper idles");
  if (config.deployed && config.rpcUrl) worker.start();

  const shutdown = async () => {
    worker.stop();
    await server.close();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((e) => {
  console.error("fatal:", e.message); // message only: never dump env or key material
  process.exit(1);
});

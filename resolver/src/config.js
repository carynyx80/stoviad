// Keeper configuration. Defaults come from the shared config (packages/config/stovia.json) when it
// is reachable from this package (monorepo checkout); env vars always win. Nothing chain-specific is
// hard-coded here: if neither source sets a value the keeper idles and says so.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getAddress, isAddress, zeroAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";

function loadSharedConfig() {
  const url = new URL("../../packages/config/stovia.json", import.meta.url);
  try {
    return JSON.parse(readFileSync(fileURLToPath(url), "utf8"));
  } catch {
    return {};
  }
}

function bool(v, dflt) {
  if (v === undefined || v === "") return dflt;
  return ["1", "true", "yes", "on"].includes(String(v).toLowerCase());
}

function num(v, dflt) {
  if (v === undefined || v === "") return dflt;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new Error(`invalid number: ${v}`);
  return n;
}

/** Parse a private key. Returns null when absent. Throws (without echoing the value) when malformed. */
export function parsePrivateKey(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  let k = String(raw).trim();
  if (!k.startsWith("0x")) k = `0x${k}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(k)) throw new Error("KEEPER_PRIVATE_KEY must be 32 bytes of hex");
  return k;
}

/**
 * Build the config from an env object. Reads KEEPER_PRIVATE_KEY and deletes it from `env` so the
 * key does not linger in process.env (child processes, crash dumps, debug endpoints).
 */
export function loadConfig(env = process.env, shared = loadSharedConfig()) {
  const chain = shared.chain || {};
  const rawAddress = env.STOVIA_ADDRESS || shared.stoviaAddress || zeroAddress;
  if (!isAddress(rawAddress, { strict: false })) throw new Error("STOVIA_ADDRESS is not a valid address");
  const stoviaAddress = getAddress(rawAddress);

  const pk = parsePrivateKey(env.KEEPER_PRIVATE_KEY);
  delete env.KEEPER_PRIVATE_KEY;
  const account = pk ? privateKeyToAccount(pk) : null;

  const chainId = num(env.CHAIN_ID, chain.id ?? 0);
  return {
    chainId,
    chainName: chain.name || `Chain ${chainId}`,
    rpcUrl: env.RPC_URL || chain.rpcUrl || "",
    nativeSymbol: chain.nativeSymbol || "HYPE",
    nativeDecimals: chain.nativeDecimals ?? 18,
    stoviaAddress,
    deployed: stoviaAddress !== zeroAddress,
    account,
    dryRun: !account,
    workerIntervalMs: Math.max(1000, num(env.WORKER_INTERVAL_MS, 30000)),
    pokeEnabled: bool(env.POKE_ENABLED, true),
    pokeIntervalSecs: num(env.POKE_INTERVAL_SECS, 600),
    port: num(env.PORT, 8080),
    host: env.HOST || "0.0.0.0",
    logLevel: env.LOG_LEVEL || "info",
  };
}

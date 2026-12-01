// Self-contained config (mirrors packages/config/stovia.json; Railway builds only backend/).
// Every chain-specific value can be overridden from the environment; nothing chain-specific is
// hard-coded anywhere else in the backend.
import { z } from 'zod';
import { getAddress, isAddress, zeroAddress } from 'viem';

export const VERSION = '0.2.0';

/** Defaults, mirroring packages/config/stovia.json (Elysium testnet). */
export const STOVIA = Object.freeze({
  name: 'Stovia',
  chain: Object.freeze({
    id: 99801,
    name: 'Elysium Testnet',
    rpcUrl: 'https://testnet-rpc.elysium.kinetiq.xyz',
    explorerUrl: '',
    nativeSymbol: 'HYPE',
    nativeDecimals: 18,
  }),
  stoviaAddress: zeroAddress,
  deployBlock: 0,
  companyWallet: zeroAddress,
  platformFeeBps: 10,
  creatorFeeBps: 10,
  domain: 'www.stovia.xyz',
});

/** Known Elysium chains. Anything else needs ALLOW_ANY_CHAIN=1 (e.g. a local hardhat node). */
export const KNOWN_CHAINS = Object.freeze({
  99801: 'Elysium Testnet',
  99901: 'Elysium', // UNVERIFIED mainnet id (Kinetiq docs disagree)
});

const DEFAULT_CORS = 'https://www.stovia.xyz,https://stovia.xyz,http://localhost:3100';

const emptyToUndef = (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const opt = (schema) => z.preprocess(emptyToUndef, schema);
const address = z.string().trim().refine((s) => isAddress(s, { strict: false }), 'invalid 0x address').transform((s) => getAddress(s));
const bool = z.preprocess((v) => (v === undefined || v === '' ? undefined : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase())), z.boolean().default(false));

const EnvSchema = z.object({
  PORT: opt(z.coerce.number().int().min(1).max(65535).default(8080)),
  HOST: opt(z.string().default('0.0.0.0')),
  CHAIN_ID: opt(z.coerce.number().int().positive().default(STOVIA.chain.id)),
  CHAIN_NAME: opt(z.string().optional()),
  ALLOW_ANY_CHAIN: bool,
  RPC_URL: opt(z.string().url().default(STOVIA.chain.rpcUrl)),
  EXPLORER_URL: opt(z.string().url().optional()),
  STOVIA_ADDRESS: opt(address.default(STOVIA.stoviaAddress)),
  DEPLOY_BLOCK: opt(z.coerce.number().int().min(0).default(STOVIA.deployBlock)),
  COMPANY_WALLET: opt(address.default(STOVIA.companyWallet)),
  CONFIRMATIONS: opt(z.coerce.number().int().min(0).max(1000).default(3)),
  POLL_MS: opt(z.coerce.number().int().min(250).default(4000)),
  MAX_BLOCK_RANGE: opt(z.coerce.number().int().min(1).max(1_000_000).default(2000)),
  REORG_DEPTH: opt(z.coerce.number().int().min(1).max(10_000).default(64)),
  INDEXER_ENABLED: z.preprocess((v) => (v === undefined || v === '' ? undefined : !['0', 'false', 'no', 'off'].includes(String(v).toLowerCase())), z.boolean().default(true)),
  RPC_PROXY_RATE_MAX: opt(z.coerce.number().int().positive().default(600)),
  CORS_ORIGINS: opt(z.string().default(DEFAULT_CORS)),
  DATABASE_URL: opt(z.string().optional()),
  RATE_LIMIT_MAX: opt(z.coerce.number().int().positive().default(300)),
  LOG_LEVEL: opt(z.string().default('info')),
  DEV_SEED: bool,
});

export function loadConfig(env = process.env) {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${issues}`);
  }
  const e = parsed.data;
  if (!KNOWN_CHAINS[e.CHAIN_ID] && !e.ALLOW_ANY_CHAIN) {
    throw new Error(`CHAIN_ID ${e.CHAIN_ID} is not an Elysium chain (${Object.keys(KNOWN_CHAINS).join('/')}). Set ALLOW_ANY_CHAIN=1 to run against another chain (e.g. a local node).`);
  }
  const chainName = e.CHAIN_NAME ?? KNOWN_CHAINS[e.CHAIN_ID] ?? `Chain ${e.CHAIN_ID}`;
  return Object.freeze({
    port: e.PORT,
    host: e.HOST,
    chainId: e.CHAIN_ID,
    chainName,
    nativeSymbol: STOVIA.chain.nativeSymbol,
    nativeDecimals: STOVIA.chain.nativeDecimals,
    rpcUrl: e.RPC_URL,
    rpcIsDefault: !env.RPC_URL,
    explorerUrl: e.EXPLORER_URL ?? STOVIA.chain.explorerUrl,
    stoviaAddress: e.STOVIA_ADDRESS,
    contractConfigured: e.STOVIA_ADDRESS !== zeroAddress,
    deployBlock: e.DEPLOY_BLOCK,
    companyWallet: e.COMPANY_WALLET,
    confirmations: e.CONFIRMATIONS,
    pollMs: e.POLL_MS,
    maxBlockRange: e.MAX_BLOCK_RANGE,
    reorgDepth: e.REORG_DEPTH,
    indexerEnabled: e.INDEXER_ENABLED,
    rpcProxyRateMax: e.RPC_PROXY_RATE_MAX,
    corsOrigins: e.CORS_ORIGINS.split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean),
    databaseUrl: e.DATABASE_URL,
    rateLimitMax: e.RATE_LIMIT_MAX,
    logLevel: e.LOG_LEVEL,
    devSeed: e.DEV_SEED,
  });
}

/** Hide credentials that providers embed in RPC URLs (path keys or ?api-key=). */
export function redactUrl(url) {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (/key|token|secret/i.test(k)) u.searchParams.set(k, '***');
    if (u.username || u.password) { u.username = '***'; u.password = ''; }
    u.pathname = u.pathname.replace(/\/[A-Za-z0-9_-]{24,}/g, '/***');
    return u.toString();
  } catch { return '***'; }
}

export function publicConfig(cfg) {
  return {
    name: STOVIA.name,
    chain: {
      id: cfg.chainId,
      name: cfg.chainName,
      explorerUrl: cfg.explorerUrl,
      nativeSymbol: cfg.nativeSymbol,
      nativeDecimals: cfg.nativeDecimals,
    },
    // Read-only JSON-RPC passthrough to the backend's RPC_URL (hides provider keys).
    rpcProxy: '/rpc',
    stoviaAddress: cfg.stoviaAddress,
    contractConfigured: cfg.contractConfigured,
    deployBlock: cfg.deployBlock,
    companyWallet: cfg.companyWallet,
    platformFeeBps: STOVIA.platformFeeBps,
    creatorFeeBps: STOVIA.creatorFeeBps,
    totalFeeBps: STOVIA.platformFeeBps + STOVIA.creatorFeeBps,
    domain: STOVIA.domain,
    version: VERSION,
  };
}

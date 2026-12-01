import { defineChain, getAddress, isAddress, zeroAddress, type Address } from "viem";
import cfg from "@/stovia.config.json";

export const STOVIA = cfg;
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/+$/, "");

const envStr = (v: string | undefined) => (v && v.trim().length > 0 ? v.trim() : undefined);
const addr = (v: string | undefined, fallback: string): Address => {
  const s = envStr(v) ?? fallback;
  return isAddress(s, { strict: false }) ? getAddress(s) : zeroAddress;
};

/* ---------- chain (Elysium; env overrides the config file) ---------- */
export const CHAIN_ID = Number(envStr(process.env.NEXT_PUBLIC_CHAIN_ID) ?? cfg.chain.id);
export const RPC_URL = envStr(process.env.NEXT_PUBLIC_RPC_URL) ?? cfg.chain.rpcUrl;
export const EXPLORER_URL = (envStr(process.env.NEXT_PUBLIC_EXPLORER_URL) ?? cfg.chain.explorerUrl ?? "").replace(/\/+$/, "");
export const NATIVE_SYMBOL = cfg.chain.nativeSymbol; // "HYPE"
export const NATIVE_DECIMALS = cfg.chain.nativeDecimals; // 18
export const CHAIN_NAME = cfg.chain.name;

export const elysium = defineChain({
  id: CHAIN_ID,
  name: CHAIN_NAME,
  nativeCurrency: { name: NATIVE_SYMBOL, symbol: NATIVE_SYMBOL, decimals: NATIVE_DECIMALS },
  rpcUrls: { default: { http: [RPC_URL] } },
  ...(EXPLORER_URL ? { blockExplorers: { default: { name: `${CHAIN_NAME} explorer`, url: EXPLORER_URL } } } : {}),
  testnet: /testnet/i.test(CHAIN_NAME),
});

/* ---------- contract ---------- */
export const STOVIA_ADDRESS: Address = addr(process.env.NEXT_PUBLIC_STOVIA_ADDRESS, cfg.stoviaAddress);
/** Zero address = not deployed yet; every tx button shows a "soon" state. */
export const CONTRACT_LIVE = STOVIA_ADDRESS !== zeroAddress;
export const COMPANY_WALLET: Address = addr(undefined, cfg.companyWallet);
export const DEPLOY_BLOCK = BigInt(cfg.deployBlock ?? 0);

/* ---------- fees (defaults; the contract's live values are read in the admin console) ---------- */
export const PLATFORM_FEE_BPS = cfg.platformFeeBps;
export const CREATOR_FEE_BPS = cfg.creatorFeeBps;
export const PLATFORM_FEE_PCT = cfg.platformFeeBps / 100; // 0.1
export const CREATOR_FEE_PCT = cfg.creatorFeeBps / 100; // 0.1

/* ---------- curve defaults (IStovia.sol; used for local math before the contract answers) ---------- */
export const TOTAL_SUPPLY = BigInt("1000000000000000000000000000"); // 1e9 * 1e18
export const DEFAULT_VIRTUAL_NATIVE = BigInt("30000000000000000000"); // 30 HYPE
export const DEFAULT_VIRTUAL_TOKENS = BigInt("1073000000000000000000000000"); // 1.073e9 * 1e18
export const MIN_DURATION_S = 3600;
export const MAX_DURATION_S = 30 * 86400;
export const REVEAL_WINDOW_S = 86400;
export const SIDE_SURVIVE = 1 as const;
export const SIDE_DIE = 2 as const;

/* ---------- explorer links (empty when no explorer is configured) ---------- */
export const explorerTx = (hash: string): string | null => (EXPLORER_URL ? `${EXPLORER_URL}/tx/${hash}` : null);
export const explorerAddress = (a: string): string | null => (EXPLORER_URL ? `${EXPLORER_URL}/address/${a}` : null);

/**
 * Built-in Stoxhome bonding curve (constant product on virtual reserves, see IStovia.sol).
 * Quotes come from the contract (quoteBuy / quoteSell); the local math below mirrors the
 * spec formulas exactly (integer division, bigint) and is used before the contract answers,
 * for previews on the launch form, and when the RPC is unreachable.
 */
import type { Address } from "viem";
import { stoviaAbi } from "@/lib/abi";
import { publicClient } from "@/lib/chain";
import { CONTRACT_LIVE, CREATOR_FEE_BPS, DEFAULT_VIRTUAL_NATIVE, DEFAULT_VIRTUAL_TOKENS, PLATFORM_FEE_BPS, STOVIA_ADDRESS, TOTAL_SUPPLY } from "@/lib/config";

const BPS = BigInt(10_000);
const ZERO = BigInt(0);

export type CurveState = { virtualNative: bigint; virtualTokens: bigint; realTokens?: bigint };
export type Fees = { platformFeeBps: number; creatorFeeBps: number };
export type Quote = { out: bigint; platformFee: bigint; creatorFee: bigint; source: "contract" | "local" };

export const DEFAULT_FEES: Fees = { platformFeeBps: PLATFORM_FEE_BPS, creatorFeeBps: CREATOR_FEE_BPS };
export const DEFAULT_CURVE: CurveState = { virtualNative: DEFAULT_VIRTUAL_NATIVE, virtualTokens: DEFAULT_VIRTUAL_TOKENS };

function feesOn(amount: bigint, f: Fees) {
  const platformFee = (amount * BigInt(f.platformFeeBps)) / BPS;
  const creatorFee = (amount * BigInt(f.creatorFeeBps)) / BPS;
  return { platformFee, creatorFee };
}

/** buy: net = value - fees; tokensOut = vT - (vN * vT) / (vN + net) */
export function localQuoteBuy(s: CurveState, nativeIn: bigint, f: Fees = DEFAULT_FEES): Quote {
  if (nativeIn <= ZERO) return { out: ZERO, platformFee: ZERO, creatorFee: ZERO, source: "local" };
  const { platformFee, creatorFee } = feesOn(nativeIn, f);
  const net = nativeIn - platformFee - creatorFee;
  let out = s.virtualTokens - (s.virtualNative * s.virtualTokens) / (s.virtualNative + net);
  if (s.realTokens != null && out > s.realTokens) out = s.realTokens;
  return { out, platformFee, creatorFee, source: "local" };
}

/** sell: gross = vN - (vN * vT) / (vT + tokensIn); out = gross - fees */
export function localQuoteSell(s: CurveState, tokensIn: bigint, f: Fees = DEFAULT_FEES): Quote {
  if (tokensIn <= ZERO) return { out: ZERO, platformFee: ZERO, creatorFee: ZERO, source: "local" };
  const gross = s.virtualNative - (s.virtualNative * s.virtualTokens) / (s.virtualTokens + tokensIn);
  const { platformFee, creatorFee } = feesOn(gross, f);
  return { out: gross - platformFee - creatorFee, platformFee, creatorFee, source: "local" };
}

/** mcap = vN * TOTAL_SUPPLY / vT (wei) */
export function mcapOf(s: CurveState): bigint {
  return s.virtualTokens > ZERO ? (s.virtualNative * TOTAL_SUPPLY) / s.virtualTokens : ZERO;
}

/** Spot price in HYPE per whole token (float, display only). */
export function priceOf(s: CurveState): number {
  return s.virtualTokens > ZERO ? Number(s.virtualNative) / Number(s.virtualTokens) : 0;
}

/** Starting market cap with the default curve params (wei). */
export const START_MCAP_WEI = mcapOf(DEFAULT_CURVE);

/** Apply slippage (bps) to a quote's output. */
export const minOut = (out: bigint, slippageBps: number) => (out * (BPS - BigInt(slippageBps))) / BPS;

export async function quoteBuy(token: Address, nativeIn: bigint, fallback?: CurveState, f?: Fees): Promise<Quote> {
  if (CONTRACT_LIVE) {
    try {
      const [out, platformFee, creatorFee] = await publicClient().readContract({ address: STOVIA_ADDRESS, abi: stoviaAbi, functionName: "quoteBuy", args: [token, nativeIn] });
      return { out, platformFee, creatorFee, source: "contract" };
    } catch (e) {
      if (!fallback) throw e;
    }
  }
  if (!fallback) throw new Error("No curve state available for a quote.");
  return localQuoteBuy(fallback, nativeIn, f);
}

export async function quoteSell(token: Address, tokensIn: bigint, fallback?: CurveState, f?: Fees): Promise<Quote> {
  if (CONTRACT_LIVE) {
    try {
      const [out, platformFee, creatorFee] = await publicClient().readContract({ address: STOVIA_ADDRESS, abi: stoviaAbi, functionName: "quoteSell", args: [token, tokensIn] });
      return { out, platformFee, creatorFee, source: "contract" };
    } catch (e) {
      if (!fallback) throw e;
    }
  }
  if (!fallback) throw new Error("No curve state available for a quote.");
  return localQuoteSell(fallback, tokensIn, f);
}

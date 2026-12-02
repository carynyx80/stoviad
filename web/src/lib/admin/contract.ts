/** Owner-only Stoxhome actions and the contract config read used by the admin console. */
import type { Address } from "viem";
import { stoviaAbi } from "@/lib/abi";
import { publicClient } from "@/lib/chain";
import { CONTRACT_LIVE, STOVIA_ADDRESS } from "@/lib/config";
import type { StoviaCall } from "@/lib/tx";

export type ContractConfig = {
  owner: Address;
  treasury: Address;
  keeper: Address;
  treasuryAccrued: bigint;
  platformFeeBps: number;
  creatorFeeBps: number;
  maxFeeBps: number;
  initialVirtualNative: bigint;
  initialVirtualTokens: bigint;
  tokenCount: bigint;
  minDuration: bigint;
  maxDuration: bigint;
  revealWindow: bigint;
};

export async function readContractConfig(): Promise<ContractConfig | null> {
  if (!CONTRACT_LIVE) return null;
  const c = publicClient();
  const r = <F extends "owner" | "treasury" | "keeper" | "treasuryAccrued" | "platformFeeBps" | "creatorFeeBps" | "MAX_FEE_BPS" | "initialVirtualNative" | "initialVirtualTokens" | "tokenCount" | "MIN_DURATION" | "MAX_DURATION" | "REVEAL_WINDOW">(functionName: F) =>
    c.readContract({ address: STOVIA_ADDRESS, abi: stoviaAbi, functionName });
  const [owner, treasury, keeper, treasuryAccrued, platformFeeBps, creatorFeeBps, maxFeeBps, initialVirtualNative, initialVirtualTokens, tokenCount, minDuration, maxDuration, revealWindow] = await Promise.all([
    r("owner"),
    r("treasury"),
    r("keeper"),
    r("treasuryAccrued"),
    r("platformFeeBps"),
    r("creatorFeeBps"),
    r("MAX_FEE_BPS"),
    r("initialVirtualNative"),
    r("initialVirtualTokens"),
    r("tokenCount"),
    r("MIN_DURATION"),
    r("MAX_DURATION"),
    r("REVEAL_WINDOW"),
  ]);
  return {
    owner: owner as Address,
    treasury: treasury as Address,
    keeper: keeper as Address,
    treasuryAccrued: treasuryAccrued as bigint,
    platformFeeBps: Number(platformFeeBps),
    creatorFeeBps: Number(creatorFeeBps),
    maxFeeBps: Number(maxFeeBps),
    initialVirtualNative: initialVirtualNative as bigint,
    initialVirtualTokens: initialVirtualTokens as bigint,
    tokenCount: tokenCount as bigint,
    minDuration: minDuration as bigint,
    maxDuration: maxDuration as bigint,
    revealWindow: revealWindow as bigint,
  };
}

export const adminCalls = {
  setFees: (platformFeeBps: number, creatorFeeBps: number): StoviaCall => ({ functionName: "setFees", args: [platformFeeBps, creatorFeeBps] }),
  setCurveParams: (initialVirtualNative: bigint, initialVirtualTokens: bigint): StoviaCall => ({ functionName: "setCurveParams", args: [initialVirtualNative, initialVirtualTokens] }),
  setTreasury: (treasury: Address): StoviaCall => ({ functionName: "setTreasury", args: [treasury] }),
  setKeeper: (keeper: Address): StoviaCall => ({ functionName: "setKeeper", args: [keeper] }),
  withdrawTreasury: (): StoviaCall => ({ functionName: "withdrawTreasury", args: [] }),
};

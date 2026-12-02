/**
 * Typed builders for every user-facing Stoxhome write. Pass the result to useStoviaTx().
 * No operator, no resolver API: each call goes straight from the wallet to the contract.
 */
import { parseEventLogs, type Address, type Hex, type TransactionReceipt } from "viem";
import { stoviaAbi } from "@/lib/abi";
import type { StoviaCall } from "@/lib/tx";
import type { Side } from "./crypto";

export const calls = {
  launchToken: (name: string, symbol: string, uri: string, targetMcapWei: bigint, durationS: number, bondWei: bigint): StoviaCall => ({
    functionName: "launchToken",
    args: [name, symbol, uri, targetMcapWei, BigInt(durationS)],
    value: bondWei,
  }),
  buy: (token: Address, valueWei: bigint, minTokensOut: bigint): StoviaCall => ({ functionName: "buy", args: [token, minTokensOut], value: valueWei }),
  sell: (token: Address, tokensIn: bigint, minNativeOut: bigint): StoviaCall => ({ functionName: "sell", args: [token, tokensIn, minNativeOut] }),
  poke: (token: Address): StoviaCall => ({ functionName: "poke", args: [token] }),
  claimCreatorFees: (token: Address): StoviaCall => ({ functionName: "claimCreatorFees", args: [token] }),
  commitBet: (token: Address, commitment: Hex, amountWei: bigint): StoviaCall => ({ functionName: "commitBet", args: [token, commitment], value: amountWei }),
  revealBet: (token: Address, side: Side, salt: Hex): StoviaCall => ({ functionName: "revealBet", args: [token, side, salt] }),
  settle: (token: Address): StoviaCall => ({ functionName: "settle", args: [token] }),
  claimWinnings: (token: Address): StoviaCall => ({ functionName: "claimWinnings", args: [token] }),
  claimBond: (token: Address): StoviaCall => ({ functionName: "claimBond", args: [token] }),
  sweep: (token: Address): StoviaCall => ({ functionName: "sweep", args: [token] }),
};

/** Token address from a launchToken receipt (TokenLaunched event). */
export function launchedToken(receipt: TransactionReceipt): Address | null {
  try {
    const logs = parseEventLogs({ abi: stoviaAbi, logs: receipt.logs, eventName: "TokenLaunched" });
    return logs[0]?.args.token ?? null;
  } catch {
    return null;
  }
}

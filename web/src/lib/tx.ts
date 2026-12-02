"use client";

import { useCallback } from "react";
import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError, type Hex, type TransactionReceipt } from "viem";
import { useAccount, useConfig, useSwitchChain } from "wagmi";
import { simulateContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { stoviaAbi } from "@/lib/abi";
import { CONTRACT_LIVE, elysium, STOVIA_ADDRESS } from "@/lib/config";

/** Every state-changing Stoxhome call, typed loosely at this one boundary. */
export type StoviaCall = {
  functionName:
    | "launchToken"
    | "buy"
    | "sell"
    | "poke"
    | "claimCreatorFees"
    | "commitBet"
    | "revealBet"
    | "settle"
    | "claimWinnings"
    | "claimBond"
    | "sweep"
    | "setFees"
    | "setCurveParams"
    | "setTreasury"
    | "setKeeper"
    | "withdrawTreasury";
  args: readonly unknown[];
  value?: bigint;
};

export type TxStep = "switching" | "simulating" | "signing" | "confirming";
export const stepLabel = (s: TxStep) =>
  s === "switching" ? "Switching your wallet to Elysium…" : s === "simulating" ? "Checking the transaction…" : s === "signing" ? "Approve in your wallet…" : "Confirming on Elysium…";

export class NotDeployedError extends Error {
  constructor() {
    super("The Stoxhome contract isn't deployed on Elysium yet. Nothing was signed or sent.");
    this.name = "NotDeployedError";
  }
}

export class TxFailedError extends Error {
  constructor(message: string, readonly hash?: Hex) {
    super(message);
    this.name = "TxFailedError";
  }
}

/** Human-readable error text from anything thrown (wallet, RPC, contract revert, our own). */
export function errText(e: unknown): string {
  if (e == null) return "Unknown error";
  if (typeof e === "string") return e;
  if (e instanceof BaseError) {
    if (e.walk((x) => x instanceof UserRejectedRequestError)) return "Request rejected in your wallet.";
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    if (revert) return revert.data?.errorName ? `Reverted: ${revert.data.errorName}${revert.data.args?.length ? `(${revert.data.args.join(", ")})` : ""}` : revert.reason ?? revert.shortMessage;
    return e.shortMessage || e.message;
  }
  if (e instanceof Error) return e.message || e.name;
  try {
    return JSON.stringify(e, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  } catch {
    return String(e);
  }
}

export const txHashOf = (e: unknown): Hex | undefined => (e instanceof TxFailedError ? e.hash : undefined);

/**
 * Send a Stoxhome contract call from the connected wallet: switch to Elysium if needed,
 * simulate (surfaces revert reasons before signing), sign, then wait for the receipt.
 */
export function useStoviaTx() {
  const config = useConfig();
  const { chainId } = useAccount();
  const { switchChainAsync } = useSwitchChain();

  return useCallback(
    async (call: StoviaCall, onStep?: (step: TxStep, hash?: Hex) => void): Promise<{ hash: Hex; receipt: TransactionReceipt }> => {
      if (!CONTRACT_LIVE) throw new NotDeployedError();
      if (chainId !== elysium.id) {
        onStep?.("switching");
        await switchChainAsync({ chainId: elysium.id });
      }
      const params = { address: STOVIA_ADDRESS, abi: stoviaAbi, chainId: elysium.id, ...call } as unknown as Parameters<typeof writeContract>[1];
      onStep?.("simulating");
      await simulateContract(config, params as unknown as Parameters<typeof simulateContract>[1]);
      onStep?.("signing");
      const hash = await writeContract(config, params);
      onStep?.("confirming", hash);
      const receipt = await waitForTransactionReceipt(config, { hash, chainId: elysium.id });
      if (receipt.status !== "success") throw new TxFailedError("Transaction reverted on-chain.", hash);
      return { hash, receipt };
    },
    [config, chainId, switchChainAsync],
  );
}

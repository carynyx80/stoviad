"use client";

import { useAccount, useBalance } from "wagmi";
import { elysium } from "@/lib/config";
import { weiToHype } from "@/lib/format";

/** Native HYPE balance of the connected wallet on Elysium. null = unknown/unavailable. */
export function useNativeBalance(pollMs = 30_000) {
  const { address } = useAccount();
  const q = useBalance({ address, chainId: elysium.id, query: { enabled: !!address, refetchInterval: pollMs } });
  return {
    wei: q.data?.value ?? null,
    balance: q.data ? weiToHype(q.data.value) : null,
    loading: q.isLoading,
    refetch: q.refetch,
  };
}

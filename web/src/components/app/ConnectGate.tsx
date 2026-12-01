"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useAccount } from "wagmi";
import type { Address } from "viem";
import { Wallet } from "lucide-react";
import { useConnectModal } from "@/components/wallet/ConnectModal";
import { EmptyState, Skeleton } from "./ui";

/** Renders children only with a connected wallet; otherwise a connect prompt. */
export function ConnectGate({ title, body, children }: { title: string; body: string; children: (address: Address) => ReactNode }) {
  const { address, isConnected } = useAccount();
  const { open } = useConnectModal();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!mounted) return <Skeleton rows={3} />;
  if (!isConnected || !address) {
    return (
      <EmptyState title={title} body={body}>
        <button type="button" onClick={open} className="inline-flex h-12 items-center gap-2 rounded-full bg-gold px-6 font-bold text-ink transition hover:bg-gold-hot focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold">
          <Wallet className="h-4 w-4" aria-hidden /> Connect wallet
        </button>
      </EmptyState>
    );
  }
  return <>{children(address)}</>;
}

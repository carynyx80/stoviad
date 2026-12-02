"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { zeroAddress } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { StoviaLogo } from "@/components/brand/StoviaLogo";
import { ShieldAlert, ShieldCheck, Wallet } from "lucide-react";
import { EmptyState, Skeleton } from "@/components/app/ui";
import { useConnectModal } from "@/components/wallet/ConnectModal";
import { stoviaAbi } from "@/lib/abi";
import { CHAIN_NAME, COMPANY_WALLET, CONTRACT_LIVE, elysium, STOVIA_ADDRESS } from "@/lib/config";
import { shortAddr } from "@/lib/format";
import { sameAddr } from "@/lib/markets/data";
import { ContractPanel } from "./ContractPanel";
import { CurvePanel } from "./CurvePanel";
import { KeeperPanel } from "./KeeperPanel";
import { DeployPanel } from "./DeployPanel";

export function AdminConsole() {
  return (
    <div className="relative min-h-[calc(100dvh-64px)] overflow-hidden bg-ink">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_85%_0%,rgba(34,197,94,0.07),transparent_50%),radial-gradient(ellipse_at_0%_100%,rgba(10,79,40,0.18),transparent_45%)]" />
      <header className="relative z-10 flex h-14 items-center justify-between gap-3 border-b border-line px-4 sm:px-8">
        <span className="inline-flex items-center gap-2 rounded-sm border border-blood-hot/50 bg-blood/20 px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-bone">
          <ShieldAlert className="h-3.5 w-3.5 text-blood-hot" aria-hidden /> Admin
        </span>
        <Link href="/" className="font-display text-base font-extrabold tracking-tight text-bone">
          <StoviaLogo markClassName="h-6 w-6" textClassName="text-[22px]" />
        </Link>
      </header>
      <div className="relative z-10 mx-auto max-w-[1400px] px-4 pb-16 pt-10 sm:px-8 sm:pt-14">
        <h1 className="font-display leading-[0.9] tracking-[-0.045em]">
          <span className="block text-[clamp(2.25rem,7vw,5.5rem)] font-extrabold text-bone">Company console</span>
          <span className="block font-serif text-[clamp(1.5rem,4vw,3rem)] font-normal italic tracking-[-0.02em] text-gold">your wallet, your signature.</span>
        </h1>
        <p className="mt-5 max-w-[60ch] text-base text-bone-dim">
          Owner actions on the Stoxhome contract are signed here by the owner wallet in your own browser wallet. Stoxhome never holds this key, and the contract never lets the owner touch bets or bonds. {CHAIN_NAME} only.
        </p>
        <div className="mt-10 sm:mt-14">
          <Gate />
        </div>
      </div>
    </div>
  );
}

function Gate() {
  const { address, isConnected } = useAccount();
  const { open } = useConnectModal();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const ownerQ = useReadContract({ address: STOVIA_ADDRESS, abi: stoviaAbi, functionName: "owner", chainId: elysium.id, query: { enabled: CONTRACT_LIVE } });
  // Live contract: its owner() decides. Not deployed: the configured company wallet (if any).
  const owner = CONTRACT_LIVE ? ownerQ.data : COMPANY_WALLET !== zeroAddress ? COMPANY_WALLET : undefined;

  if (!mounted || (CONTRACT_LIVE && ownerQ.isLoading)) return <Skeleton rows={3} />;
  if (!isConnected || !address) {
    return (
      <EmptyState title="Connect the owner wallet" body={owner ? `Only ${shortAddr(owner, 6, 6)} can use this console.` : "Connect the wallet that owns the Stoxhome contract."}>
        <button type="button" onClick={open} className="inline-flex h-12 items-center gap-2 rounded-full bg-gold px-6 font-bold text-ink transition hover:bg-gold-hot focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold">
          <Wallet className="h-4 w-4" aria-hidden /> Connect wallet
        </button>
      </EmptyState>
    );
  }
  if (CONTRACT_LIVE && ownerQ.isError) {
    return <EmptyState title="Couldn't read the contract owner" body="The Elysium RPC isn't answering. Refresh in a moment." />;
  }
  if (owner && !sameAddr(owner, address)) {
    return (
      <EmptyState title="Owner wallet only" body={<>Connected as <span className="font-mono text-bone">{shortAddr(address, 6, 6)}</span>. Switch to {shortAddr(owner, 6, 6)} in your wallet extension to continue.</>}>
        <button type="button" onClick={open} className="inline-flex h-12 items-center gap-2 rounded-full border border-line px-6 font-bold text-bone transition hover:border-gold/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold">
          <Wallet className="h-4 w-4" aria-hidden /> Change wallet
        </button>
      </EmptyState>
    );
  }
  return (
    <div className="space-y-10">
      <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-gold">
        <ShieldCheck className="h-4 w-4" aria-hidden /> {owner ? `Owner wallet verified · ${shortAddr(owner, 6, 6)}` : "Contract not deployed yet · deploy it below"}
      </p>
      {!CONTRACT_LIVE && <DeployPanel />}
      <ContractPanel />
      <CurvePanel />
      <KeeperPanel />
    </div>
  );
}

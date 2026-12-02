"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useAccount } from "wagmi";
import type { Hex, TransactionReceipt } from "viem";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, ExternalLink, Hourglass, Loader2, Wallet } from "lucide-react";
import { CONTRACT_LIVE, explorerTx } from "@/lib/config";
import { errText, stepLabel, txHashOf, useStoviaTx, type StoviaCall, type TxStep } from "@/lib/tx";
import { useConnectModal } from "./ConnectModal";

type Phase = { s: "idle" } | { s: "busy"; step: TxStep; hash?: Hex } | { s: "done"; hash: Hex } | { s: "error"; msg: string; hash?: Hex } | { s: "soon" };

/** Explorer link for a tx hash, or the short hash when no explorer is configured. */
export function TxLink({ hash, label = "View transaction" }: { hash: Hex | string; label?: string }) {
  const url = explorerTx(hash);
  if (!url) return <span className="font-mono text-xs text-bone-dim">tx {hash.slice(0, 10)}…{hash.slice(-6)}</span>;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono text-xs text-gold hover:text-gold-hot hover:underline">
      {label} <ExternalLink className="h-3 w-3" aria-hidden />
    </a>
  );
}

/**
 * Contract-call trigger. Not connected -> opens the wallet picker. Contract not deployed ->
 * "launching soon" (no fake txs). Otherwise: simulate, sign, wait for the receipt.
 */
export function TxButton({
  children,
  call,
  onSuccess,
  successText = "Confirmed.",
  tone = "gold",
  size = "lg",
  disabled,
  className = "",
}: {
  children: ReactNode;
  call?: StoviaCall | (() => StoviaCall | null) | null;
  onSuccess?: (receipt: TransactionReceipt, hash: Hex) => void;
  successText?: string;
  tone?: "gold" | "blood" | "bone" | "ghost";
  size?: "lg" | "sm";
  disabled?: boolean;
  className?: string;
}) {
  const { isConnected } = useAccount();
  const { open } = useConnectModal();
  const send = useStoviaTx();
  const [mounted, setMounted] = useState(false);
  const [phase, setPhase] = useState<Phase>({ s: "idle" });
  useEffect(() => setMounted(true), []);
  const connected = mounted && isConnected;

  const toneCls =
    tone === "blood"
      ? "bg-blood text-bone hover:bg-blood-hot"
      : tone === "bone"
        ? "bg-bone text-ink hover:bg-white"
        : tone === "ghost"
          ? "border border-line bg-ink text-bone hover:border-gold/60"
          : "bg-gold text-ink hover:bg-gold-hot";
  const sizeCls = size === "sm" ? "h-10 px-4 text-sm" : "h-14 px-6 text-base";
  const busy = phase.s === "busy";

  const onClick = async () => {
    if (!connected) return open();
    if (!CONTRACT_LIVE) return setPhase({ s: "soon" });
    const c = typeof call === "function" ? call() : call;
    if (!c) return;
    try {
      const { hash, receipt } = await send(c, (step, hash) => setPhase({ s: "busy", step, hash }));
      setPhase({ s: "done", hash });
      onSuccess?.(receipt, hash);
    } catch (e) {
      setPhase({ s: "error", msg: errText(e), hash: txHashOf(e) });
    }
  };

  return (
    <div className={className}>
      <button
        type="button"
        onClick={onClick}
        disabled={(disabled && connected) || busy}
        className={`inline-flex w-full items-center justify-center gap-2 rounded-sm font-display font-bold tracking-tight transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold disabled:cursor-not-allowed disabled:opacity-40 ${sizeCls} ${toneCls}`}
      >
        {!connected ? <Wallet className="h-4 w-4" aria-hidden /> : busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
        {!connected ? "Connect wallet to continue" : busy ? stepLabel(phase.step) : children}
      </button>
      <AnimatePresence>
        {phase.s === "soon" && connected && (
          <motion.p role="status" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-3 flex items-start gap-2 border-l-2 border-gold pl-3 text-sm text-bone-dim">
            <Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden />
            <span>
              <span className="font-semibold text-bone">Contract launching soon on Elysium.</span> Nothing was signed or sent — the Stoxhome contract isn&apos;t deployed yet.
            </span>
          </motion.p>
        )}
        {phase.s === "busy" && phase.hash && (
          <motion.p role="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-3">
            <TxLink hash={phase.hash} label="Pending · view transaction" />
          </motion.p>
        )}
        {phase.s === "done" && (
          <motion.p role="status" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-3 flex flex-wrap items-center gap-2 border-l-2 border-gold pl-3 text-sm text-bone">
            <CheckCircle2 className="h-4 w-4 text-gold" aria-hidden /> {successText} <TxLink hash={phase.hash} />
          </motion.p>
        )}
        {phase.s === "error" && (
          <motion.div role="alert" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-3 break-words border-l-2 border-blood-hot pl-3 text-sm text-bone">
            <p>{phase.msg}</p>
            {phase.hash && <TxLink hash={phase.hash} />}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useAccount, useDisconnect, useSwitchChain } from "wagmi";
import { Check, Copy, LogOut, Repeat, Wallet } from "lucide-react";
import { useNativeBalance } from "./useNativeBalance";
import { useConnectModal } from "./ConnectModal";
import { fmtHype, shortAddr } from "@/lib/format";
import { CHAIN_NAME, CONTRACT_LIVE, elysium, NATIVE_SYMBOL } from "@/lib/config";
import { BuiltOnElysium } from "@/components/brand/BuiltOnElysium";

export const BAR_HEIGHT = 64;

export function ConnectBar() {
  const { address, isConnected, isConnecting, isReconnecting, chainId, connector } = useAccount();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending: switching } = useSwitchChain();
  const { open } = useConnectModal();
  const { balance, loading } = useNativeBalance();
  const [mounted, setMounted] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => setMounted(true), []);

  const addr = address ?? "";
  const isOn = mounted && isConnected && !!address;
  const wrongNet = isOn && chainId !== elysium.id;
  const connecting = isConnecting || isReconnecting;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(addr);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div
      role="region"
      aria-label="Wallet"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-ink/95 backdrop-blur-md"
      style={{ height: BAR_HEIGHT, paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-gold/60 to-transparent" />
      <div className="mx-auto flex h-full max-w-[1600px] items-center gap-2 px-3 sm:gap-4 sm:px-6">
        <span
          className="inline-flex shrink-0 items-center gap-1.5 rounded-sm border border-gold/40 bg-gold/10 px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-gold sm:text-[11px]"
          title={`${CHAIN_NAME} · chain ${elysium.id}${CONTRACT_LIVE ? "" : " · contract not deployed yet"}`}
        >
          <span className="relative flex h-1.5 w-1.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-gold opacity-60" />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-gold" />
          </span>
          {elysium.testnet ? "Testnet" : "Elysium"}
        </span>
        <BuiltOnElysium size="sm" className="hidden shrink-0 lg:inline-flex" />

        <div className="min-w-0 flex-1 font-mono text-[11px] text-bone-dim sm:text-xs">
          {wrongNet ? (
            <span className="truncate uppercase tracking-[0.14em] text-blood-hot">Wrong network · switch to {CHAIN_NAME}</span>
          ) : isOn ? (
            <span className="flex min-w-0 items-baseline gap-1.5">
              <span className="hidden uppercase tracking-[0.14em] sm:inline">Balance</span>
              <span className="truncate text-sm font-semibold text-bone sm:text-base" aria-live="polite">
                {balance == null ? (loading ? "…" : "—") : fmtHype(balance, 4)}
              </span>
              <span className="text-gold">{NATIVE_SYMBOL}</span>
            </span>
          ) : (
            <span className="hidden truncate uppercase tracking-[0.14em] sm:inline">
              Wallet not connected · <span className="font-serif text-sm normal-case italic tracking-normal text-bone">bets stay sealed</span>
            </span>
          )}
        </div>

        {isOn ? (
          <div className="flex shrink-0 items-center gap-1.5">
            {wrongNet && (
              <button
                type="button"
                onClick={() => switchChain({ chainId: elysium.id })}
                disabled={switching}
                className="inline-flex h-10 items-center gap-2 rounded-sm bg-blood px-3 font-display text-xs font-bold text-bone transition hover:bg-blood-hot focus-visible:outline-2 focus-visible:outline-gold disabled:opacity-60 sm:px-4 sm:text-sm"
              >
                <Repeat className="h-4 w-4" aria-hidden /> {switching ? "Switching…" : "Switch network"}
              </button>
            )}
            <button
              type="button"
              onClick={copy}
              className="group inline-flex h-10 items-center gap-2 rounded-sm border border-line bg-ink-2 px-3 font-mono text-xs text-bone transition hover:border-gold/60 focus-visible:outline-2 focus-visible:outline-gold"
              aria-label={`Copy address ${addr}`}
            >
              {connector?.icon ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={connector.icon} alt="" className="h-4 w-4" />
              ) : (
                <Wallet className="h-4 w-4 text-gold" aria-hidden />
              )}
              <span className="hidden sm:inline">{shortAddr(addr, 6, 4)}</span>
              <span className="sm:hidden">{shortAddr(addr, 4, 3)}</span>
              {copied ? <Check className="h-3.5 w-3.5 text-gold" aria-hidden /> : <Copy className="h-3.5 w-3.5 text-bone-dim group-hover:text-gold" aria-hidden />}
            </button>
            <button
              type="button"
              onClick={() => disconnect()}
              className="inline-flex h-10 w-10 items-center justify-center rounded-sm border border-line bg-ink-2 text-bone-dim transition hover:border-blood-hot hover:text-blood-hot focus-visible:outline-2 focus-visible:outline-gold"
              aria-label="Disconnect wallet"
              title="Disconnect"
            >
              <LogOut className="h-4 w-4" aria-hidden />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={open}
            disabled={mounted && connecting}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-sm bg-gold px-4 font-display text-sm font-bold text-ink transition hover:bg-gold-hot focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold disabled:opacity-70 sm:px-6"
          >
            <Wallet className="h-4 w-4" aria-hidden />
            {mounted && connecting ? "Connecting…" : "Connect wallet"}
          </button>
        )}
      </div>
    </div>
  );
}

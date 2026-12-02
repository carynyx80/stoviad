"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2, Wallet, X } from "lucide-react";
import { useConnect, type Connector } from "wagmi";
import { CHAIN_NAME, elysium } from "@/lib/config";
import { errText } from "@/lib/tx";

type Ctx = { open: () => void; close: () => void };
const ConnectModalCtx = createContext<Ctx>({ open: () => {}, close: () => {} });

export const useConnectModal = () => useContext(ConnectModalCtx);

/** Wallet picker (injected / EIP-6963 wallets, MetaMask, WalletConnect when configured). */
export function ConnectModalProvider({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(false);
  const open = useCallback(() => setVisible(true), []);
  const close = useCallback(() => setVisible(false), []);
  const value = useMemo(() => ({ open, close }), [open, close]);
  return (
    <ConnectModalCtx.Provider value={value}>
      {children}
      <AnimatePresence>{visible && <Modal onClose={close} />}</AnimatePresence>
    </ConnectModalCtx.Provider>
  );
}

function dedupe(list: readonly Connector[]): Connector[] {
  const seen = new Set<string>();
  const out: Connector[] = [];
  const hasNamedInjected = list.some((c) => c.type === "injected" && c.id !== "injected");
  for (const c of list) {
    if (c.id === "injected" && hasNamedInjected) continue; // a discovered wallet already covers it
    const k = c.name.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  return out;
}

function Modal({ onClose }: { onClose: () => void }) {
  const { connectors, connectAsync } = useConnect();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = dedupe(connectors);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const pick = async (c: Connector) => {
    setError(null);
    setPending(c.uid);
    try {
      await connectAsync({ connector: c, chainId: elysium.id });
      onClose();
    } catch (e) {
      setError(errText(e));
    } finally {
      setPending(null);
    }
  };

  return (
    <motion.div className="stovia-wallet-overlay fixed inset-0 z-[60] flex items-end justify-center p-4 sm:items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="stovia-wallet-title"
        className="stovia-wallet-modal relative w-full max-w-md overflow-hidden rounded-sm border border-line bg-ink-2 p-6 sm:p-8"
        initial={{ y: 16, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 16, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-full bg-ink-3 text-bone-dim transition hover:text-gold focus-visible:outline-2 focus-visible:outline-gold">
          <X className="h-4 w-4" aria-hidden />
        </button>
        <h2 id="stovia-wallet-title" className="pr-10 font-serif text-3xl italic leading-tight text-bone">Connect a wallet</h2>
        <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.14em] text-bone-dim">{CHAIN_NAME} · chain {elysium.id}</p>
        <ul className="mt-6 divide-y divide-line border-y border-line">
          {list.length === 0 && <li className="py-4 text-sm text-bone-dim">No wallet found. Install MetaMask or another EVM wallet extension.</li>}
          {list.map((c) => (
            <li key={c.uid}>
              <button type="button" onClick={() => pick(c)} disabled={pending !== null} className="flex w-full items-center gap-3 py-4 text-left font-display text-bone transition hover:text-gold-hot focus-visible:outline-2 focus-visible:outline-gold disabled:opacity-60">
                {c.icon ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.icon} alt="" className="h-7 w-7 rounded-sm" />
                ) : (
                  <span className="flex h-7 w-7 items-center justify-center rounded-sm bg-ink-3 text-gold"><Wallet className="h-4 w-4" aria-hidden /></span>
                )}
                <span className="flex-1">{c.name}</span>
                {pending === c.uid && <Loader2 className="h-4 w-4 animate-spin text-gold" aria-hidden />}
              </button>
            </li>
          ))}
        </ul>
        {error && <p role="alert" className="mt-4 break-words border-l-2 border-blood-hot pl-3 text-sm text-bone">{error}</p>}
        <p className="mt-5 text-xs text-bone-dim">Stoxhome never holds your keys or your funds. Stakes and bonds sit in the Stoxhome contract on-chain.</p>
      </motion.div>
    </motion.div>
  );
}

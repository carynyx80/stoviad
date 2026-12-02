"use client";

import { motion } from "framer-motion";
import { EyeOff, Lock, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import Reveal, { Eyebrow } from "./Reveal";
import config from "@/stovia.config.json";

const SYM = config.chain.nativeSymbol;

const GLYPHS = "#%&@$*0123456789ABCDEF";
const ROWS = [
  { amount: "12.50", wallet: "0x7a3F…9c1D" },
  { amount: "3.20", wallet: "0xF02b…44aE" },
  { amount: "48.00", wallet: "0x3bC9…E81f" },
  { amount: "0.75", wallet: "0x9e1A…0d2C" },
  { amount: "7.10", wallet: "0x41dE…b7F3" },
];

// Deterministic pseudo-random scramble, advanced only on the client.
function scramble(seed: number, len: number) {
  let s = "";
  let x = seed;
  for (let i = 0; i < len; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    s += GLYPHS[x % GLYPHS.length];
  }
  return s;
}

function SealedLedger() {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 110);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="relative border border-line bg-ink-2">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5 font-mono text-[10px] tracking-[0.25em] text-bone-dim">
        <span>MARKET $OMEN<span className="hidden sm:inline"> &middot; ORDER FLOW</span></span>
        <span className="flex items-center gap-1.5 text-gold">
          <Lock className="h-3 w-3" /> COMMIT-SEALED
        </span>
      </div>
      <ul className="divide-y divide-line font-mono text-sm">
        {ROWS.map((r, i) => (
          <li key={i} className="grid grid-cols-[auto_1fr_auto] items-center gap-4 px-4 py-3.5">
            <span className="w-12 text-center text-[11px] tracking-[0.2em] py-0.5 border border-line text-bone-dim tabular-nums">
              {scramble(tick * 7 + i * 131, 3)}
            </span>
            <span className="text-bone-dim truncate">{r.wallet}</span>
            <span className="tabular-nums text-bone">
              {r.amount}
              <span className="ml-1.5 text-bone-dim/70">{SYM}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-2 border-t border-line">
        <div className="border-r border-line p-4">
          <div className="font-mono text-[10px] tracking-[0.25em] text-bone-dim">VISIBLE</div>
          <div className="mt-1 text-bone">Wallet, stake, timestamp</div>
        </div>
        <div className="p-4">
          <div className="font-mono text-[10px] tracking-[0.25em] text-bone-dim">HIDDEN</div>
          <div className="mt-1 text-gold">Every side, until the deadline</div>
        </div>
      </div>
    </div>
  );
}

const POINTS = [
  { icon: EyeOff, t: "No whale-watching", d: "A big stake lands and nobody knows which way it points. Nothing to dump ahead of." },
  { icon: ShieldCheck, t: "No dev games", d: "Creators can't count the doubters and rug into the gap. The split stays sealed until it's too late to play it." },
  { icon: Lock, t: "No custodian", d: "Stakes sit in the Stoxhome contract, not with us. Reveal, settle and claim are all on-chain." },
];

export default function WhySealed() {
  return (
    <section id="sealed" className="relative overflow-hidden border-y border-line bg-ink-2/40">
      <div className="st-rings pointer-events-none absolute -right-[25vw] top-1/2 h-[60vw] w-[60vw] -translate-y-1/2 opacity-60" aria-hidden />
      <div className="relative mx-auto grid max-w-[1440px] gap-16 px-5 py-24 sm:px-8 sm:py-32 lg:grid-cols-12 lg:px-12">
        <div className="lg:col-span-7">
          <Eyebrow n="02">WHY SEALED</Eyebrow>
          <Reveal>
            <h2 className="mt-6 font-display font-extrabold uppercase leading-[0.86] tracking-[-0.04em] text-5xl sm:text-7xl lg:text-[96px]">
              Nobody sees
              <br />
              your side.
              <span className="mt-2 block font-serif italic font-normal normal-case text-bone-dim tracking-[-0.02em] text-3xl sm:text-5xl lg:text-6xl">
                not whales. not the dev. <span className="text-gold">not us.</span>
              </span>
            </h2>
          </Reveal>
          <Reveal delay={0.1}>
            <p className="mt-8 max-w-xl text-lg leading-relaxed text-bone-dim">
              Open prediction markets leak. A visible bet is a signal, and a signal is a trade someone else makes first.
              On Stoxhome you bet with a <span className="text-bone">commit-reveal hash</span>: the stake is public,
              the side is sealed until the deadline. Then everyone reveals, and the market settles on-chain.
            </p>
          </Reveal>
          <div className="mt-12 grid gap-px bg-line border border-line sm:grid-cols-3">
            {POINTS.map((p, i) => (
              <Reveal key={p.t} delay={0.1 + i * 0.08} className="bg-ink p-5">
                <p.icon className="h-5 w-5 text-gold" strokeWidth={1.75} />
                <div className="mt-4 font-display text-lg font-bold tracking-tight">{p.t}</div>
                <p className="mt-1.5 text-sm leading-relaxed text-bone-dim">{p.d}</p>
              </Reveal>
            ))}
          </div>
        </div>
        <div className="lg:col-span-5 lg:pt-16">
          <motion.div
            initial={{ opacity: 0, rotate: 3, y: 40 }}
            whileInView={{ opacity: 1, rotate: 1, y: 0 }}
            viewport={{ once: true, margin: "-10% 0px" }}
            transition={{ duration: 1, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <SealedLedger />
          </motion.div>
        </div>
      </div>
    </section>
  );
}

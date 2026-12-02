"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAccount } from "wagmi";
import { Hourglass, Loader2, Wallet } from "lucide-react";
import { Panel, Field, inputCls, TokenAvatar } from "./ui";
import { fmtHype, fmtWei, parseHypeInput, shortAddr, weiToHype } from "@/lib/format";
import { errText, stepLabel, useStoviaTx, type TxStep } from "@/lib/tx";
import { calls, launchedToken } from "@/lib/markets/actions";
import { START_MCAP_WEI } from "@/lib/curve";
import { COMPANY_WALLET, CONTRACT_LIVE, CREATOR_FEE_BPS, NATIVE_SYMBOL, PLATFORM_FEE_BPS } from "@/lib/config";
import { useConnectModal } from "@/components/wallet/ConnectModal";
import { TxLink } from "@/components/wallet/TxButton";
import type { Hex } from "viem";

const DEADLINES = [
  { v: "24", l: "24 hours" },
  { v: "72", l: "3 days" },
  { v: "168", l: "7 days" },
  { v: "336", l: "14 days" },
  { v: "720", l: "30 days" },
];

const MAX_NAME_LEN = 32;
const MAX_SYMBOL_LEN = 10;
const MAX_URI_LEN = 200;
const bytes = (s: string) => new TextEncoder().encode(s).length;
const START_MCAP_HYPE = weiToHype(START_MCAP_WEI) ?? 0;

type Phase = { s: "idle" } | { s: "busy"; step: TxStep; hash?: Hex } | { s: "error"; msg: string } | { s: "soon" };

export function LaunchForm() {
  const router = useRouter();
  const { isConnected } = useAccount();
  const { open } = useConnectModal();
  const send = useStoviaTx();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const connected = mounted && isConnected;

  const [name, setName] = useState("");
  const [ticker, setTicker] = useState("");
  const [image, setImage] = useState("");
  const [target, setTarget] = useState("200");
  const [bond, setBond] = useState("1");
  const [deadline, setDeadline] = useState("168");
  const [phase, setPhase] = useState<Phase>({ s: "idle" });

  const targetN = Number(target);
  const targetWei = parseHypeInput(target);
  const bondWei = parseHypeInput(bond);
  const imageOk = image === "" || /^(https?:\/\/|ipfs:\/\/|ar:\/\/)\S+$/i.test(image);
  const errors = {
    name: name.trim().length === 0 ? "Required" : bytes(name.trim()) > MAX_NAME_LEN ? `Max ${MAX_NAME_LEN} bytes` : null,
    ticker: ticker.length === 0 ? "Required" : !/^[A-Z0-9]{2,10}$/.test(ticker) || ticker.length > MAX_SYMBOL_LEN ? "2–10 letters/numbers" : null,
    image: !imageOk ? "Must be an http(s), ipfs:// or ar:// URL" : bytes(image) > MAX_URI_LEN ? "URL too long (shorten it or host a .json)" : null,
    target: targetWei === null || targetWei <= START_MCAP_WEI ? `Must be above the ${fmtHype(START_MCAP_HYPE, 2)} ${NATIVE_SYMBOL} starting cap` : null,
    bond: bondWei === null || bondWei <= BigInt(0) ? `Enter a bond in ${NATIVE_SYMBOL} (more than 0)` : null,
  };
  const valid = Object.values(errors).every((e) => e === null);
  const deadlineLabel = DEADLINES.find((d) => d.v === deadline)?.l ?? "";
  const busy = phase.s === "busy";
  const bondFee = bondWei != null ? (bondWei * BigInt(PLATFORM_FEE_BPS)) / BigInt(10_000) : null;

  async function launch() {
    if (!connected) return open();
    if (!CONTRACT_LIVE) return setPhase({ s: "soon" });
    if (!valid || targetWei === null || bondWei === null) return;
    try {
      const { hash, receipt } = await send(calls.launchToken(name.trim(), ticker, image, targetWei, Number(deadline) * 3600, bondWei), (step, h) => setPhase({ s: "busy", step, hash: h }));
      const token = launchedToken(receipt);
      if (!token) throw new Error("Launched, but the token address wasn't found in the receipt. Check your portfolio in a moment.");
      router.push(`/app/token/${token}?tx=${hash}`);
    } catch (e) {
      setPhase({ s: "error", msg: errText(e) });
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.4fr_1fr]">
      <Panel kicker="Step 1 of 1" title="Token details">
        <form className="grid grid-cols-1 gap-5 sm:grid-cols-2" onSubmit={(e) => e.preventDefault()} noValidate>
          <Field label="Name" htmlFor="l-name" hint={name && errors.name ? errors.name : "What the degens will call it."}>
            <input id="l-name" className={inputCls} value={name} maxLength={MAX_NAME_LEN} onChange={(e) => setName(e.target.value)} placeholder="Last Dog Standing" autoComplete="off" aria-invalid={!!(name && errors.name)} />
          </Field>
          <Field label="Ticker" htmlFor="l-ticker" hint={ticker && errors.ticker ? errors.ticker : "2–10 characters, A–Z 0–9."}>
            <div className="relative">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 font-mono text-gold">$</span>
              <input id="l-ticker" className={`${inputCls} pl-8 font-mono uppercase`} value={ticker} maxLength={MAX_SYMBOL_LEN} onChange={(e) => setTicker(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="SURVIVE" autoComplete="off" aria-invalid={!!(ticker && errors.ticker)} />
            </div>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Image or metadata URL" htmlFor="l-image" hint={errors.image ?? "Square PNG/JPG/GIF on IPFS, Arweave or https, or a full metadata .json URI. Stored on-chain as the token URI."}>
              <input id="l-image" type="url" inputMode="url" className={inputCls} value={image} onChange={(e) => setImage(e.target.value.trim())} placeholder="https://…" autoComplete="off" aria-invalid={!!errors.image} />
            </Field>
          </div>
          <Field label={`Survival target market cap (${NATIVE_SYMBOL})`} htmlFor="l-target" hint={errors.target ?? `Survives if its TWAP market cap holds this at the deadline. The curve starts at ${fmtHype(START_MCAP_HYPE, 2)} ${NATIVE_SYMBOL}.`}>
            <input id="l-target" type="number" min={Math.ceil(START_MCAP_HYPE)} step={10} inputMode="decimal" className={`${inputCls} font-mono`} value={target} onChange={(e) => setTarget(e.target.value)} aria-invalid={!!errors.target} />
          </Field>
          <Field label={`Creator bond (${NATIVE_SYMBOL})`} htmlFor="l-bond" hint={errors.bond ?? "Locked in the contract. Returned if it survives; goes to the NO side if it dies."}>
            <input id="l-bond" type="number" min={0} step="any" inputMode="decimal" className={`${inputCls} font-mono`} value={bond} onChange={(e) => setBond(e.target.value)} aria-invalid={!!errors.bond} />
          </Field>
          <div className="sm:col-span-2">
            <fieldset>
              <legend className="mb-2 block font-mono text-[11px] uppercase tracking-[0.18em] text-bone-dim">Deadline</legend>
              <div className="flex flex-wrap gap-2">
                {DEADLINES.map((d) => (
                  <label key={d.v} className={`cursor-pointer rounded-full border px-4 py-2 text-sm transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-gold ${deadline === d.v ? "border-gold bg-gold text-ink" : "border-line text-bone-dim hover:border-bone-dim"}`}>
                    <input type="radio" name="deadline" value={d.v} checked={deadline === d.v} onChange={() => setDeadline(d.v)} className="sr-only" />
                    {d.l}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        </form>
      </Panel>

      <div className="flex min-w-0 flex-col gap-6">
        <Panel kicker="Preview">
          <div className="flex items-center gap-4">
            <TokenAvatar src={imageOk ? image : undefined} ticker={ticker || "NEW"} />
            <div className="min-w-0">
              <p className="truncate font-display text-2xl font-extrabold tracking-tight text-bone">{name || "Your token"}</p>
              <p className="font-mono text-sm text-gold">${ticker || "TICKER"}</p>
            </div>
          </div>
          <p className="mt-5 font-serif text-xl italic leading-snug text-bone-dim">
            Survives if it holds <span className="text-bone">{fmtHype(Number.isFinite(targetN) ? targetN : null, 0)} {NATIVE_SYMBOL}</span> market cap after <span className="text-bone">{deadlineLabel}</span>. Otherwise, the NO side eats.
          </p>
          <dl className="mt-6 space-y-2 border-t border-line pt-5 font-mono text-xs">
            <Row k="Curve" v="Stoxhome bonding curve (on-chain)" />
            <Row k="Supply" v="1,000,000,000 · 18 decimals" />
            <Row k="Trade fee" v={`${(PLATFORM_FEE_BPS + CREATOR_FEE_BPS) / 100}% total`} />
            <Row k="Creator (you)" v={`${CREATOR_FEE_BPS / 100}% per trade`} />
            <Row k="Stoxhome" v={`${PLATFORM_FEE_BPS / 100}% per trade`} />
            <Row k="Bond" v={bondWei != null ? `${fmtWei(bondWei)} ${NATIVE_SYMBOL} (incl. ${fmtWei(bondFee, 6)} fee)` : "—"} />
            {COMPANY_WALLET !== "0x0000000000000000000000000000000000000000" && <Row k="Fee wallet" v={shortAddr(COMPANY_WALLET, 6, 4)} />}
            <Row k="You pay" v={`bond + Elysium gas`} />
          </dl>
        </Panel>
        <div>
          {!CONTRACT_LIVE && (
            <p role="status" className="mb-3 flex items-start gap-2 border-l-2 border-gold pl-3 text-sm text-bone-dim">
              <Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden />
              <span><span className="font-semibold text-bone">Contract not deployed yet.</span> Launches open once Stoxhome is live on Elysium.</span>
            </p>
          )}
          <button
            type="button"
            onClick={launch}
            disabled={connected && (!valid || busy)}
            className="inline-flex h-14 w-full items-center justify-center gap-2 rounded-sm bg-gold px-6 font-display text-base font-bold tracking-tight text-ink transition hover:bg-gold-hot focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold disabled:cursor-not-allowed disabled:opacity-40"
          >
            {!connected ? (
              <>
                <Wallet className="h-4 w-4" aria-hidden /> Connect wallet to continue
              </>
            ) : busy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {stepLabel(phase.step)}
              </>
            ) : (
              <>Launch ${ticker || "token"} on Elysium</>
            )}
          </button>
          {phase.s === "busy" && phase.hash && <p className="mt-3"><TxLink hash={phase.hash} label="Pending · view transaction" /></p>}
          {phase.s === "soon" && (
            <p role="status" className="mt-3 border-l-2 border-gold pl-3 text-sm text-bone-dim">
              <span className="font-semibold text-bone">Contract launching soon on Elysium.</span> Nothing was signed or sent.
            </p>
          )}
          {phase.s === "error" && (
            <p role="alert" className="mt-3 break-words border-l-2 border-blood-hot pl-3 text-sm text-bone">
              {phase.msg}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="uppercase tracking-[0.14em] text-bone-dim">{k}</dt>
      <dd className="truncate text-bone">{v}</dd>
    </div>
  );
}

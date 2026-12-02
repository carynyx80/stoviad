"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { getAddress, isAddress, type Address, type Hex } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Download, Eye, FileUp, Gavel, KeyRound, LineChart, Loader2, Lock, ShieldCheck, TriangleAlert, Trophy, Unlock, Wallet } from "lucide-react";
import { stoviaAbi } from "@/lib/abi";
import { getMarket, getMarkets, marketPhase, sameAddr, type StoviaMarket } from "@/lib/markets/data";
import { betCommitment, normalizeSalt, randomSalt, SIDE_LABEL, type Side } from "@/lib/markets/crypto";
import { atLeast, downloadReceipt, loadReceipt, readReceiptFile, saveReceipt, updateReceipt, type BetReceipt, type Stage } from "@/lib/markets/receipts";
import { fmtCountdown, useLoader } from "@/lib/markets/hooks";
import { calls } from "@/lib/markets/actions";
import { errText, stepLabel, txHashOf, useStoviaTx, type StoviaCall } from "@/lib/tx";
import { useNow } from "@/lib/useApi";
import { fmtWei, parseHypeInput, shortAddr } from "@/lib/format";
import { CHAIN_ID, CONTRACT_LIVE, elysium, NATIVE_SYMBOL, STOVIA_ADDRESS } from "@/lib/config";
import { useConnectModal } from "@/components/wallet/ConnectModal";
import { TxLink } from "@/components/wallet/TxButton";
import { Field, Panel, inputCls } from "./ui";
import { McapBar, PhaseChip, phaseClock } from "./MarketsList";

const QUICK = ["0.1", "0.5", "1", "5"];
const ZERO_HASH = `0x${"0".repeat(64)}` as Hex;

type Run = { busy: boolean; label?: string; error?: string; info?: string; hash?: Hex };

export function BetForm() {
  const { address: addr } = useAccount();
  const { open } = useConnectModal();
  const send = useStoviaTx();
  const now = useNow(1000);

  const markets = useLoader<StoviaMarket[]>(getMarkets, [], 60_000);
  const [marketId, setMarketId] = useState("");
  const token: Address | null = isAddress(marketId, { strict: false }) ? getAddress(marketId) : null;
  const detail = useLoader<StoviaMarket>(token ? () => getMarket(token) : null, [token], 20_000);

  const chainBet = useReadContract({
    address: STOVIA_ADDRESS,
    abi: stoviaAbi,
    functionName: "getBet",
    args: token && addr ? [token, addr] : undefined,
    chainId: elysium.id,
    query: { enabled: CONTRACT_LIVE && !!token && !!addr, refetchInterval: 20_000 },
  });
  const payout = useReadContract({
    address: STOVIA_ADDRESS,
    abi: stoviaAbi,
    functionName: "payoutOf",
    args: token && addr ? [token, addr] : undefined,
    chainId: elysium.id,
    query: { enabled: CONTRACT_LIVE && !!token && !!addr, refetchInterval: 20_000 },
  });

  const [side, setSide] = useState<Side | null>(null);
  const [amount, setAmount] = useState("");
  const [receipt, setReceipt] = useState<BetReceipt | null>(null);
  const [run, setRun] = useState<Run>({ busy: false });
  const [manualSide, setManualSide] = useState<Side | null>(null);
  const [manualSalt, setManualSalt] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const imported = useRef<BetReceipt | null>(null);

  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search).get("market");
      if (q && isAddress(q, { strict: false })) setMarketId(getAddress(q));
    } catch {
      /* ignore */
    }
  }, []);

  // Load the local receipt for wallet+market.
  useEffect(() => {
    const mem = imported.current && token && sameAddr(imported.current.wallet, addr) && sameAddr(imported.current.token, token) ? imported.current : null;
    setReceipt(addr && token ? loadReceipt(addr, token) ?? mem : null);
    setRun({ busy: false });
    setManualSalt("");
    setManualSide(null);
  }, [addr, token]);

  const selectMarket = (id: string) => {
    setMarketId(id);
    try {
      const url = new URL(window.location.href);
      if (id) url.searchParams.set("market", id);
      else url.searchParams.delete("market");
      window.history.replaceState(null, "", url.toString());
    } catch {
      /* ignore */
    }
  };

  const m = detail.status === "ready" && token && sameAddr(detail.data.token, token) ? detail.data : null;
  const phase = m ? marketPhase(m, now) : null;
  const list = markets.status === "ready" ? markets.data : [];
  const openList = list.filter((x) => marketPhase(x, now) === "open");
  const bet = chainBet.data;
  const hasChainBet = !!bet && bet.commitment !== ZERO_HASH;

  // Reconcile the local receipt with the chain (chain is authoritative).
  useEffect(() => {
    if (!receipt || !bet || !hasChainBet) return;
    let next: Stage = receipt.stage;
    if (receipt.stage === "draft" && bet.commitment.toLowerCase() === receipt.commitment.toLowerCase()) next = "committed";
    if (bet.revealed && !atLeast(next, "revealed")) next = "revealed";
    if (bet.claimed) next = "paid";
    if (next !== receipt.stage) setReceipt(updateReceipt(receipt, { stage: next }));
  }, [receipt, bet, hasChainBet]);

  const refresh = () => {
    void chainBet.refetch();
    void payout.refetch();
    detail.reload();
  };

  async function exec(call: StoviaCall, label: string): Promise<Hex | null> {
    try {
      const { hash } = await send(call, (step, h) => setRun({ busy: true, label: `${label} · ${stepLabel(step)}`, hash: h }));
      return hash;
    } catch (e) {
      setRun({ busy: false, error: errText(e), hash: txHashOf(e) });
      return null;
    }
  }

  /* ---------------- flow steps ---------------- */

  const onSeal = async () => {
    if (!addr) return open();
    if (!CONTRACT_LIVE) return setRun({ busy: false, info: "The Stoxhome contract isn't deployed on Elysium yet. Nothing was signed or sent." });
    if (!m || !token || phase !== "open" || !side) return;
    const wei = parseHypeInput(amount);
    if (wei === null || wei <= BigInt(0)) return setRun({ busy: false, error: `Enter an amount in ${NATIVE_SYMBOL} (up to 18 decimals).` });
    const salt = randomSalt();
    const commitment = betCommitment(token, addr, side, salt);
    const ts = new Date().toISOString();
    let r: BetReceipt = { v: 2, kind: "stovia-bet-receipt", chainId: CHAIN_ID, contract: STOVIA_ADDRESS, wallet: addr, token, symbol: m.symbol, side, salt, amount: wei.toString(), commitment, stage: "draft", createdAt: ts, updatedAt: ts };
    // Secrets are persisted BEFORE anything is signed. No storage -> force a file backup.
    if (!saveReceipt(r)) downloadReceipt(r);
    setReceipt(r);
    const hash = await exec(calls.commitBet(token, commitment, wei), "Sealing your bet");
    if (!hash) return;
    r = updateReceipt(r, { stage: "committed", commitTx: hash });
    setReceipt(r);
    setRun({ busy: false, info: "Your bet is sealed on-chain. Come back after the deadline to reveal it.", hash });
    refresh();
  };

  /** Retry a draft whose commit never landed (same secrets, same amount). */
  const onRetryCommit = async () => {
    if (!receipt || !token) return;
    const hash = await exec(calls.commitBet(token, receipt.commitment, BigInt(receipt.amount)), "Sealing your bet");
    if (!hash) return;
    setReceipt(updateReceipt(receipt, { stage: "committed", commitTx: hash }));
    setRun({ busy: false, info: "Your bet is sealed on-chain.", hash });
    refresh();
  };

  const onReveal = async (s: Side, salt: Hex) => {
    if (!token || !addr) return;
    if (bet && hasChainBet && betCommitment(token, addr, s, salt).toLowerCase() !== bet.commitment.toLowerCase()) {
      return setRun({ busy: false, error: "That side + salt doesn't match your sealed commitment on-chain. Check the receipt or salt." });
    }
    const hash = await exec(calls.revealBet(token, s, salt), "Revealing");
    if (!hash) return;
    if (receipt) setReceipt(updateReceipt(receipt, { stage: "revealed", revealTx: hash }));
    setRun({ busy: false, info: "Revealed. Payouts open once the market settles.", hash });
    refresh();
  };

  const onManualReveal = () => {
    const salt = normalizeSalt(manualSalt);
    if (!manualSide) return setRun({ busy: false, error: "Pick the side you sealed." });
    if (!salt) return setRun({ busy: false, error: "The salt is 32 bytes of hex (0x + 64 characters)." });
    void onReveal(manualSide, salt);
  };

  const onSettle = async () => {
    if (!token) return;
    const hash = await exec(calls.settle(token), "Settling");
    if (!hash) return;
    setRun({ busy: false, info: "Market settled.", hash });
    refresh();
  };

  const onClaimPayout = async () => {
    if (!token) return;
    const hash = await exec(calls.claimWinnings(token), "Claiming");
    if (!hash) return;
    if (receipt) setReceipt(updateReceipt(receipt, { stage: "paid", claimTx: hash }));
    setRun({ busy: false, info: "Payout claimed.", hash });
    refresh();
  };

  const onImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const r = await readReceiptFile(file);
      if (addr && !sameAddr(r.wallet, addr)) throw new Error(`This receipt belongs to wallet ${shortAddr(r.wallet, 6, 4)}. Connect that wallet to use it.`);
      if (r.chainId !== CHAIN_ID) throw new Error(`This receipt is for chain ${r.chainId}; Stoxhome is on chain ${CHAIN_ID}.`);
      const existing = loadReceipt(r.wallet, r.token);
      const merged = existing && atLeast(existing.stage, r.stage) && existing.salt === r.salt ? existing : r;
      imported.current = merged;
      const stored = saveReceipt(merged);
      if (token && sameAddr(r.token, token)) setReceipt(addr ? merged : null);
      else selectMarket(r.token);
      if (!stored) setRun({ busy: false, info: "Receipt loaded for this session only (browser storage is unavailable)." });
      else if (!addr) setRun({ busy: false, info: `Receipt imported. Connect wallet ${shortAddr(r.wallet, 6, 4)} to use it.` });
    } catch (err) {
      setRun({ busy: false, error: (err as Error).message });
    }
  };

  /* ---------------- render ---------------- */

  const settled = phase === "survived" || phase === "died";
  const wei = parseHypeInput(amount);
  const canSeal = !!m && phase === "open" && side !== null && wei !== null && wei > BigInt(0) && !run.busy && !hasChainBet;
  const payoutWei = payout.data ?? BigInt(0);
  const revealedOnChain = !!bet?.revealed;
  const claimedOnChain = !!bet?.claimed;
  const stage: Stage | null = receipt ? receipt.stage : hasChainBet ? (claimedOnChain ? "paid" : revealedOnChain ? "revealed" : "committed") : null;
  const won = settled && payoutWei > BigInt(0);
  const stakeWei = hasChainBet ? bet!.amount : receipt ? BigInt(receipt.amount) : null;
  const shownSide = receipt?.side ?? (bet && bet.side ? (bet.side as Side) : null);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.25fr_1fr]">
      <div className="min-w-0 space-y-6">
        <Panel kicker="Market" title="Will it survive?">
          <Field label="Market" htmlFor="b-market" hint={markets.status === "error" ? "Couldn't load the market list. Paste a token address instead." : undefined}>
            {list.length > 0 ? (
              <select id="b-market" className={`${inputCls} appearance-none`} value={token ?? ""} onChange={(e) => selectMarket(e.target.value)}>
                <option value="">{openList.length ? "Choose an open market…" : "No open markets — pick any to view"}</option>
                {(openList.length ? openList : list).map((x) => (
                  <option key={x.token} value={x.token}>${x.symbol} — {x.name}</option>
                ))}
                {token && !list.some((x) => sameAddr(x.token, token)) && <option value={token}>{shortAddr(token, 6, 6)}</option>}
                {token && openList.length > 0 && !openList.some((x) => sameAddr(x.token, token)) && list.some((x) => sameAddr(x.token, token)) && (
                  <option value={token}>${list.find((x) => sameAddr(x.token, token))?.symbol} (closed)</option>
                )}
              </select>
            ) : (
              <input id="b-market" className={`${inputCls} font-mono text-sm`} value={marketId} onChange={(e) => selectMarket(e.target.value.trim())} placeholder={markets.status === "loading" ? "Loading markets…" : "Token address (0x…)"} autoComplete="off" spellCheck={false} />
            )}
          </Field>

          {token && detail.status === "loading" && <div className="mt-5 h-20 animate-pulse rounded-sm bg-ink-3/70" />}
          {token && detail.status === "error" && !m && <p role="alert" className="mt-5 border-l-2 border-blood-hot pl-3 text-sm text-bone">Couldn&apos;t load this market. {detail.message}</p>}
          {m && phase && (
            <div className="mt-5 space-y-4 rounded-sm border border-line bg-ink/60 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-display text-lg font-bold text-bone">{m.name} <span className="font-mono text-sm text-gold">${m.symbol}</span></p>
                  <p className="font-mono text-xs text-bone-dim" suppressHydrationWarning>{phaseClock(m, phase, now)} · {m.commitments ?? 0} sealed · {fmtWei(m.poolWei, 2)} {NATIVE_SYMBOL} staked</p>
                </div>
                <div className="flex items-center gap-2">
                  <PhaseChip phase={phase} />
                  <Link href={`/app/token/${m.token}`} className="inline-flex h-8 items-center gap-1 rounded-full border border-line px-3 font-mono text-[11px] uppercase tracking-[0.14em] text-bone-dim transition hover:border-gold hover:text-gold">
                    <LineChart className="h-3.5 w-3.5" aria-hidden /> Token
                  </Link>
                </div>
              </div>
              <McapBar m={m} />
              <p className="text-xs text-bone-dim">Survives if the TWAP market cap is at or above target at the deadline. Reveal window closes {fmtCountdown(m.revealEnds, now) === "now" ? "now" : `in ${fmtCountdown(m.revealEnds, now)}`}.</p>
              {phase === "settling" && (
                <ActionButton onClick={onSettle} busy={run.busy} icon={<Gavel className="h-4 w-4" aria-hidden />}>Settle market (anyone can)</ActionButton>
              )}
            </div>
          )}
        </Panel>

        {!addr ? (
          <Panel kicker="Your sealed bet" title="Connect to bet">
            <p className="text-bone-dim">Your wallet seals the commitment and sends the stake straight to the Stoxhome contract. Nobody else ever holds your funds.</p>
            <button type="button" onClick={open} className="mt-5 inline-flex h-12 items-center gap-2 rounded-sm bg-gold px-6 font-display font-bold text-ink transition hover:bg-gold-hot focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold">
              <Wallet className="h-4 w-4" aria-hidden /> Connect wallet
            </button>
          </Panel>
        ) : stage ? (
          <Panel
            kicker="Your sealed bet"
            title={
              <>
                {shownSide ? (
                  <>You bet <span className={shownSide === 1 ? "text-gold" : "text-blood-hot"}>{SIDE_LABEL[shownSide]}</span></>
                ) : (
                  <>Sealed bet</>
                )}{" "}
                · {fmtWei(stakeWei)} {NATIVE_SYMBOL}
              </>
            }
          >
            <Stepper stage={stage} settled={settled} won={won} />
            <div className="mt-6 space-y-3">
              {stage === "draft" && !hasChainBet && (
                phase === "open" ? (
                  <ActionButton onClick={onRetryCommit} busy={run.busy} icon={<KeyRound className="h-4 w-4" aria-hidden />}>Seal on-chain · {fmtWei(stakeWei)} {NATIVE_SYMBOL}</ActionButton>
                ) : (
                  <p className="text-sm text-bone-dim">This market closed before your commitment landed on-chain. Nothing was staked.</p>
                )
              )}
              {stage === "committed" && phase === "open" && <p className="text-sm text-bone-dim">Sealed and staked. Reveal opens when the market closes {now != null && m?.deadline ? `in ${fmtCountdown(m.deadline, now)}` : "at the deadline"}.</p>}
              {stage === "committed" && phase === "revealing" && receipt && (
                <ActionButton onClick={() => onReveal(receipt.side, receipt.salt)} busy={run.busy} icon={<Unlock className="h-4 w-4" aria-hidden />} tone={receipt.side === 2 ? "blood" : "gold"}>Reveal my bet</ActionButton>
              )}
              {stage === "committed" && phase === "revealing" && !receipt && (
                <ManualReveal side={manualSide} setSide={setManualSide} salt={manualSalt} setSalt={setManualSalt} onReveal={onManualReveal} busy={run.busy} />
              )}
              {stage === "committed" && (phase === "settling" || settled) && <p className="text-sm text-bone-dim">The reveal window closed before this bet was revealed. Unrevealed stakes are swept to the treasury.</p>}
              {stage === "revealed" && !settled && <p className="text-sm text-bone-dim">Revealed. Waiting for the market to settle.</p>}
              {stage === "revealed" && settled && won && (
                <ActionButton onClick={onClaimPayout} busy={run.busy} icon={<Trophy className="h-4 w-4" aria-hidden />}>Claim {fmtWei(payoutWei)} {NATIVE_SYMBOL}</ActionButton>
              )}
              {stage === "revealed" && settled && !won && <p className="text-sm text-bone-dim">The token {m?.status}. This bet didn&apos;t win.</p>}
              {stage === "paid" && (
                <p className="flex flex-wrap items-center gap-2 text-sm text-gold">
                  Payout claimed. {receipt?.claimTx && <TxLink hash={receipt.claimTx} />}
                </p>
              )}
            </div>
            <RunStatus run={run} />
            {receipt && !atLeast(receipt.stage, "revealed") && (
              <div className="mt-6 flex items-start gap-3 border-t border-line pt-5">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-blood-hot" aria-hidden />
                <div className="text-sm text-bone-dim">
                  <p><span className="font-semibold text-bone">Back up this receipt.</span> It holds the secret salt needed to reveal. It lives only in this browser; if you lose it, the bet can&apos;t be revealed and the stake goes to the treasury.</p>
                  <button type="button" onClick={() => downloadReceipt(receipt)} className="mt-3 inline-flex h-10 items-center gap-2 rounded-sm border border-gold/60 px-4 font-mono text-xs uppercase tracking-[0.14em] text-gold transition hover:bg-gold/10 focus-visible:outline-2 focus-visible:outline-gold">
                    <Download className="h-4 w-4" aria-hidden /> Download bet receipt
                  </button>
                </div>
              </div>
            )}
          </Panel>
        ) : (
          <Panel kicker="Your sealed bet" title="Pick a side">
            <div className="space-y-6">
              <fieldset disabled={!m || phase !== "open"} className="disabled:opacity-50">
                <legend className="mb-2 block font-mono text-[11px] uppercase tracking-[0.18em] text-bone-dim">Your side</legend>
                <div className="grid grid-cols-2 gap-3">
                  {([1, 2] as const).map((v) => {
                    const on = side === v;
                    const yes = v === 1;
                    return (
                      <label key={v} className={`relative flex cursor-pointer flex-col items-start overflow-hidden rounded-sm border p-4 transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-gold sm:p-5 ${on ? (yes ? "border-gold bg-gold/10" : "border-blood-hot bg-blood/20") : "border-line hover:border-bone-dim"}`}>
                        <input type="radio" name="side" value={v} checked={on} onChange={() => setSide(v)} className="sr-only" />
                        <span className={`font-display text-4xl font-extrabold tracking-tight sm:text-5xl ${yes ? "text-gold" : "text-blood-hot"}`}>{yes ? "YES" : "NO"}</span>
                        <span className="mt-1 font-serif text-lg italic text-bone-dim">{yes ? "it survives" : "it dies"}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <Field label={`Amount (${NATIVE_SYMBOL})`} htmlFor="b-amount" hint="Sent to the Stoxhome contract with your commitment. The amount is public; your side is not.">
                <input id="b-amount" inputMode="decimal" autoComplete="off" className={`${inputCls} font-mono text-lg`} value={amount} onChange={(e) => setAmount(e.target.value.replace(",", "."))} placeholder="0.00" disabled={!m || phase !== "open"} />
                <div className="mt-2 flex flex-wrap gap-2">
                  {QUICK.map((q) => (
                    <button key={q} type="button" onClick={() => setAmount(q)} className="rounded-full border border-line px-3 py-1 font-mono text-xs text-bone-dim transition hover:border-gold hover:text-gold focus-visible:outline-2 focus-visible:outline-gold">{q} {NATIVE_SYMBOL}</button>
                  ))}
                </div>
              </Field>

              <ActionButton onClick={onSeal} busy={run.busy} disabled={!canSeal} tone={side === 2 ? "blood" : "gold"} icon={<KeyRound className="h-4 w-4" aria-hidden />}>
                {!token ? "Choose a market" : m && phase !== "open" ? "Betting closed" : `Seal ${side === 1 ? "YES" : side === 2 ? "NO" : "bet"}${wei && wei > BigInt(0) ? ` · ${fmtWei(wei)} ${NATIVE_SYMBOL}` : ""}`}
              </ActionButton>
              <p className="text-xs text-bone-dim">One transaction: your sealed commitment plus the stake. A receipt with your secret salt is saved in this browser first — download a backup.</p>
              <RunStatus run={run} />
            </div>
          </Panel>
        )}
      </div>

      <div className="min-w-0 space-y-6">
        <Panel kicker="How sealing works" title={<>Nobody sees your <span className="font-serif font-normal italic text-gold">hand</span>.</>}>
          <ol className="space-y-6">
            <Step icon={<KeyRound className="h-5 w-5" />} n="01" title="Commit your side">
              Your browser hashes <span className="font-mono text-bone">token + wallet + side + secret salt</span>. YES and NO look identical on-chain until you reveal.
            </Step>
            <Step icon={<Lock className="h-5 w-5" />} n="02" title="Stake on-chain">
              The {NATIVE_SYMBOL} goes straight into the Stoxhome contract with your commitment. Amounts are public; sides stay sealed. No operator ever holds the funds.
            </Step>
            <Step icon={<Eye className="h-5 w-5" />} n="03" title="Reveal, then claim">
              After the deadline you reveal with your receipt. Winners split the losing side plus a dead token&apos;s bond; unrevealed stakes go to the treasury.
            </Step>
          </ol>
          <div className="mt-7 flex items-start gap-2 border-t border-line pt-5 font-mono text-[11px] leading-relaxed text-bone-dim">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-gold" aria-hidden />
            <span>Stoxhome contract {CONTRACT_LIVE ? shortAddr(STOVIA_ADDRESS, 6, 4) : "not deployed yet"} · Elysium chain {CHAIN_ID}</span>
          </div>
        </Panel>

        <Panel kicker="Another device?" title="Import a receipt">
          <p className="text-sm text-bone-dim">Placed a bet elsewhere? Import its receipt file to reveal or claim from here. Receipts never leave your browser. No file? You can also reveal by pasting the salt once the reveal window opens.</p>
          <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" onChange={onImport} aria-label="Import bet receipt file" />
          <button type="button" onClick={() => fileRef.current?.click()} className="mt-4 inline-flex h-11 items-center gap-2 rounded-sm border border-line px-4 font-mono text-xs uppercase tracking-[0.14em] text-bone-dim transition hover:border-gold hover:text-gold focus-visible:outline-2 focus-visible:outline-gold">
            <FileUp className="h-4 w-4" aria-hidden /> Import receipt
          </button>
        </Panel>
      </div>
    </div>
  );
}

function ManualReveal({ side, setSide, salt, setSalt, onReveal, busy }: { side: Side | null; setSide: (s: Side) => void; salt: string; setSalt: (s: string) => void; onReveal: () => void; busy: boolean }) {
  return (
    <div className="space-y-4 rounded-sm border border-gold/40 bg-gold/5 p-4">
      <p className="text-sm text-bone">No receipt in this browser. Import the file, or enter the side and salt you sealed.</p>
      <div className="flex gap-2">
        {([1, 2] as const).map((v) => (
          <button key={v} type="button" onClick={() => setSide(v)} aria-pressed={side === v} className={`rounded-full border px-4 py-1.5 font-mono text-xs transition ${side === v ? (v === 1 ? "border-gold bg-gold text-ink" : "border-blood-hot bg-blood text-bone") : "border-line text-bone-dim hover:border-bone-dim"}`}>
            {SIDE_LABEL[v]}
          </button>
        ))}
      </div>
      <Field label="Salt (bytes32)" htmlFor="b-salt">
        <input id="b-salt" className={`${inputCls} font-mono text-xs`} value={salt} onChange={(e) => setSalt(e.target.value.trim())} placeholder="0x…" autoComplete="off" spellCheck={false} />
      </Field>
      <ActionButton onClick={onReveal} busy={busy} icon={<Unlock className="h-4 w-4" aria-hidden />}>Reveal with this salt</ActionButton>
    </div>
  );
}

const STEPS: { stage: Stage; label: string }[] = [
  { stage: "committed", label: "Sealed on-chain" },
  { stage: "revealed", label: "Revealed" },
  { stage: "paid", label: "Payout claimed" },
];

function Stepper({ stage, settled, won }: { stage: Stage; settled: boolean; won: boolean }) {
  const steps = settled && !won && atLeast(stage, "revealed") ? STEPS.slice(0, 2) : STEPS;
  const activeIdx = steps.findIndex((s) => !atLeast(stage, s.stage));
  return (
    <ol className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {steps.map((s, i) => {
        const done = atLeast(stage, s.stage);
        const active = i === activeIdx;
        return (
          <li key={s.stage} className={`flex items-center gap-2 rounded-sm border px-3 py-2 text-xs sm:flex-col sm:items-start ${done ? "border-gold/50 text-bone" : active ? "border-bone-dim/60 text-bone" : "border-line text-bone-dim/60"}`}>
            <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border font-mono text-[10px] ${done ? "border-gold bg-gold text-ink" : "border-current"}`}>{done ? <Check className="h-3 w-3" aria-hidden /> : i + 1}</span>
            <span>{s.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function ActionButton({ children, onClick, busy, disabled, icon, tone = "gold" }: { children: ReactNode; onClick: () => void; busy: boolean; disabled?: boolean; icon?: ReactNode; tone?: "gold" | "blood" }) {
  const cls = tone === "blood" ? "bg-blood text-bone hover:bg-blood-hot" : "bg-gold text-ink hover:bg-gold-hot";
  return (
    <button type="button" onClick={onClick} disabled={busy || disabled} className={`inline-flex h-12 w-full items-center justify-center gap-2 rounded-sm px-6 font-display font-bold transition disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold sm:w-auto ${cls}`}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icon}
      {busy ? "Working…" : children}
    </button>
  );
}

function RunStatus({ run }: { run: Run }) {
  const text = run.error ?? run.label ?? run.info;
  return (
    <AnimatePresence>
      {text && (
        <motion.div role={run.error ? "alert" : "status"} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className={`mt-4 border-l-2 pl-3 text-sm ${run.error ? "border-blood-hot text-bone" : run.busy ? "border-bone-dim/50 text-bone-dim" : "border-gold text-bone"}`}>
          <p>{text}</p>
          {run.hash && <p className="mt-1"><TxLink hash={run.hash} /></p>}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Step({ icon, n, title, children }: { icon: ReactNode; n: string; title: string; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[auto_1fr] gap-4">
      <span className="flex h-10 w-10 items-center justify-center rounded-full border border-gold/40 text-gold" aria-hidden>{icon}</span>
      <div>
        <p className="font-display font-bold text-bone"><span className="mr-2 font-mono text-xs text-gold">{n}</span>{title}</p>
        <p className="mt-1 text-sm leading-relaxed text-bone-dim">{children}</p>
      </div>
    </li>
  );
}

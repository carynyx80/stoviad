"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { Address } from "viem";
import { ArrowUpRight, Download, Lock, RefreshCw } from "lucide-react";
import { stoviaAbi } from "@/lib/abi";
import { getPortfolio, type Portfolio, type PortfolioBet } from "@/lib/api";
import { publicClient } from "@/lib/chain";
import { CONTRACT_LIVE, NATIVE_SYMBOL, STOVIA_ADDRESS } from "@/lib/config";
import { getMarkets, marketPhase, sameAddr, type StoviaMarket } from "@/lib/markets/data";
import { atLeast, downloadReceipt, listReceipts, type BetReceipt } from "@/lib/markets/receipts";
import { fmtCountdown, useLoader } from "@/lib/markets/hooks";
import { useNow } from "@/lib/useApi";
import { fmtHype, fmtWei, shortAddr } from "@/lib/format";
import { useNativeBalance } from "@/components/wallet/useNativeBalance";
import { ConnectGate } from "./ConnectGate";
import { EmptyState, Panel, Skeleton, Stat, TokenAvatar } from "./ui";
import { McapBar, PhaseChip } from "./MarketsList";

export function PortfolioView() {
  return (
    <ConnectGate title="Your hand is empty." body="Connect an Elysium wallet to see your sealed positions and launches. Bet secrets stay in this browser — never on our servers.">
      {(addr) => <Inner addr={addr} />}
    </ConnectGate>
  );
}

/** On-chain view of one bet (authoritative when the contract is live). */
type ChainBet = { amount: bigint; revealed: boolean; claimed: boolean; side: number; payout: bigint };

async function loadChainBets(addr: Address, tokens: Address[]): Promise<Map<string, ChainBet>> {
  const out = new Map<string, ChainBet>();
  if (!CONTRACT_LIVE || tokens.length === 0) return out;
  const c = publicClient();
  await Promise.all(
    tokens.map(async (t) => {
      try {
        const [bet, payout] = await Promise.all([
          c.readContract({ address: STOVIA_ADDRESS, abi: stoviaAbi, functionName: "getBet", args: [t, addr] }),
          c.readContract({ address: STOVIA_ADDRESS, abi: stoviaAbi, functionName: "payoutOf", args: [t, addr] }),
        ]);
        if (bet.amount > BigInt(0)) out.set(t.toLowerCase(), { amount: bet.amount, revealed: bet.revealed, claimed: bet.claimed, side: Number(bet.side), payout });
      } catch {
        /* skip */
      }
    }),
  );
  return out;
}

async function loadPortfolio(addr: string): Promise<Portfolio> {
  const r = await getPortfolio(addr);
  if (r.ok) return r.data;
  if (r.reason === "unset") return { bets: [], launches: [] };
  throw new Error("The Stoxhome indexer isn't answering right now.");
}

type Action = { kind: "reveal" | "claim" | "missing" | "finish" | "none"; text: string };
type Row = { token: Address; m?: StoviaMarket; receipt?: BetReceipt; server?: PortfolioBet; chain?: ChainBet; action: Action };

function actionFor(m: StoviaMarket | undefined, r: BetReceipt | undefined, s: PortfolioBet | undefined, c: ChainBet | undefined, now: number | null): Action {
  if (!m) return { kind: "none", text: "Market data unavailable" };
  const phase = marketPhase(m, now);
  const settled = phase === "survived" || phase === "died";
  const revealed = c?.revealed ?? ((r && atLeast(r.stage, "revealed")) || s?.revealed);
  const paid = c?.claimed ?? (r?.stage === "paid" || s?.claimed);
  const placed = !!c || (r && atLeast(r.stage, "committed")) || !!s;
  if (paid) return { kind: "none", text: "Payout claimed" };
  const payout = c?.payout ?? s?.payoutWei ?? null;
  if (settled && revealed && payout != null && payout > BigInt(0)) return { kind: "claim", text: `Claim ${fmtWei(payout)} ${NATIVE_SYMBOL}` };
  if (settled) return { kind: "none", text: revealed ? "Didn't win" : "Not revealed · forfeited" };
  if (phase === "revealing" && placed && !revealed) {
    if (!r) return { kind: "missing", text: "Reveal due · import receipt or paste salt" };
    return { kind: "reveal", text: `Reveal due · ${fmtCountdown(m.revealEnds, now)} left` };
  }
  if (!placed) return phase === "open" ? { kind: "finish", text: "Finish sealing this bet" } : { kind: "none", text: "Not sealed before close" };
  if (phase === "open") return { kind: "none", text: `Sealed · reveal in ${fmtCountdown(m.deadline, now)}` };
  return { kind: "none", text: revealed ? "Revealed · awaiting settlement" : "Settling" };
}

const ACTION_CLS: Record<Action["kind"], string> = {
  claim: "bg-gold text-ink",
  reveal: "bg-gold/15 text-gold border border-gold/50",
  finish: "border border-bone-dim/50 text-bone",
  missing: "border border-blood-hot/60 text-blood-hot",
  none: "text-bone-dim",
};

function Inner({ addr }: { addr: Address }) {
  const { balance } = useNativeBalance();
  const now = useNow(1000);
  const markets = useLoader<StoviaMarket[]>(getMarkets, [], 30_000);
  const portfolio = useLoader<Portfolio>(() => loadPortfolio(addr), [addr], 30_000);
  const [receipts, setReceipts] = useState<BetReceipt[]>([]);
  useEffect(() => setReceipts(listReceipts(addr)), [addr]);

  // Candidate tokens: local receipts + indexer positions (+ all markets when there is no indexer).
  const candidates = useMemo(() => {
    const set = new Map<string, Address>();
    for (const r of receipts) set.set(r.token.toLowerCase(), r.token);
    if (portfolio.status === "ready") for (const b of portfolio.data.bets) set.set(b.token.toLowerCase(), b.token);
    if (portfolio.status === "ready" && portfolio.data.bets.length === 0 && markets.status === "ready") for (const m of markets.data.slice(0, 100)) set.set(m.token.toLowerCase(), m.token);
    return [...set.values()];
  }, [receipts, portfolio, markets]);
  const candKey = candidates.map((c) => c.toLowerCase()).sort().join(",");
  const chain = useLoader<Map<string, ChainBet>>(() => loadChainBets(addr, candidates), [addr, candKey], 30_000);

  const byToken = useMemo(() => new Map((markets.status === "ready" ? markets.data : []).map((m) => [m.token.toLowerCase(), m])), [markets]);
  const rows: Row[] = useMemo(() => {
    const server = portfolio.status === "ready" ? portfolio.data.bets : [];
    const chainBets = chain.status === "ready" ? chain.data : new Map<string, ChainBet>();
    const ids = new Map<string, Address>();
    for (const r of receipts) ids.set(r.token.toLowerCase(), r.token);
    for (const b of server) ids.set(b.token.toLowerCase(), b.token);
    for (const k of chainBets.keys()) if (!ids.has(k)) ids.set(k, candidates.find((c) => c.toLowerCase() === k) ?? (k as Address));
    return [...ids.entries()].map(([k, token]) => {
      const m = byToken.get(k);
      const receipt = receipts.find((r) => r.token.toLowerCase() === k);
      const s = server.find((b) => b.token.toLowerCase() === k);
      const c = chainBets.get(k);
      return { token, m, receipt, server: s, chain: c, action: actionFor(m, receipt, s, c, now) };
    });
  }, [receipts, portfolio, chain, byToken, candidates, now]);

  const due = rows.filter((r) => r.action.kind !== "none");
  const launches = useMemo(() => {
    const ids = new Set((portfolio.status === "ready" ? portfolio.data.launches : []).map((a) => a.toLowerCase()));
    return (markets.status === "ready" ? markets.data : []).filter((m) => sameAddr(m.creator, addr) || ids.has(m.token.toLowerCase()));
  }, [markets, portfolio, addr]);
  const loading = markets.status === "loading" || portfolio.status === "loading";

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
        <Stat label="Wallet" value={<span className="font-mono text-xl sm:text-2xl">{shortAddr(addr)}</span>} />
        <Stat label={`${NATIVE_SYMBOL} balance`} value={fmtHype(balance, 3)} tone="gold" />
        <Stat label="Sealed positions" value={loading && rows.length === 0 ? "—" : String(rows.length)} />
        <Stat label="Action needed" value={String(due.length)} tone={due.length ? "blood" : undefined} />
      </div>

      {(markets.status === "error" || portfolio.status === "error") && (
        <p role="status" className="flex flex-wrap items-center gap-3 border-l-2 border-blood-hot pl-3 text-sm text-bone-dim">
          {markets.status === "error" ? markets.message : "The Stoxhome indexer isn't answering, so some positions may be missing."} Local receipts are still shown.
          <button type="button" onClick={() => { markets.reload(); portfolio.reload(); chain.reload(); }} className="inline-flex items-center gap-1 font-mono text-xs uppercase tracking-[0.14em] text-gold hover:text-gold-hot">
            <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Retry
          </button>
        </p>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel kicker="Sealed" title="Your positions">
          {loading && rows.length === 0 ? (
            <Skeleton rows={3} />
          ) : rows.length === 0 ? (
            <EmptyState title="Nothing sealed yet." body={<>Bets you seal appear here with a <Lock className="inline h-3.5 w-3.5" aria-hidden /> until you reveal them after each deadline.</>}>
              <Link href="/app/bets" className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em] text-gold hover:text-gold-hot">
                Place a sealed bet <ArrowUpRight className="h-4 w-4" aria-hidden />
              </Link>
            </EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {[...due, ...rows.filter((r) => r.action.kind === "none")].map((row) => {
                const side = row.receipt?.side ?? (row.chain?.side || undefined) ?? row.server?.side;
                const amt = row.chain?.amount ?? (row.receipt ? BigInt(row.receipt.amount) : row.server?.amountWei ?? null);
                return (
                  <li key={row.token} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
                    <TokenAvatar src={row.m?.image} ticker={row.m?.symbol ?? row.receipt?.symbol ?? "?"} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold text-bone">
                        {row.m?.name ?? (row.receipt?.symbol ? `$${row.receipt.symbol}` : shortAddr(row.token))}{" "}
                        {side != null && <span className={`font-mono text-xs ${side === 1 ? "text-gold" : "text-blood-hot"}`}>{side === 1 ? "YES" : "NO"}</span>}
                      </p>
                      <p className="font-mono text-xs text-bone-dim">{amt != null ? `${fmtWei(amt)} ${NATIVE_SYMBOL}` : "—"}{row.receipt ? "" : " · no local receipt"}</p>
                    </div>
                    {row.m && <PhaseChip phase={marketPhase(row.m, now)} />}
                    <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
                      {row.receipt && !atLeast(row.receipt.stage, "revealed") && (
                        <button type="button" onClick={() => downloadReceipt(row.receipt!)} aria-label="Download bet receipt" title="Download bet receipt" className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-line text-bone-dim transition hover:border-gold hover:text-gold">
                          <Download className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      )}
                      <Link href={`/app/bets?market=${row.token}`} className={`inline-flex h-8 items-center gap-1 rounded-full px-3 font-mono text-[11px] uppercase tracking-[0.12em] transition hover:opacity-90 ${ACTION_CLS[row.action.kind]}`} suppressHydrationWarning>
                        {row.action.text} <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-5 border-t border-line pt-4 text-xs text-bone-dim">
            Receipts live only in this browser. Keep a downloaded copy of each until you&apos;ve revealed; without the salt the bet can&apos;t be revealed and its stake goes to the treasury.{" "}
            <Link href="/app/bets" className="text-gold hover:text-gold-hot">Import a receipt</Link>
          </p>
        </Panel>

        <Panel kicker="Created" title="Your launches">
          {markets.status === "loading" && <Skeleton rows={3} />}
          {markets.status === "error" && <p className="text-sm text-bone-dim">Launches will appear when markets load again.</p>}
          {markets.status === "ready" && launches.length === 0 && (
            <EmptyState title="No launches." body="You haven't launched a token from this wallet yet.">
              <Link href="/app/launch" className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em] text-gold hover:text-gold-hot">
                Launch one <ArrowUpRight className="h-4 w-4" aria-hidden />
              </Link>
            </EmptyState>
          )}
          {launches.length > 0 && (
            <ul className="divide-y divide-line">
              {launches.map((m) => (
                <li key={m.token}>
                  <Link href={`/app/token/${m.token}`} className="grid grid-cols-[auto_1fr_auto] items-center gap-4 py-4 transition hover:bg-ink-2/60">
                    <TokenAvatar src={m.image} ticker={m.symbol} />
                    <div className="min-w-0">
                      <p className="truncate font-bold text-bone">{m.name} <span className="font-mono text-xs text-gold">${m.symbol}</span></p>
                      <McapBar m={m} />
                    </div>
                    <PhaseChip phase={marketPhase(m, now)} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

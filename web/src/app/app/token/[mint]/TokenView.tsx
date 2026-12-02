"use client";

import Link from "next/link";
import { getAddress, isAddress, type Address } from "viem";
import { useAccount } from "wagmi";
import { ArrowLeft, ExternalLink, RefreshCw } from "lucide-react";
import { StoviaLogo } from "@/components/brand/StoviaLogo";
import { EmptyState, Panel, Skeleton, Stat, TokenAvatar } from "@/components/app/ui";
import { TradePanel } from "@/components/app/TradePanel";
import { McapBar, PhaseChip, phaseClock } from "@/components/app/MarketsList";
import { TxButton, TxLink } from "@/components/wallet/TxButton";
import { fmtHype, fmtWei, shortAddr } from "@/lib/format";
import { CONTRACT_LIVE, CREATOR_FEE_PCT, explorerAddress, NATIVE_SYMBOL, PLATFORM_FEE_PCT, STOVIA_ADDRESS } from "@/lib/config";
import { priceOf } from "@/lib/curve";
import { calls } from "@/lib/markets/actions";
import { getMarket, marketPhase, sameAddr, type StoviaMarket } from "@/lib/markets/data";
import { useLoader } from "@/lib/markets/hooks";
import { useNow } from "@/lib/useApi";
import { apiConfigured } from "@/lib/api";

const REFRESH_MS = 15_000;

/** Route param stays `[mint]` for link compatibility; it now carries the token (ERC20) address. */
export function TokenView({ mint, launchTx }: { mint: string; launchTx?: string }) {
  const token: Address | null = isAddress(mint, { strict: false }) ? getAddress(mint) : null;
  const state = useLoader<StoviaMarket>(token ? () => getMarket(token) : null, [token], REFRESH_MS);
  const m = state.status === "ready" ? state.data : null;
  const symbol = m?.symbol || "TOKEN";

  return (
    <div className="relative min-h-[calc(100dvh-96px)] overflow-hidden bg-ink">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_85%_0%,rgba(34,197,94,0.07),transparent_50%),radial-gradient(ellipse_at_0%_100%,rgba(10,79,40,0.18),transparent_45%)]" />
      <header className="relative z-10 flex h-14 items-center justify-between gap-3 border-b border-line px-4 sm:px-8">
        <Link href="/app/markets" className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-bone-dim transition hover:text-gold">
          <ArrowLeft className="h-4 w-4" aria-hidden /> Markets
        </Link>
        <Link href="/" className="font-display text-base font-extrabold tracking-tight text-bone">
          <StoviaLogo markClassName="h-6 w-6" textClassName="text-[22px]" />
        </Link>
      </header>
      <div className="relative z-10 mx-auto max-w-[1400px] px-4 pb-16 pt-10 sm:px-8 sm:pt-14">
        <div className="flex min-w-0 items-center gap-4">
          <TokenAvatar src={m?.image} ticker={symbol} />
          <div className="min-w-0">
            <h1 className="truncate font-display text-[clamp(2rem,6vw,4.5rem)] font-extrabold leading-[0.95] tracking-[-0.04em] text-bone">{m?.name || (token ? shortAddr(token, 6, 6) : mint)}</h1>
            <p className="font-mono text-sm text-gold">${symbol}</p>
          </div>
        </div>

        {launchTx && /^0x[0-9a-fA-F]{64}$/.test(launchTx) && (
          <p role="status" className="mt-6 flex flex-wrap items-center gap-2 border-l-2 border-gold pl-3 text-sm text-bone">
            Launched on Elysium. Its survival market is open. <TxLink hash={launchTx} />
          </p>
        )}

        <div className="mt-10">
          {!token ? (
            <EmptyState title="Not a token address" body="That doesn't look like an Elysium (0x…) token address." />
          ) : !CONTRACT_LIVE && !apiConfigured() ? (
            <EmptyState title="Contract not deployed yet" body="Trading opens once the Stoxhome contract is live on Elysium." />
          ) : state.status === "loading" ? (
            <Skeleton rows={3} />
          ) : state.status === "error" ? (
            <EmptyState title="Couldn't load this token" body={state.message}>
              <button type="button" onClick={state.reload} className="inline-flex h-11 items-center gap-2 rounded-full border border-line px-5 text-bone hover:border-gold/60">
                <RefreshCw className="h-4 w-4" aria-hidden /> Retry
              </button>
            </EmptyState>
          ) : (
            <Ready m={state.data} symbol={symbol} onTraded={state.reload} />
          )}
        </div>
      </div>
    </div>
  );
}

function Ready({ m, symbol, onTraded }: { m: StoviaMarket; symbol: string; onTraded: () => void }) {
  const now = useNow(1000);
  const { address } = useAccount();
  const phase = marketPhase(m, now);
  const price = m.virtualNative != null && m.virtualTokens != null ? priceOf({ virtualNative: m.virtualNative, virtualTokens: m.virtualTokens }) : null;
  const isCreator = sameAddr(address, m.creator);
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.4fr_1fr]">
      <div className="flex min-w-0 flex-col gap-6">
        <Panel kicker="Live curve">
          <div className="grid grid-cols-2 gap-6 sm:grid-cols-3">
            <Stat label={`Price (${NATIVE_SYMBOL})`} value={price == null ? "—" : price < 0.001 ? price.toExponential(3) : fmtHype(price, 6)} />
            <Stat label="Market cap" value={`${fmtWei(m.currentMcapWei, 1)} ${NATIVE_SYMBOL}`} tone="gold" />
            <Stat label="Raised" value={m.realNative != null ? `${fmtWei(m.realNative, 2)} ${NATIVE_SYMBOL}` : "—"} />
          </div>
          <div className="mt-8">
            <McapBar m={m} />
            <p className="mt-2 text-xs text-bone-dim">Survives if the TWAP market cap from launch to deadline is at or above {fmtWei(m.targetMcapWei, 2)} {NATIVE_SYMBOL}.</p>
          </div>
        </Panel>
        <Panel kicker="Survival market">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-mono text-xs text-bone-dim" suppressHydrationWarning>{phaseClock(m, phase, now)} · {m.commitments ?? 0} sealed · {fmtWei(m.poolWei, 2)} {NATIVE_SYMBOL} staked</p>
            <PhaseChip phase={phase} />
          </div>
          <p className="mt-4 text-sm text-bone-dim">Think it dies before its deadline? Or survives? Place a sealed bet.</p>
          <Link href={`/app/bets?market=${m.token}`} className="mt-4 inline-flex h-12 items-center gap-2 rounded-sm bg-blood px-5 font-display font-bold text-bone hover:bg-blood-hot">
            {phase === "open" ? `Bet on $${symbol}` : phase === "revealing" ? "Reveal your bet" : "View market"}
          </Link>
          {phase === "settling" && (
            <TxButton className="mt-4 max-w-xs" size="sm" tone="ghost" call={calls.settle(m.token)} onSuccess={onTraded} successText="Market settled.">
              Settle market (anyone can)
            </TxButton>
          )}
        </Panel>
        {isCreator && (
          <Panel kicker="You launched this">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-bone-dim">Creator fees accrued</p>
                <p className="mt-1 font-display text-2xl font-bold text-gold">{m.creatorFeesWei != null ? `${fmtWei(m.creatorFeesWei, 6)} ${NATIVE_SYMBOL}` : "—"}</p>
                <TxButton className="mt-3" size="sm" call={calls.claimCreatorFees(m.token)} onSuccess={onTraded} successText="Fees claimed." disabled={m.creatorFeesWei === BigInt(0)}>
                  Claim creator fees
                </TxButton>
              </div>
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-bone-dim">Bond</p>
                <p className="mt-1 font-display text-2xl font-bold text-bone">{fmtWei(m.bondWei, 4)} {NATIVE_SYMBOL}</p>
                {m.status === "survived" && !m.bondClaimed && (
                  <TxButton className="mt-3" size="sm" call={calls.claimBond(m.token)} onSuccess={onTraded} successText="Bond returned.">
                    Claim bond
                  </TxButton>
                )}
              </div>
            </div>
          </Panel>
        )}
        <Panel kicker="On-chain">
          <dl className="space-y-2 font-mono text-xs">
            <Addr k="Token" v={m.token} />
            {m.creator && <Addr k="Creator" v={m.creator} />}
            <Addr k="Stoxhome contract" v={STOVIA_ADDRESS} />
            <div className="flex justify-between gap-3">
              <dt className="uppercase tracking-[0.14em] text-bone-dim">Fees</dt>
              <dd className="text-bone">
                {PLATFORM_FEE_PCT + CREATOR_FEE_PCT}% · creator {CREATOR_FEE_PCT}% · Stoxhome {PLATFORM_FEE_PCT}%
              </dd>
            </div>
          </dl>
        </Panel>
      </div>
      <TradePanel market={m} symbol={symbol} onTraded={onTraded} />
    </div>
  );
}

function Addr({ k, v }: { k: string; v: string }) {
  const url = explorerAddress(v);
  return (
    <div className="flex justify-between gap-3">
      <dt className="uppercase tracking-[0.14em] text-bone-dim">{k}</dt>
      <dd className="min-w-0">
        {url ? (
          <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-bone hover:text-gold">
            {shortAddr(v, 6, 6)} <ExternalLink className="h-3 w-3 opacity-60" aria-hidden />
          </a>
        ) : (
          <span className="text-bone" title={v}>{shortAddr(v, 6, 6)}</span>
        )}
      </dd>
    </div>
  );
}

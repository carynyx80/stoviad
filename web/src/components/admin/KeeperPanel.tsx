"use client";

import { useMemo } from "react";
import { RefreshCw } from "lucide-react";
import { Panel } from "@/components/app/ui";
import { TxButton } from "@/components/wallet/TxButton";
import { NATIVE_SYMBOL } from "@/lib/config";
import { fmtWei } from "@/lib/format";
import { calls } from "@/lib/markets/actions";
import { getMarkets, marketPhase, type StoviaMarket } from "@/lib/markets/data";
import { fmtCountdown, useLoader } from "@/lib/markets/hooks";
import { useNow } from "@/lib/useApi";
import { Busy, Note, btnGhost } from "./bits";

/**
 * Markets that need a permissionless nudge: settle() once the reveal window has closed,
 * sweep() once settled with unrevealed stakes left. Anyone can send these; the keeper bot
 * normally does.
 */
export function KeeperPanel() {
  const now = useNow(5_000);
  const markets = useLoader<StoviaMarket[]>(getMarkets, [], 30_000);
  const { toSettle, toSweep, revealing } = useMemo(() => {
    const list = markets.status === "ready" ? markets.data : [];
    const withPhase = list.map((m) => ({ m, phase: marketPhase(m, now) }));
    return {
      toSettle: withPhase.filter((x) => x.phase === "settling").map((x) => x.m),
      toSweep: withPhase
        .filter((x) => (x.phase === "survived" || x.phase === "died") && !x.m.swept && x.m.poolWei != null && x.m.commitments != null && x.m.revealed != null && x.m.commitments > x.m.revealed)
        .map((x) => x.m),
      revealing: withPhase.filter((x) => x.phase === "revealing").map((x) => x.m),
    };
  }, [markets, now]);

  return (
    <Panel
      kicker="Keeper"
      title={
        <span className="flex flex-wrap items-center justify-between gap-3">
          Settlement queue
          <button type="button" onClick={markets.reload} className={`${btnGhost} h-9 px-3 text-xs`}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Refresh
          </button>
        </span>
      }
    >
      <p className="text-sm text-bone-dim">Settle and sweep are permissionless: any wallet can send them, so markets never wait on Stoxhome.</p>
      <div className="mt-5 space-y-6">
        {markets.status === "loading" && <Busy label="Loading markets…" />}
        {markets.status === "error" && <Note tone="blood">{markets.message}</Note>}
        {markets.status === "ready" && toSettle.length === 0 && toSweep.length === 0 && <Note tone="ok">Nothing to settle or sweep right now.</Note>}

        {toSettle.length > 0 && (
          <Group title={`Needs settle (${toSettle.length})`}>
            {toSettle.map((m) => (
              <Item key={m.token} m={m} meta={`reveal closed · ${m.revealed ?? 0}/${m.commitments ?? 0} revealed`}>
                <TxButton size="sm" call={calls.settle(m.token)} onSuccess={markets.reload} successText="Settled.">Settle</TxButton>
              </Item>
            ))}
          </Group>
        )}
        {toSweep.length > 0 && (
          <Group title={`Unrevealed stakes to sweep (${toSweep.length})`}>
            {toSweep.map((m) => (
              <Item key={m.token} m={m} meta={`${m.status} · ${(m.commitments ?? 0) - (m.revealed ?? 0)} unrevealed`}>
                <TxButton size="sm" tone="ghost" call={calls.sweep(m.token)} onSuccess={markets.reload} successText="Swept to treasury.">Sweep</TxButton>
              </Item>
            ))}
          </Group>
        )}
        {revealing.length > 0 && (
          <Group title={`In reveal window (${revealing.length})`}>
            {revealing.map((m) => (
              <Item key={m.token} m={m} meta={`settle opens in ${fmtCountdown(m.revealEnds, now)}`} />
            ))}
          </Group>
        )}
      </div>
    </Panel>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.18em] text-bone-dim">{title}</p>
      <ul className="divide-y divide-line border-y border-line">{children}</ul>
    </div>
  );
}

function Item({ m, meta, children }: { m: StoviaMarket; meta: string; children?: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="truncate font-bold text-bone">{m.name} <span className="font-mono text-xs text-gold">${m.symbol}</span></p>
        <p className="font-mono text-xs text-bone-dim" suppressHydrationWarning>{meta} · pool {fmtWei(m.poolWei, 3)} {NATIVE_SYMBOL}</p>
      </div>
      {children && <div className="w-40 shrink-0">{children}</div>}
    </li>
  );
}

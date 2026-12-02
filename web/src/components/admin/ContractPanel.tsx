"use client";

import { useState, type ReactNode } from "react";
import { getAddress, isAddress } from "viem";
import { RefreshCw } from "lucide-react";
import { Panel, Field, inputCls } from "@/components/app/ui";
import { TxButton } from "@/components/wallet/TxButton";
import { adminCalls, readContractConfig, type ContractConfig } from "@/lib/admin/contract";
import { CHAIN_ID, CHAIN_NAME, CONTRACT_LIVE, NATIVE_SYMBOL, RPC_URL, STOVIA_ADDRESS } from "@/lib/config";
import { fmtWei } from "@/lib/format";
import { useLoader } from "@/lib/markets/hooks";
import { AddrLink, Busy, Note, Row, btnGhost } from "./bits";

export function ContractPanel() {
  const cfg = useLoader<ContractConfig | null>(readContractConfig, [], 0);
  const c = cfg.status === "ready" ? cfg.data : null;

  return (
    <div className="space-y-6">
      <Panel
        kicker="On-chain"
        title={
          <span className="flex flex-wrap items-center justify-between gap-3">
            Contract status
            <button type="button" onClick={cfg.reload} className={`${btnGhost} h-9 px-3 text-xs`}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Refresh
            </button>
          </span>
        }
      >
        {!CONTRACT_LIVE && (
          <Note tone="gold">
            <span className="font-semibold">Contract not deployed yet.</span>{" "}
            <span className="text-bone-dim">Set <span className="font-mono">stoviaAddress</span> in the config or <span className="font-mono">NEXT_PUBLIC_STOVIA_ADDRESS</span> after deploying to {CHAIN_NAME}.</span>
          </Note>
        )}
        {CONTRACT_LIVE && cfg.status === "loading" && <Busy label={`Reading ${CHAIN_NAME}…`} />}
        {CONTRACT_LIVE && cfg.status === "error" && <Note tone="blood">RPC error: {cfg.message}</Note>}
        <dl className="mt-5 grid gap-x-8 gap-y-4 sm:grid-cols-2">
          <Row label="Stoxhome contract"><AddrLink addr={CONTRACT_LIVE ? STOVIA_ADDRESS : null} /></Row>
          <Row label="Chain"><span className="font-mono text-xs text-bone">{CHAIN_NAME} · {CHAIN_ID}</span></Row>
          <Row label="RPC"><span className="break-all font-mono text-xs text-bone">{RPC_URL}</span></Row>
          <Row label="Owner"><AddrLink addr={c?.owner} highlight /></Row>
          <Row label="Treasury"><AddrLink addr={c?.treasury} /></Row>
          <Row label="Keeper"><AddrLink addr={c?.keeper} /></Row>
          <Row label="Fees"><Mono>{c ? `platform ${c.platformFeeBps / 100}% · creator ${c.creatorFeeBps / 100}% · max ${c.maxFeeBps / 100}%` : "—"}</Mono></Row>
          <Row label="Treasury accrued"><Mono>{c ? `${fmtWei(c.treasuryAccrued, 6)} ${NATIVE_SYMBOL}` : "—"}</Mono></Row>
          <Row label="Tokens launched"><Mono>{c ? c.tokenCount.toString() : "—"}</Mono></Row>
          <Row label="Durations"><Mono>{c ? `${Number(c.minDuration) / 3600}h – ${Number(c.maxDuration) / 86400}d · reveal ${Number(c.revealWindow) / 3600}h` : "—"}</Mono></Row>
        </dl>
      </Panel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <FeesForm cfg={c} onDone={cfg.reload} />
        <Panel kicker="Owner" title="Withdraw treasury">
          <p className="text-sm text-bone-dim">Sends the accrued platform fees ({c ? `${fmtWei(c.treasuryAccrued, 6)} ${NATIVE_SYMBOL}` : "—"}) to the treasury address. Never touches bets or bonds.</p>
          <TxButton className="mt-5" size="sm" call={adminCalls.withdrawTreasury()} onSuccess={cfg.reload} successText="Treasury withdrawn." disabled={!!c && c.treasuryAccrued === BigInt(0)}>
            Withdraw treasury
          </TxButton>
        </Panel>
        <AddressForm label="Treasury" kicker="Owner" hint="Receives platform fees on withdraw, orphaned bonds and swept stakes." current={c?.treasury} build={adminCalls.setTreasury} onDone={cfg.reload} />
        <AddressForm label="Keeper" kicker="Owner" hint="Address of the resolver/keeper bot. Settle and sweep stay permissionless either way." current={c?.keeper} build={adminCalls.setKeeper} onDone={cfg.reload} />
      </div>
    </div>
  );
}

function FeesForm({ cfg, onDone }: { cfg: ContractConfig | null; onDone: () => void }) {
  const [platform, setPlatform] = useState("");
  const [creator, setCreator] = useState("");
  const max = cfg?.maxFeeBps ?? 500;
  const p = Number(platform === "" ? cfg?.platformFeeBps ?? NaN : platform);
  const cr = Number(creator === "" ? cfg?.creatorFeeBps ?? NaN : creator);
  const ok = Number.isInteger(p) && Number.isInteger(cr) && p >= 0 && cr >= 0 && p <= max && cr <= max;
  return (
    <Panel kicker="Owner" title="Trade fees">
      <div className="grid grid-cols-2 gap-4">
        <Field label="Platform (bps)" htmlFor="f-plat" hint={`Now ${cfg?.platformFeeBps ?? "—"} · max ${max}`}>
          <input id="f-plat" className={`${inputCls} font-mono`} inputMode="numeric" value={platform} onChange={(e) => setPlatform(e.target.value.replace(/\D/g, ""))} placeholder={String(cfg?.platformFeeBps ?? 10)} />
        </Field>
        <Field label="Creator (bps)" htmlFor="f-cre" hint={`Now ${cfg?.creatorFeeBps ?? "—"} · max ${max}`}>
          <input id="f-cre" className={`${inputCls} font-mono`} inputMode="numeric" value={creator} onChange={(e) => setCreator(e.target.value.replace(/\D/g, ""))} placeholder={String(cfg?.creatorFeeBps ?? 10)} />
        </Field>
      </div>
      <TxButton className="mt-5" size="sm" call={ok ? adminCalls.setFees(p, cr) : null} onSuccess={onDone} successText="Fees updated." disabled={!ok}>
        Set fees
      </TxButton>
    </Panel>
  );
}

function AddressForm({ label, kicker, hint, current, build, onDone }: { label: string; kicker: string; hint: string; current?: string; build: (a: `0x${string}`) => ReturnType<typeof adminCalls.setTreasury>; onDone: () => void }) {
  const [v, setV] = useState("");
  const valid = isAddress(v, { strict: false });
  const id = `a-${label.toLowerCase()}`;
  return (
    <Panel kicker={kicker} title={`Set ${label.toLowerCase()}`}>
      <Field label={`New ${label.toLowerCase()} address`} htmlFor={id} hint={v && !valid ? "Not a valid 0x address" : hint}>
        <input id={id} className={`${inputCls} font-mono text-sm`} value={v} onChange={(e) => setV(e.target.value.trim())} placeholder={current ?? "0x…"} autoComplete="off" spellCheck={false} />
      </Field>
      <TxButton className="mt-5" size="sm" call={valid ? build(getAddress(v)) : null} onSuccess={onDone} successText={`${label} updated.`} disabled={!valid}>
        Set {label.toLowerCase()}
      </TxButton>
    </Panel>
  );
}

function Mono({ children }: { children: ReactNode }) {
  return <span className="font-mono text-xs text-bone">{children}</span>;
}

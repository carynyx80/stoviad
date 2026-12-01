"use client";

import { useState } from "react";
import { parseEther, parseUnits } from "viem";
import { Panel, Field, inputCls } from "@/components/app/ui";
import { TxButton } from "@/components/wallet/TxButton";
import { adminCalls, readContractConfig, type ContractConfig } from "@/lib/admin/contract";
import { DEFAULT_CURVE, mcapOf, priceOf } from "@/lib/curve";
import { NATIVE_SYMBOL } from "@/lib/config";
import { fmtNum, fmtWei } from "@/lib/format";
import { useLoader } from "@/lib/markets/hooks";
import { Note } from "./bits";

const safe = <T,>(f: () => T): T | null => {
  try {
    return f();
  } catch {
    return null;
  }
};

/** Initial virtual reserves for new launches (existing tokens keep their own curve). */
export function CurvePanel() {
  const cfg = useLoader<ContractConfig | null>(readContractConfig, [], 0);
  const c = cfg.status === "ready" ? cfg.data : null;
  const cur = c ? { virtualNative: c.initialVirtualNative, virtualTokens: c.initialVirtualTokens } : DEFAULT_CURVE;
  const [vn, setVn] = useState("");
  const [vt, setVt] = useState("");
  const vnWei = vn === "" ? null : safe(() => parseEther(vn));
  const vtWei = vt === "" ? null : safe(() => parseUnits(vt, 18));
  const next = { virtualNative: vnWei ?? cur.virtualNative, virtualTokens: vtWei ?? cur.virtualTokens };
  const valid = (vnWei !== null || vtWei !== null) && next.virtualNative > BigInt(0) && next.virtualTokens > BigInt(0);

  return (
    <Panel kicker="Bonding curve" title="Launch curve parameters">
      <p className="text-sm text-bone-dim">Constant product on virtual reserves. Changes apply to tokens launched afterwards only.</p>
      <dl className="mt-5 grid grid-cols-2 gap-4 font-mono text-xs sm:grid-cols-4">
        <Cell k={`Virtual ${NATIVE_SYMBOL}`} v={fmtWei(cur.virtualNative, 4)} />
        <Cell k="Virtual tokens" v={fmtNum(Number(cur.virtualTokens / BigInt(10) ** BigInt(18)))} />
        <Cell k="Start mcap" v={`${fmtWei(mcapOf(cur), 2)} ${NATIVE_SYMBOL}`} />
        <Cell k="Start price" v={`${priceOf(cur).toExponential(3)} ${NATIVE_SYMBOL}`} />
      </dl>
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={`New virtual ${NATIVE_SYMBOL}`} htmlFor="c-vn" hint={vn && vnWei === null ? "Invalid amount" : "e.g. 30"}>
          <input id="c-vn" className={`${inputCls} font-mono`} inputMode="decimal" value={vn} onChange={(e) => setVn(e.target.value.trim())} placeholder={fmtWei(cur.virtualNative, 4).replace(/,/g, "")} />
        </Field>
        <Field label="New virtual tokens (whole)" htmlFor="c-vt" hint={vt && vtWei === null ? "Invalid amount" : "e.g. 1073000000"}>
          <input id="c-vt" className={`${inputCls} font-mono`} inputMode="decimal" value={vt} onChange={(e) => setVt(e.target.value.trim())} placeholder={(cur.virtualTokens / BigInt(10) ** BigInt(18)).toString()} />
        </Field>
      </div>
      {valid && (
        <div className="mt-4">
          <Note tone="gold">New launches would start at {fmtWei(mcapOf(next), 2)} {NATIVE_SYMBOL} market cap.</Note>
        </div>
      )}
      <TxButton className="mt-5 max-w-sm" size="sm" call={valid ? adminCalls.setCurveParams(next.virtualNative, next.virtualTokens) : null} onSuccess={cfg.reload} successText="Curve parameters updated." disabled={!valid}>
        Set curve parameters
      </TxButton>
    </Panel>
  );
}

function Cell({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0 border-l border-line pl-3">
      <dt className="uppercase tracking-[0.14em] text-bone-dim">{k}</dt>
      <dd className="mt-1 truncate text-bone">{v}</dd>
    </div>
  );
}

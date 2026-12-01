"use client";

import { useEffect, useState } from "react";
import { erc20Abi, formatUnits, parseUnits, type Hex } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { Loader2, Wallet } from "lucide-react";
import { Panel, Field, inputCls } from "./ui";
import { fmtHype, fmtNum, fmtWei, parseHypeInput } from "@/lib/format";
import { errText, stepLabel, useStoviaTx, type TxStep } from "@/lib/tx";
import { calls } from "@/lib/markets/actions";
import { minOut, quoteBuy, quoteSell, type CurveState, type Quote } from "@/lib/curve";
import { CONTRACT_LIVE, elysium, NATIVE_SYMBOL } from "@/lib/config";
import type { StoviaMarket } from "@/lib/markets/data";
import { useNativeBalance } from "@/components/wallet/useNativeBalance";
import { useConnectModal } from "@/components/wallet/ConnectModal";
import { TxLink } from "@/components/wallet/TxButton";

const SLIPPAGES = [50, 100, 300, 500];
const DECIMALS = 18;
const GAS_BUFFER = BigInt("5000000000000000"); // 0.005 HYPE kept back for gas

type Phase = { s: "idle" } | { s: "busy"; step: TxStep; hash?: Hex } | { s: "done"; hash: Hex } | { s: "error"; msg: string } | { s: "soon" };

export function TradePanel({ market, symbol, onTraded }: { market: StoviaMarket; symbol: string; onTraded?: () => void }) {
  const { address, isConnected } = useAccount();
  const { open } = useConnectModal();
  const send = useStoviaTx();
  const native = useNativeBalance();
  const tokenBal = useReadContract({
    address: market.token,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: elysium.id,
    query: { enabled: !!address && CONTRACT_LIVE, refetchInterval: 30_000 },
  });
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const connected = mounted && isConnected;

  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState(100);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ s: "idle" });

  const curve: CurveState | undefined =
    market.virtualNative != null && market.virtualTokens != null ? { virtualNative: market.virtualNative, virtualTokens: market.virtualTokens, realTokens: market.realTokens } : undefined;

  const amountIn = (() => {
    if (side === "buy") return parseHypeInput(amount);
    try {
      const n = amount.trim();
      if (!/^\d*(\.\d{0,18})?$/.test(n) || n === "" || n === ".") return null;
      return parseUnits(n, DECIMALS);
    } catch {
      return null;
    }
  })();

  useEffect(() => {
    setQuote(null);
    setQuoteErr(null);
    if (!amountIn || amountIn <= BigInt(0)) return;
    let live = true;
    const t = setTimeout(() => {
      (side === "buy" ? quoteBuy(market.token, amountIn, curve) : quoteSell(market.token, amountIn, curve))
        .then((q) => live && setQuote(q))
        .catch((e) => live && setQuoteErr(errText(e)));
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, side, market.token, market.virtualNative, market.virtualTokens]);

  const tokens = tokenBal.data ?? null;
  const outText = quote ? (side === "buy" ? `${fmtNum(Number(formatUnits(quote.out, DECIMALS)))} ${symbol}` : `${fmtWei(quote.out, 6)} ${NATIVE_SYMBOL}`) : "—";
  const minText = quote ? (side === "buy" ? `${fmtNum(Number(formatUnits(minOut(quote.out, slippage), DECIMALS)))} ${symbol}` : `${fmtWei(minOut(quote.out, slippage), 6)} ${NATIVE_SYMBOL}`) : "—";
  const feeText = quote ? `${fmtWei(quote.platformFee + quote.creatorFee, 6)} ${NATIVE_SYMBOL}` : "—";
  const insufficient = !!amountIn && (side === "buy" ? native.wei != null && amountIn > native.wei - GAS_BUFFER : tokens != null && amountIn > tokens);
  const busy = phase.s === "busy";
  const closed = market.status === "survived" || market.status === "died";

  async function trade() {
    if (!connected) return open();
    if (!CONTRACT_LIVE) return setPhase({ s: "soon" });
    if (!amountIn || !quote) return;
    try {
      const fresh = side === "buy" ? await quoteBuy(market.token, amountIn, curve) : await quoteSell(market.token, amountIn, curve);
      const min = minOut(fresh.out, slippage);
      const call = side === "buy" ? calls.buy(market.token, amountIn, min) : calls.sell(market.token, amountIn, min);
      const { hash } = await send(call, (step, h) => setPhase({ s: "busy", step, hash: h }));
      setPhase({ s: "done", hash });
      setAmount("");
      void native.refetch();
      void tokenBal.refetch();
      onTraded?.();
    } catch (e) {
      setPhase({ s: "error", msg: errText(e) });
    }
  }

  return (
    <Panel kicker="Trade on the curve">
      {closed && <p className="mb-4 border-l-2 border-gold pl-3 text-sm text-bone-dim">The market has settled ({market.status}). The curve stays open for trading if the contract allows it.</p>}
      <div role="tablist" aria-label="Side" className="mb-5 grid grid-cols-2 gap-1 rounded-sm border border-line p-1">
        {(["buy", "sell"] as const).map((s) => (
          <button
            key={s}
            role="tab"
            type="button"
            aria-selected={side === s}
            onClick={() => {
              setSide(s);
              setAmount("");
              setPhase({ s: "idle" });
            }}
            className={`h-10 rounded-sm font-display text-sm font-bold uppercase tracking-wide transition focus-visible:outline-2 focus-visible:outline-gold ${side === s ? (s === "buy" ? "bg-gold text-ink" : "bg-blood text-bone") : "text-bone-dim hover:text-bone"}`}
          >
            {s}
          </button>
        ))}
      </div>
      <Field
        label={side === "buy" ? `You pay (${NATIVE_SYMBOL})` : `You sell (${symbol})`}
        htmlFor="t-amt"
        hint={connected ? (side === "buy" ? (native.balance != null ? `Balance ${fmtHype(native.balance, 4)} ${NATIVE_SYMBOL}` : undefined) : tokens != null ? `Balance ${fmtNum(Number(formatUnits(tokens, DECIMALS)))} ${symbol}` : undefined) : undefined}
      >
        <div className="flex gap-2">
          <input id="t-amt" type="number" min={0} step="any" inputMode="decimal" className={`${inputCls} font-mono`} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.0" />
          {side === "sell" && tokens != null && tokens > BigInt(0) && (
            <button type="button" onClick={() => setAmount(formatUnits(tokens, DECIMALS))} className="h-12 shrink-0 rounded-sm border border-line px-3 font-mono text-xs text-bone-dim hover:border-gold hover:text-gold">
              MAX
            </button>
          )}
        </div>
      </Field>
      <fieldset className="mt-4">
        <legend className="mb-2 font-mono text-[11px] uppercase tracking-[0.18em] text-bone-dim">Slippage</legend>
        <div className="flex flex-wrap gap-2">
          {SLIPPAGES.map((b) => (
            <button key={b} type="button" onClick={() => setSlippage(b)} aria-pressed={slippage === b} className={`rounded-full border px-3 py-1 font-mono text-xs transition ${slippage === b ? "border-gold bg-gold text-ink" : "border-line text-bone-dim hover:border-bone-dim"}`}>
              {b / 100}%
            </button>
          ))}
        </div>
      </fieldset>
      <dl className="mt-5 space-y-2 border-t border-line pt-4 font-mono text-xs">
        <QRow k="You receive" v={outText} />
        <QRow k="Minimum" v={minText} />
        <QRow k="Fees" v={feeText} />
        {quote?.source === "local" && <p className="text-[11px] text-bone-dim">Estimated from the curve formula; the contract quote replaces it when the RPC answers.</p>}
      </dl>
      {quoteErr && <p className="mt-3 text-xs text-blood-hot">Quote failed: {quoteErr}</p>}
      <button
        type="button"
        onClick={trade}
        disabled={connected && CONTRACT_LIVE && (!quote || busy || insufficient)}
        className={`mt-5 inline-flex h-14 w-full items-center justify-center gap-2 rounded-sm px-6 font-display text-base font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold disabled:cursor-not-allowed disabled:opacity-40 ${side === "buy" ? "bg-gold text-ink hover:bg-gold-hot" : "bg-blood text-bone hover:bg-blood-hot"}`}
      >
        {!connected ? (
          <>
            <Wallet className="h-4 w-4" aria-hidden /> Connect wallet to trade
          </>
        ) : busy ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {stepLabel(phase.step)}
          </>
        ) : insufficient ? (
          "Insufficient balance"
        ) : (
          `${side === "buy" ? "Buy" : "Sell"} $${symbol}`
        )}
      </button>
      {phase.s === "busy" && phase.hash && <p className="mt-3"><TxLink hash={phase.hash} label="Pending · view transaction" /></p>}
      {phase.s === "done" && (
        <p className="mt-3 flex flex-wrap items-center gap-2 font-mono text-xs text-gold">
          Confirmed. <TxLink hash={phase.hash} />
        </p>
      )}
      {phase.s === "soon" && <p role="status" className="mt-3 border-l-2 border-gold pl-3 text-sm text-bone-dim"><span className="font-semibold text-bone">Contract launching soon on Elysium.</span> Nothing was signed or sent.</p>}
      {phase.s === "error" && <p role="alert" className="mt-3 break-words border-l-2 border-blood-hot pl-3 text-sm text-bone">{phase.msg}</p>}
    </Panel>
  );
}

function QRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="uppercase tracking-[0.14em] text-bone-dim">{k}</dt>
      <dd className="text-bone">{v}</dd>
    </div>
  );
}

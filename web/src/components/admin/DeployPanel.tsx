"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, RefreshCw, Rocket } from "lucide-react";
import { useAccount, useConfig, useSwitchChain } from "wagmi";
import { deployContract, waitForTransactionReceipt } from "wagmi/actions";
import { encodeDeployData, formatEther, type Address, type Hex } from "viem";
import { publicClient } from "@/lib/chain";
import { Panel } from "@/components/app/ui";
import { stoviaAbi } from "@/lib/abi";
import { stoviaBytecode } from "@/lib/abi/stoviaBytecode";
import { CHAIN_NAME, COMPANY_WALLET, elysium, explorerTx, NATIVE_SYMBOL, RPC_URL } from "@/lib/config";
import { errText } from "@/lib/tx";
import { AddrLink, Busy, btnGhost, btnGold, Note, Row } from "./bits";

type Step = "idle" | "switching" | "signing" | "confirming" | "done" | "error";
const SAVE_KEY = "stovia:deployed";

type Deployed = { address: Address; block: string; hash: Hex; chainId: number };

/** Result of checking the deploy directly against the Elysium RPC (not through the wallet). */
type Preflight =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "rpc-error"; message: string }
  | { state: "ready" | "no-funds" | "will-revert"; rpcChainId: number; block: bigint; balance: bigint; gas?: bigint; cost?: bigint; reason?: string; fees?: Fees };

/** Fee fields handed to the wallet, so it does not need to fetch a gas price through its own RPC. */
type Fees = { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint } | { gasPrice: bigint };

const DEPLOY_DATA = encodeDeployData({ abi: stoviaAbi, bytecode: stoviaBytecode, args: [COMPANY_WALLET] });
const fmt = (wei: bigint) => Number(formatEther(wei)).toLocaleString(undefined, { maximumFractionDigits: 6 });

async function runPreflight(account: Address): Promise<Preflight> {
  const c = publicClient();
  let rpcChainId: number, block: bigint, balance: bigint, gasPrice: bigint;
  try {
    [rpcChainId, block, balance, gasPrice] = await Promise.all([c.getChainId(), c.getBlockNumber(), c.getBalance({ address: account }), c.getGasPrice()]);
  } catch (e) {
    return { state: "rpc-error", message: `Couldn't reach ${RPC_URL}: ${errText(e)}` };
  }
  if (rpcChainId !== elysium.id) return { state: "rpc-error", message: `The RPC reports chain ${rpcChainId}, expected ${elysium.id}.` };
  let fees: Fees = { gasPrice: gasPrice * BigInt(2) };
  try {
    const f = await c.estimateFeesPerGas();
    if (f.maxFeePerGas !== undefined && f.maxPriorityFeePerGas !== undefined) {
      fees = { maxFeePerGas: f.maxFeePerGas * BigInt(2), maxPriorityFeePerGas: f.maxPriorityFeePerGas };
    }
  } catch {
    /* legacy-only chain: keep gasPrice */
  }
  try {
    const gas = await c.estimateGas({ account, data: DEPLOY_DATA });
    const cost = gas * gasPrice;
    return { state: balance >= cost ? "ready" : "no-funds", rpcChainId, block, balance, gas, cost, fees };
  } catch (e) {
    const reason = errText(e);
    const noFunds = /insufficient funds|exceeds balance|gas required exceeds/i.test(reason) || balance === BigInt(0);
    return { state: noFunds ? "no-funds" : "will-revert", rpcChainId, block, balance, reason };
  }
}

function loadSaved(): Deployed | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const d = raw ? (JSON.parse(raw) as Deployed) : null;
    return d && d.chainId === elysium.id ? d : null;
  } catch {
    return null;
  }
}

/**
 * One-time, in-browser deploy of the Stoxhome contract. The connected wallet (the company wallet)
 * signs the deploy, so it becomes owner(); the treasury is set to the same wallet. No private key
 * ever leaves the wallet extension.
 */
export function DeployPanel() {
  const config = useConfig();
  const { chainId, address } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const [step, setStep] = useState<Step>("idle");
  const [err, setErr] = useState<string | null>(null);
  const [hash, setHash] = useState<Hex | null>(null);
  const [deployed, setDeployed] = useState<Deployed | null>(() => (typeof window === "undefined" ? null : loadSaved()));
  const [copied, setCopied] = useState(false);
  const [pre, setPre] = useState<Preflight>({ state: "idle" });

  const check = useCallback(async (): Promise<Preflight> => {
    if (!address) return { state: "idle" };
    setPre({ state: "checking" });
    const r = await runPreflight(address);
    setPre(r);
    return r;
  }, [address]);

  useEffect(() => {
    if (address && !deployed) void check();
  }, [address, deployed, check]);

  async function run() {
    setErr(null);
    try {
      const p = await check();
      if (p.state === "rpc-error" || p.state === "no-funds" || p.state === "will-revert") {
        setStep("idle");
        return; // the reason is shown in the network check below
      }
      if (chainId !== elysium.id) {
        setStep("switching");
        await switchChainAsync({ chainId: elysium.id });
      }
      setStep("signing");
      // Pass our own gas limit (+25%) so the wallet does not have to estimate it through its own RPC.
      const gas = p.state === "ready" && p.gas ? (p.gas * BigInt(125)) / BigInt(100) : undefined;
      const fees = p.state === "ready" ? p.fees : undefined;
      const h = await deployContract(config, { abi: stoviaAbi, bytecode: stoviaBytecode, args: [COMPANY_WALLET], chainId: elysium.id, gas, ...(fees ?? {}) } as Parameters<typeof deployContract>[1]);
      setHash(h);
      setStep("confirming");
      const r = await waitForTransactionReceipt(config, { hash: h, chainId: elysium.id });
      if (r.status !== "success" || !r.contractAddress) throw new Error("The deploy transaction reverted.");
      const d: Deployed = { address: r.contractAddress, block: r.blockNumber.toString(), hash: h, chainId: elysium.id };
      try {
        localStorage.setItem(SAVE_KEY, JSON.stringify(d));
      } catch {
        /* storage blocked: the result is still shown below */
      }
      setDeployed(d);
      setStep("done");
    } catch (e) {
      setErr(errText(e));
      setStep("error");
    }
  }

  const summary = deployed ? `Stoxhome contract: ${deployed.address}\nDeploy block: ${deployed.block}\nTx: ${deployed.hash}` : "";
  async function copy() {
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked: the text is selectable */
    }
  }

  const busy = step === "switching" || step === "signing" || step === "confirming";
  const txUrl = hash ? explorerTx(hash) : null;

  return (
    <Panel kicker="One-time setup" title={`Deploy Stoxhome to ${CHAIN_NAME}`}>
      {deployed ? (
        <div className="space-y-5">
          <Note tone="ok">Deployed. Send the contract address and block below to your developer so the site and services can be pointed at it.</Note>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Row label="Contract address"><AddrLink addr={deployed.address} highlight /></Row>
            <Row label="Deploy block"><span className="font-mono text-xs text-bone">{deployed.block}</span></Row>
            <Row label="Transaction"><span className="break-all font-mono text-xs text-bone">{deployed.hash}</span></Row>
            <Row label="Owner and treasury"><AddrLink addr={COMPANY_WALLET} /></Row>
          </dl>
          <button type="button" onClick={copy} className={btnGhost}>
            <Copy className="h-4 w-4" aria-hidden /> {copied ? "Copied" : "Copy details"}
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          <p className="max-w-[65ch] text-sm text-bone-dim">
            This deploys the Stoxhome contract from the connected wallet. That wallet becomes the contract owner, and fees go to it as treasury. Your wallet will ask to add or switch to {CHAIN_NAME} (chain {elysium.id}) and then to confirm one transaction. It needs a little {NATIVE_SYMBOL} for gas. Do this once.
          </p>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Row label="Network"><span className="font-mono text-xs text-bone">{CHAIN_NAME} · {elysium.id}</span></Row>
            <Row label="Owner and treasury"><AddrLink addr={COMPANY_WALLET} /></Row>
          </dl>
          <PreflightView pre={pre} onRecheck={() => void check()} />
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" onClick={run} disabled={busy || pre.state === "checking"} className={btnGold}>
              <Rocket className="h-4 w-4" aria-hidden /> Deploy contract
            </button>
            {step === "switching" && <Busy label={`Switching to ${CHAIN_NAME}…`} />}
            {step === "signing" && <Busy label="Confirm in your wallet…" />}
            {step === "confirming" && <Busy label="Waiting for the block…" />}
          </div>
          {hash && step === "confirming" && (
            <p className="break-all font-mono text-xs text-bone-dim">
              Tx {txUrl ? <a className="text-gold underline" href={txUrl} target="_blank" rel="noreferrer">{hash}</a> : hash}
            </p>
          )}
          {err && <Note tone="blood">{err}</Note>}
        </div>
      )}
    </Panel>
  );
}

function PreflightView({ pre, onRecheck }: { pre: Preflight; onRecheck: () => void }) {
  if (pre.state === "idle") return null;
  const recheck = (
    <button type="button" onClick={onRecheck} className={`${btnGhost} h-9 px-3 text-xs`}>
      <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Check again
    </button>
  );
  if (pre.state === "checking") return <Busy label={`Checking ${CHAIN_NAME} directly…`} />;
  if (pre.state === "rpc-error") return <div className="space-y-3"><Note tone="blood">{pre.message}</Note>{recheck}</div>;
  const facts = (
    <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
      <Row label="Chain"><span className="font-mono text-xs text-bone">{pre.rpcChainId}</span></Row>
      <Row label="Latest block"><span className="font-mono text-xs text-bone">{pre.block.toString()}</span></Row>
      <Row label={`Your ${NATIVE_SYMBOL} on ${CHAIN_NAME}`}><span className="font-mono text-xs text-bone">{fmt(pre.balance)}</span></Row>
      <Row label="Deploy cost (est.)"><span className="font-mono text-xs text-bone">{pre.cost !== undefined ? `${fmt(pre.cost)} ${NATIVE_SYMBOL}` : "unknown"}</span></Row>
    </dl>
  );
  return (
    <div className="space-y-3 rounded-sm border border-line p-4">
      {facts}
      {pre.state === "ready" && <Note tone="ok">Network check passed. This page hands your wallet the gas limit and gas price, so it doesn't need to look them up. If your wallet still shows a fee warning, you can confirm.</Note>}
      {pre.state === "no-funds" && (
        <Note tone="blood">
          This wallet doesn&apos;t have enough {NATIVE_SYMBOL} <b>on {CHAIN_NAME}</b> to pay for the deploy{pre.cost !== undefined ? ` (needs about ${fmt(pre.cost)} ${NATIVE_SYMBOL})` : ""}. {NATIVE_SYMBOL} on Hyperliquid or HyperEVM doesn&apos;t count until it is bridged to {CHAIN_NAME} (chain {pre.rpcChainId}). Bridge some over, then check again.
        </Note>
      )}
      {pre.state === "will-revert" && <Note tone="blood">The chain rejected a test run of the deploy: {pre.reason}</Note>}
      {pre.state !== "ready" && recheck}
    </div>
  );
}

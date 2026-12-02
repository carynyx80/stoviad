"use client";

import { useState } from "react";
import { Copy, Rocket } from "lucide-react";
import { useAccount, useConfig, useSwitchChain } from "wagmi";
import { deployContract, waitForTransactionReceipt } from "wagmi/actions";
import type { Address, Hex } from "viem";
import { Panel } from "@/components/app/ui";
import { stoviaAbi } from "@/lib/abi";
import { stoviaBytecode } from "@/lib/abi/stoviaBytecode";
import { CHAIN_NAME, COMPANY_WALLET, elysium, explorerTx, NATIVE_SYMBOL } from "@/lib/config";
import { errText } from "@/lib/tx";
import { AddrLink, Busy, btnGhost, btnGold, Note, Row } from "./bits";

type Step = "idle" | "switching" | "signing" | "confirming" | "done" | "error";
const SAVE_KEY = "stovia:deployed";

type Deployed = { address: Address; block: string; hash: Hex; chainId: number };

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
  const { chainId } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const [step, setStep] = useState<Step>("idle");
  const [err, setErr] = useState<string | null>(null);
  const [hash, setHash] = useState<Hex | null>(null);
  const [deployed, setDeployed] = useState<Deployed | null>(() => (typeof window === "undefined" ? null : loadSaved()));
  const [copied, setCopied] = useState(false);

  async function run() {
    setErr(null);
    try {
      if (chainId !== elysium.id) {
        setStep("switching");
        await switchChainAsync({ chainId: elysium.id });
      }
      setStep("signing");
      const h = await deployContract(config, { abi: stoviaAbi, bytecode: stoviaBytecode, args: [COMPANY_WALLET], chainId: elysium.id });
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
          <div className="flex flex-wrap items-center gap-4">
            <button type="button" onClick={run} disabled={busy} className={btnGold}>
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

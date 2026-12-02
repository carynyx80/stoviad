/**
 * Local bet receipts: the secrets (side + salt) needed to reveal a sealed bet on-chain.
 * Generated in the browser and never sent anywhere until revealBet. Losing them means the
 * bet can't be revealed and its stake is swept to the treasury after settlement.
 *
 * Stored in localStorage under `stovia:bet:v2:<wallet>:<token>` (all access wrapped in
 * try/catch: private mode, blocked storage). Users can download / import a JSON backup.
 */
import { getAddress, isAddress, type Address, type Hex } from "viem";
import { CHAIN_ID, STOVIA_ADDRESS } from "@/lib/config";
import { isSalt, type Side } from "./crypto";

export type Stage =
  | "draft" // secrets generated + saved, commitBet not yet confirmed
  | "committed" // commitBet confirmed on-chain
  | "revealed" // revealBet confirmed
  | "paid"; // claimWinnings confirmed

export const STAGE_ORDER: Stage[] = ["draft", "committed", "revealed", "paid"];
export const atLeast = (s: Stage, min: Stage) => STAGE_ORDER.indexOf(s) >= STAGE_ORDER.indexOf(min);

export interface BetReceipt {
  v: 2;
  kind: "stovia-bet-receipt";
  chainId: number;
  contract: Address;
  wallet: Address;
  /** token address == market id */
  token: Address;
  symbol?: string;
  side: Side;
  /** bytes32 hex */
  salt: Hex;
  /** wei, decimal string */
  amount: string;
  commitment: Hex;
  stage: Stage;
  commitTx?: Hex;
  revealTx?: Hex;
  claimTx?: Hex;
  createdAt: string;
  updatedAt: string;
}

const PREFIX = "stovia:bet:v2:";
const key = (wallet: string, token: string) => `${PREFIX}${wallet.toLowerCase()}:${token.toLowerCase()}`;

function storage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

const HASH = /^0x[0-9a-fA-F]{64}$/;

export function validateReceipt(x: unknown): BetReceipt | null {
  if (!x || typeof x !== "object") return null;
  const r = x as Partial<BetReceipt>;
  if (r.kind !== "stovia-bet-receipt" || r.v !== 2) return null;
  if (typeof r.wallet !== "string" || !isAddress(r.wallet, { strict: false })) return null;
  if (typeof r.token !== "string" || !isAddress(r.token, { strict: false })) return null;
  if (r.side !== 1 && r.side !== 2) return null;
  if (typeof r.salt !== "string" || !isSalt(r.salt)) return null;
  if (typeof r.amount !== "string" || !/^\d+$/.test(r.amount)) return null;
  if (typeof r.commitment !== "string" || !HASH.test(r.commitment)) return null;
  const stage = STAGE_ORDER.includes(r.stage as Stage) ? (r.stage as Stage) : "draft";
  return {
    ...(r as BetReceipt),
    wallet: getAddress(r.wallet),
    token: getAddress(r.token),
    contract: typeof r.contract === "string" && isAddress(r.contract, { strict: false }) ? getAddress(r.contract) : STOVIA_ADDRESS,
    chainId: typeof r.chainId === "number" ? r.chainId : CHAIN_ID,
    stage,
  };
}

export function loadReceipt(wallet: string, token: string): BetReceipt | null {
  const s = storage();
  if (!s) return null;
  try {
    const raw = s.getItem(key(wallet, token));
    return raw ? validateReceipt(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** Returns false when storage is unavailable (caller must push the user to download). */
export function saveReceipt(r: BetReceipt): boolean {
  const s = storage();
  if (!s) return false;
  try {
    s.setItem(key(r.wallet, r.token), JSON.stringify({ ...r, updatedAt: new Date().toISOString() }));
    return true;
  } catch {
    return false;
  }
}

export function updateReceipt(r: BetReceipt, patch: Partial<BetReceipt>): BetReceipt {
  const next = { ...r, ...patch, updatedAt: new Date().toISOString() };
  saveReceipt(next);
  return next;
}

export function removeReceipt(wallet: string, token: string): void {
  try {
    storage()?.removeItem(key(wallet, token));
  } catch {
    /* ignore */
  }
}

export function listReceipts(wallet: string): BetReceipt[] {
  const s = storage();
  if (!s) return [];
  const out: BetReceipt[] = [];
  try {
    const pre = `${PREFIX}${wallet.toLowerCase()}:`;
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (!k || !k.startsWith(pre)) continue;
      try {
        const r = validateReceipt(JSON.parse(s.getItem(k) ?? "null"));
        if (r) out.push(r);
      } catch {
        /* skip corrupt */
      }
    }
  } catch {
    return out;
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function downloadReceipt(r: BetReceipt): void {
  try {
    const blob = new Blob([JSON.stringify(r, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `stovia-bet-${r.symbol || r.token.slice(2, 8)}-${r.wallet.slice(2, 6)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch {
    /* ignore */
  }
}

/** Parse an imported receipt file. Throws a user-facing message on failure. */
export async function readReceiptFile(file: File): Promise<BetReceipt> {
  if (file.size > 64_000) throw new Error("That file is too large to be a Stoxhome bet receipt.");
  let json: unknown;
  try {
    json = JSON.parse(await file.text());
  } catch {
    throw new Error("That file isn't valid JSON.");
  }
  const r = validateReceipt(json);
  if (!r) throw new Error("That file isn't a valid Stoxhome bet receipt (v2, Elysium).");
  return r;
}

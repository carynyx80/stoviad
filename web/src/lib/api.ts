/**
 * Stoxhome backend (indexer) client. Same routes as before: /tokens /markets /stats /creators
 * /portfolio. Addresses are 0x hex; amounts are decimal wei strings. Normalizers are loose
 * (several field spellings accepted) so a backend shape change degrades gracefully.
 */
import { getAddress, isAddress, type Address } from "viem";
import { API_URL } from "./config";
import { weiToHype } from "./format";

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: "unset" | "unreachable" | "bad-response" };

export const apiConfigured = () => API_URL.length > 0;

/** Never throws, never logs. */
export async function apiGet<T>(path: string, timeoutMs = 7000): Promise<ApiResult<T>> {
  if (!apiConfigured()) return { ok: false, reason: "unset" };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_URL}${path}`, { signal: ctrl.signal, headers: { accept: "application/json" }, cache: "no-store" });
    if (!res.ok) return { ok: false, reason: "bad-response" };
    return { ok: true, data: (await res.json()) as T };
  } catch {
    return { ok: false, reason: "unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- normalizer toolkit (shared with lib/markets/data.ts) ---------- */
export type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
export const str = (o: Obj, ...k: string[]) => {
  for (const key of k) {
    const v = o[key];
    if (typeof v === "string" && v) return v;
  }
  return undefined;
};
export const num = (o: Obj, ...k: string[]) => {
  for (const key of k) {
    const v = o[key];
    const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
    if (typeof n === "number" && Number.isFinite(n)) return n;
  }
  return undefined;
};
export const bool = (o: Obj, ...k: string[]) => {
  for (const key of k) if (typeof o[key] === "boolean") return o[key] as boolean;
  return undefined;
};
export function toBig(v: unknown): bigint | null {
  try {
    if (typeof v === "bigint") return v;
    if (typeof v === "number" && Number.isFinite(v)) return BigInt(Math.trunc(v));
    if (typeof v === "string" && /^-?\d+$/.test(v.trim())) return BigInt(v.trim());
  } catch {
    /* fallthrough */
  }
  return null;
}
export const big = (o: Obj, ...k: string[]) => {
  for (const key of k) {
    const b = toBig(o[key]);
    if (b !== null) return b;
  }
  return null;
};
export const address = (o: Obj, ...k: string[]): Address | undefined => {
  for (const key of k) {
    const v = o[key];
    if (typeof v === "string" && isAddress(v, { strict: false })) return getAddress(v);
  }
  return undefined;
};
/** seconds | ms | ISO -> ms epoch */
export function ts(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v < 1e12 ? v * 1000 : v;
  if (typeof v === "string" && v) {
    if (/^\d+$/.test(v)) return ts(Number(v));
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : null;
  }
  return null;
}
export function listOf(json: unknown, ...keys: string[]): Obj[] {
  if (Array.isArray(json)) return json.filter(isObj);
  if (isObj(json)) {
    for (const k of [...keys, "data", "items", "results"]) {
      const v = json[k];
      if (Array.isArray(v)) return v.filter(isObj);
    }
  }
  return [];
}
const hype = (o: Obj, ...k: string[]) => {
  const b = big(o, ...k);
  return b == null ? undefined : weiToHype(b) ?? undefined;
};

/* ---------- stats ---------- */
export type Stats = {
  tokens?: number;
  liveMarkets?: number;
  survived?: number;
  died?: number;
  bets?: number;
  /** trade volume, HYPE */
  volumeHype?: number;
  /** total staked in bets, HYPE */
  betVolumeHype?: number;
};

export async function getStats(): Promise<ApiResult<Stats>> {
  const r = await apiGet<unknown>("/stats");
  if (!r.ok) return r;
  const o = isObj(r.data) ? (isObj(r.data.data) ? (r.data.data as Obj) : r.data) : {};
  const settled = num(o, "settledMarkets", "settled");
  const survived = num(o, "survived", "survivedMarkets");
  return {
    ok: true,
    data: {
      tokens: num(o, "tokens", "totalTokens", "tokenCount"),
      liveMarkets: num(o, "liveMarkets", "openMarkets", "live"),
      survived,
      died: num(o, "died", "diedMarkets") ?? (settled != null && survived != null ? settled - survived : undefined),
      bets: num(o, "bets", "commitments"),
      volumeHype: hype(o, "tradeVolumeWei", "volumeWei"),
      betVolumeHype: hype(o, "betVolumeWei", "stakedWei"),
    },
  };
}

/* ---------- creators ---------- */
export type Creator = {
  wallet: Address;
  name?: string;
  launches?: number;
  survived?: number;
  died?: number;
  open?: number;
  reputation?: number;
  volumeHype?: number;
};

export async function getCreators(): Promise<ApiResult<Creator[]>> {
  const r = await apiGet<unknown>("/creators");
  if (!r.ok) return r;
  const data = listOf(r.data, "creators")
    .map((o): Creator | null => {
      const wallet = address(o, "address", "wallet", "creator", "id");
      if (!wallet) return null;
      return {
        wallet,
        name: str(o, "name", "handle"),
        launches: num(o, "launches", "tokens", "launchCount"),
        survived: num(o, "survived"),
        died: num(o, "died", "dead"),
        open: num(o, "live", "open"),
        reputation: num(o, "reputation", "score", "rep"),
        volumeHype: hype(o, "volumeWei"),
      };
    })
    .filter((c): c is Creator => !!c);
  return { ok: true, data };
}

/* ---------- portfolio ---------- */
export type PortfolioBet = {
  token: Address;
  amountWei: bigint | null;
  revealed?: boolean;
  side?: number;
  claimed?: boolean;
  payoutWei?: bigint | null;
};
export type Portfolio = { bets: PortfolioBet[]; launches: Address[] };

export async function getPortfolio(wallet: string): Promise<ApiResult<Portfolio>> {
  const r = await apiGet<unknown>(`/portfolio/${encodeURIComponent(wallet)}`);
  if (!r.ok) return r;
  const bets = listOf(r.data, "bets", "positions")
    .map((o): PortfolioBet | null => {
      const token = address(o, "token", "market", "mint");
      if (!token) return null;
      return {
        token,
        amountWei: big(o, "amountWei", "amount", "stakeWei"),
        revealed: bool(o, "revealed"),
        side: num(o, "side") ?? (str(o, "side") === "survive" ? 1 : str(o, "side") === "die" ? 2 : undefined),
        claimed: bool(o, "claimed", "paid"),
        payoutWei: big(o, "payoutWei", "payout"),
      };
    })
    .filter((b): b is PortfolioBet => !!b);
  const launches = listOf(r.data, "launches", "tokens", "created")
    .map((o) => address(o, "token", "address", "mint"))
    .filter((a): a is Address => !!a);
  return { ok: true, data: { bets, launches } };
}

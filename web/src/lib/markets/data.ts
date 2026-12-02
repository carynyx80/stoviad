/**
 * Market model shared by every app view. A market's id is its token (ERC20) address.
 * Source: the Stoxhome backend when NEXT_PUBLIC_API_URL is set (joins /markets with /tokens),
 * otherwise the contract itself (tokenCount / allTokens / getMarket) over the Elysium RPC.
 */
import { zeroAddress, type Address } from "viem";
import { stoviaAbi } from "@/lib/abi";
import { address, apiConfigured, apiGet, big, getStats as apiStats, isObj, listOf, num, str, ts, type Obj, type Stats } from "@/lib/api";
import { publicClient } from "@/lib/chain";
import { CONTRACT_LIVE, STOVIA_ADDRESS } from "@/lib/config";
import { mcapOf } from "@/lib/curve";

export type MarketStatus = "open" | "revealing" | "survived" | "died";

export type StoviaMarket = {
  token: Address;
  name: string;
  symbol: string;
  uri?: string;
  image?: string;
  creator?: Address;
  targetMcapWei: bigint | null;
  currentMcapWei: bigint | null;
  twapMcapWei: bigint | null;
  /** ms epoch */
  launchedAt: number | null;
  /** ms epoch */
  deadline: number | null;
  /** ms epoch */
  revealEnds: number | null;
  status: MarketStatus | string;
  commitments: number | null;
  revealed: number | null;
  poolWei: bigint | null;
  bondWei: bigint | null;
  survivePoolWei: bigint | null;
  diePoolWei: bigint | null;
  swept?: boolean;
  bondClaimed?: boolean;
  creatorFeesWei?: bigint | null;
  /** curve state when read from chain */
  virtualNative?: bigint;
  virtualTokens?: bigint;
  realTokens?: bigint;
  realNative?: bigint;
};

export class DataError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "DataError";
  }
}

/* ---------------- normalizers (backend) ---------------- */

const imageOf = (uri?: string) => (uri && /^(https?:\/\/|ipfs:\/\/)\S+\.(png|jpe?g|gif|webp|svg)(\?.*)?$/i.test(uri) ? uri : undefined);

function toMarket(o: Obj, tok?: Obj): StoviaMarket | null {
  const t = tok ?? {};
  const token = address(o, "token", "address", "mint", "id") ?? address(t, "token", "address", "mint");
  if (!token) return null;
  const st = isObj(o.settlement) ? (o.settlement as Obj) : null;
  const rv = isObj(o.revealed) ? (o.revealed as Obj) : null;
  let status = (str(o, "status") ?? str(t, "status") ?? "open").toLowerCase();
  if (status === "settled" || status === "live") status = st ? (st.survived ? "survived" : "died") : status === "live" ? "open" : status;
  const uri = str(o, "uri") ?? str(t, "uri");
  return {
    token,
    name: str(o, "name") ?? str(t, "name") ?? "Unnamed token",
    symbol: (str(o, "symbol", "ticker") ?? str(t, "symbol", "ticker") ?? "").toUpperCase(),
    uri,
    image: str(o, "image", "imageUrl") ?? str(t, "image", "imageUrl") ?? imageOf(uri),
    creator: address(o, "creator") ?? address(t, "creator"),
    targetMcapWei: big(o, "targetMcapWei", "targetMcap") ?? big(t, "targetMcapWei", "targetMcap"),
    currentMcapWei: big(o, "mcapWei", "currentMcapWei", "mcap") ?? big(t, "mcapWei", "currentMcapWei", "mcap"),
    twapMcapWei: (st && big(st, "twapMcapWei", "twapMcap")) ?? big(o, "twapMcapWei", "twapMcap"),
    launchedAt: ts(o.launchedAt ?? t.launchedAt ?? o.launchTs),
    deadline: ts(o.deadline ?? t.deadline),
    revealEnds: ts(o.revealEnd ?? o.revealEnds ?? t.revealEnd),
    status,
    commitments: num(o, "commitments", "commitCount") ?? null,
    revealed: num(o, "reveals", "revealCount") ?? (typeof o.revealed === "number" ? (o.revealed as number) : null),
    poolWei: big(o, "poolWei", "committedTotal", "pool"),
    bondWei: big(o, "bondWei", "bond") ?? big(t, "bondWei", "bond"),
    survivePoolWei: (rv && big(rv, "surviveWei", "survive")) ?? (st && big(st, "survivePoolWei", "survivePool")) ?? null,
    diePoolWei: (rv && big(rv, "dieWei", "die")) ?? (st && big(st, "diePoolWei", "diePool")) ?? null,
  };
}

/* ---------------- chain reads ---------------- */

type ChainMarket = Awaited<ReturnType<typeof readChainMarket>>;

async function readChainMarket(token: Address) {
  return publicClient().readContract({ address: STOVIA_ADDRESS, abi: stoviaAbi, functionName: "getMarket", args: [token] });
}

function fromChain(token: Address, m: ChainMarket, nowSec = Math.floor(Date.now() / 1000)): StoviaMarket | null {
  if (!m || m.creator === zeroAddress) return null;
  const statusN = Number(m.status);
  const deadline = Number(m.deadline);
  const status: MarketStatus = statusN === 1 ? "survived" : statusN === 2 ? "died" : nowSec >= deadline ? "revealing" : "open";
  return {
    token,
    name: m.name,
    symbol: m.symbol.toUpperCase(),
    uri: m.uri,
    image: imageOf(m.uri),
    creator: m.creator,
    targetMcapWei: m.targetMcap,
    currentMcapWei: mcapOf({ virtualNative: m.virtualNative, virtualTokens: m.virtualTokens }),
    twapMcapWei: statusN === 0 ? null : m.twapMcap,
    launchedAt: Number(m.launchTs) * 1000,
    deadline: deadline * 1000,
    revealEnds: Number(m.revealEnd) * 1000,
    status,
    commitments: Number(m.commitCount),
    revealed: Number(m.revealCount),
    poolWei: m.committedTotal,
    bondWei: m.bond,
    survivePoolWei: m.survivePool,
    diePoolWei: m.diePool,
    swept: m.swept,
    bondClaimed: m.bondClaimed,
    creatorFeesWei: m.creatorFeesAccrued,
    virtualNative: m.virtualNative,
    virtualTokens: m.virtualTokens,
    realTokens: m.realTokens,
    realNative: m.realNative,
  };
}

export async function getChainMarket(token: Address): Promise<StoviaMarket | null> {
  if (!CONTRACT_LIVE) return null;
  return fromChain(token, await readChainMarket(token));
}

async function chainMarkets(limit = 200): Promise<StoviaMarket[]> {
  const c = publicClient();
  const count = await c.readContract({ address: STOVIA_ADDRESS, abi: stoviaAbi, functionName: "tokenCount" });
  const n = Number(count);
  const offset = n > limit ? n - limit : 0;
  const tokens = await c.readContract({ address: STOVIA_ADDRESS, abi: stoviaAbi, functionName: "allTokens", args: [BigInt(offset), BigInt(limit)] });
  const rows = await Promise.all(tokens.map(async (t) => fromChain(t, await readChainMarket(t))));
  return rows.filter((m): m is StoviaMarket => !!m).reverse();
}

/* ---------------- public loaders ---------------- */

const noSource = () => new DataError("Markets will stream in once the Stoxhome indexer is connected or the contract is deployed on Elysium.");

export async function getMarkets(): Promise<StoviaMarket[]> {
  if (apiConfigured()) {
    const [mk, tk] = await Promise.all([apiGet<unknown>("/markets"), apiGet<unknown>("/tokens")]);
    if (mk.ok) {
      const tokens = new Map<string, Obj>();
      if (tk.ok) for (const t of listOf(tk.data, "tokens")) {
        const a = address(t, "token", "address", "mint");
        if (a) tokens.set(a.toLowerCase(), t);
      }
      const seen = new Set<string>();
      const out: StoviaMarket[] = [];
      for (const o of listOf(mk.data, "markets")) {
        const a = address(o, "token", "address", "mint", "id");
        const m = toMarket(o, a ? tokens.get(a.toLowerCase()) : undefined);
        if (m && !seen.has(m.token.toLowerCase())) {
          seen.add(m.token.toLowerCase());
          out.push(m);
        }
      }
      // Tokens the backend knows that have no market row yet.
      for (const [k, t] of tokens) if (!seen.has(k)) {
        const m = toMarket(t);
        if (m) out.push(m);
      }
      return out;
    }
    if (!CONTRACT_LIVE) throw new DataError("The Stoxhome indexer isn't answering right now.");
  }
  if (CONTRACT_LIVE) return chainMarkets();
  throw noSource();
}

/** One market; the chain is authoritative when the contract is live. */
export async function getMarket(token: Address): Promise<StoviaMarket> {
  if (CONTRACT_LIVE) {
    try {
      const m = await getChainMarket(token);
      if (m) return m;
    } catch {
      /* fall back to the indexer */
    }
  }
  if (apiConfigured()) {
    const r = await apiGet<unknown>(`/markets/${encodeURIComponent(token)}`);
    if (r.ok && isObj(r.data)) {
      const o = isObj(r.data.market) ? { ...r.data, ...(r.data.market as Obj) } : r.data;
      const t = await apiGet<unknown>(`/tokens/${encodeURIComponent(token)}`);
      const m = toMarket(o, t.ok && isObj(t.data) ? (t.data as Obj) : undefined);
      if (m) return m;
    }
  }
  if (!CONTRACT_LIVE && !apiConfigured()) throw noSource();
  throw new DataError("Market not found.", 404);
}

export async function getStats(): Promise<Stats> {
  const r = await apiStats();
  if (r.ok) return r.data;
  if (CONTRACT_LIVE) {
    const count = await publicClient().readContract({ address: STOVIA_ADDRESS, abi: stoviaAbi, functionName: "tokenCount" });
    return { tokens: Number(count) };
  }
  return {};
}

/* ---------------- phase helpers ---------------- */

export type Phase = "open" | "revealing" | "settling" | "survived" | "died";

/** Phase from status + clock (settled status is authoritative). */
export function marketPhase(m: Pick<StoviaMarket, "status" | "deadline" | "revealEnds">, now: number | null): Phase {
  if (m.status === "survived" || m.status === "died") return m.status;
  if (now != null && m.deadline != null && now >= m.deadline) return m.revealEnds != null && now >= m.revealEnds ? "settling" : "revealing";
  if (m.status === "revealing") return now != null && m.revealEnds != null && now >= m.revealEnds ? "settling" : "revealing";
  return "open";
}

/** Winning side once settled: 1 survives, 2 dies. */
export const winningSide = (status: string): 1 | 2 | null => (status === "survived" ? 1 : status === "died" ? 2 : null);

export const sameAddr = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

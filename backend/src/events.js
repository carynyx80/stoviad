// Stoxhome event decoding (viem) and projection into typed rows.
// Pure functions, no network: shared by the indexer, both stores, the seed script and tests.
import { decodeEventLog, getAddress } from 'viem';
import { stoviaAbi } from './abi.js';

/** Events the indexer stores, and the typed table each one feeds. */
export const INDEXED_EVENTS = Object.freeze({
  TokenLaunched: 'launches',
  Trade: 'trades',
  BetCommitted: 'bets',
  BetRevealed: 'bets',
  MarketSettled: 'settlements',
  Claimed: 'claims',
});

export const EVENT_ABI = stoviaAbi.filter((x) => x.type === 'event' && INDEXED_EVENTS[x.name]);

/** Claimed.kind values (IStovia). */
export const CLAIM_KINDS = Object.freeze({ 0: 'winnings', 1: 'refund', 2: 'bond', 3: 'creatorFees', 4: 'sweep', 5: 'treasuryWithdraw' });
export const SIDE_SURVIVE = 1;
export const SIDE_DIE = 2;
export const SIDES = Object.freeze({ [SIDE_SURVIVE]: 'survive', [SIDE_DIE]: 'die' });

/** JSON-safe copy of decoded args: bigint -> decimal string, addresses checksummed. */
function plainArgs(args) {
  const out = {};
  for (const [k, v] of Object.entries(args ?? {})) {
    if (typeof v === 'bigint') out[k] = v.toString();
    else if (typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v)) out[k] = getAddress(v);
    else out[k] = v;
  }
  return out;
}

const num = (v) => (v == null ? null : typeof v === 'bigint' ? Number(v) : typeof v === 'string' && v.startsWith('0x') ? Number(BigInt(v)) : Number(v));

/**
 * Decode one raw RPC log into a normalised event, or null if it is not one we index.
 * Result: { name, txHash, logIndex, blockNumber, blockHash, ts, args }
 */
export function decodeLog(log, ts = null) {
  if (!log?.topics?.length || log.removed) return null;
  let decoded;
  try {
    decoded = decodeEventLog({ abi: EVENT_ABI, data: log.data, topics: log.topics, strict: true });
  } catch {
    return null; // other event (admin/ownership) or a log we cannot decode
  }
  if (!INDEXED_EVENTS[decoded.eventName]) return null;
  return {
    name: decoded.eventName,
    txHash: String(log.transactionHash).toLowerCase(),
    logIndex: num(log.logIndex),
    blockNumber: num(log.blockNumber),
    blockHash: log.blockHash ? String(log.blockHash).toLowerCase() : null,
    ts: ts ?? num(log.blockTimestamp) ?? null,
    args: plainArgs(decoded.args),
  };
}

export const eventKey = (ev) => `${ev.txHash}:${ev.logIndex}`;

/** Convert a normalised event into { table, row } for the typed tables (shared by both stores). */
export function toTypedRow(ev) {
  const table = INDEXED_EVENTS[ev.name];
  if (!table) return null;
  const a = ev.args;
  const base = { tx_hash: ev.txHash, log_index: ev.logIndex, block_number: ev.blockNumber, ts: ev.ts ?? Math.floor(Date.now() / 1000) };
  switch (ev.name) {
    case 'TokenLaunched':
      return {
        table,
        row: {
          ...base, ts: ev.ts ?? Number(a.launchTs), token: a.token, creator: a.creator, name: a.name, symbol: a.symbol, uri: a.uri,
          target_mcap: a.targetMcap, launch_ts: Number(a.launchTs), deadline: Number(a.deadline), reveal_end: Number(a.revealEnd),
          bond: a.bond, platform_fee: a.platformFee,
        },
      };
    case 'Trade':
      return {
        table,
        row: {
          ...base, token: a.token, trader: a.trader, is_buy: !!a.isBuy, native_amount: a.nativeAmount, token_amount: a.tokenAmount,
          platform_fee: a.platformFee, creator_fee: a.creatorFee, virtual_native: a.virtualNative, virtual_tokens: a.virtualTokens, mcap: a.mcap,
        },
      };
    case 'BetCommitted':
      return { table, row: { ...base, kind: 'commit', token: a.token, bettor: a.bettor, commitment: String(a.commitment).toLowerCase(), side: null, amount: a.amount } };
    case 'BetRevealed':
      return { table, row: { ...base, kind: 'reveal', token: a.token, bettor: a.bettor, commitment: null, side: Number(a.side), amount: a.amount } };
    case 'MarketSettled':
      return {
        table,
        row: {
          ...base, token: a.token, survived: !!a.survived, twap_mcap: a.twapMcap, target_mcap: a.targetMcap,
          survive_pool: a.survivePool, die_pool: a.diePool, bonus_pool: a.bonusPool, unrevealed: a.unrevealed,
        },
      };
    case 'Claimed':
      return { table, row: { ...base, token: a.token, recipient: a.recipient, kind: Number(a.kind), amount: a.amount } };
    default:
      return null;
  }
}

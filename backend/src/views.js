// Read models computed from the typed event rows.
// PRIVACY: a bet's side is never exposed before its BetRevealed event is indexed. Stake amounts
// are public on-chain (msg.value) and are returned as-is.
import { formatEther } from 'viem';
import { SIDES, SIDE_SURVIVE, SIDE_DIE, CLAIM_KINDS } from './events.js';

const big = (v) => { try { return BigInt(v ?? 0); } catch { return 0n; } };
const hype = (wei) => Number(formatEther(big(wei)));
const iso = (ts) => (ts ? new Date(Number(ts) * 1000).toISOString() : null);
const str = (v) => (v == null ? null : String(v));
const byChain = (a, b) => a.block_number - b.block_number || a.log_index - b.log_index;

export const MARKET_STATUSES = Object.freeze(['open', 'revealing', 'settleable', 'survived', 'died']);

/**
 * Market status from the chain plus time:
 *   settled on-chain (MarketSettled)  -> 'survived' | 'died'
 *   now < deadline                    -> 'open'       (trading + sealed commits)
 *   deadline <= now < revealEnd       -> 'revealing'
 *   revealEnd <= now, not settled     -> 'settleable' (anyone may call settle())
 */
export function deriveStatus({ deadline, revealEnd, settlement }, now = Math.floor(Date.now() / 1000)) {
  if (settlement) return settlement.survived ? 'survived' : 'died';
  if (deadline == null || now < Number(deadline)) return 'open';
  if (revealEnd == null || now < Number(revealEnd)) return 'revealing';
  return 'settleable';
}

/** What claimWinnings would pay, from the settlement totals (mirrors Stoxhome._payout). */
export function computePayout(bet, settlement) {
  if (!settlement || !bet?.revealed) return { payoutWei: null, refund: false };
  const amount = big(bet.amount);
  const winSide = settlement.survived ? SIDE_SURVIVE : SIDE_DIE;
  const winPool = big(settlement.survived ? settlement.survive_pool : settlement.die_pool);
  const losePool = big(settlement.survived ? settlement.die_pool : settlement.survive_pool);
  if (winPool === 0n) return { payoutWei: amount.toString(), refund: true };
  if (bet.side !== winSide) return { payoutWei: '0', refund: false };
  return { payoutWei: (amount + (amount * (losePool + big(settlement.bonus_pool))) / winPool).toString(), refund: false };
}

export function buildViews(s, now = Math.floor(Date.now() / 1000)) {
  const settlementByToken = new Map();
  for (const st of [...s.settlements].sort(byChain)) settlementByToken.set(st.token, st);

  // ---- tokens (market id == token address)
  const tokens = new Map();
  for (const l of [...s.launches].sort(byChain)) {
    if (tokens.has(l.token)) continue;
    tokens.set(l.token, {
      l, _vol: 0n, trades: 0, buys: 0, sells: 0, _traders: new Set(), _last: null,
      _bets: new Map(), _pool: 0n, _commits: 0, _reveals: 0, _surv: 0n, _die: 0n,
    });
  }
  for (const t of [...s.trades].sort(byChain)) {
    const tok = tokens.get(t.token);
    if (!tok) continue;
    tok._vol += big(t.native_amount);
    tok.trades++;
    t.is_buy ? tok.buys++ : tok.sells++;
    tok._traders.add(t.trader);
    tok._last = t;
  }

  // ---- bets: one per (token, bettor) on-chain
  const betsByBettor = new Map();
  for (const b of [...s.bets].sort(byChain)) {
    const tok = tokens.get(b.token);
    if (!tok) continue;
    if (b.kind === 'commit') {
      if (tok._bets.has(b.bettor)) continue;
      const bet = { token: b.token, bettor: b.bettor, commitment: b.commitment, amount: str(b.amount), commit: b, revealed: false, side: null, reveal: null, claim: null };
      tok._bets.set(b.bettor, bet);
      tok._pool += big(b.amount);
      tok._commits++;
      if (!betsByBettor.has(b.bettor)) betsByBettor.set(b.bettor, []);
      betsByBettor.get(b.bettor).push(bet);
    } else {
      const bet = tok._bets.get(b.bettor);
      if (!bet || bet.revealed) continue;
      Object.assign(bet, { revealed: true, side: b.side, reveal: b });
      tok._reveals++;
      if (b.side === SIDE_SURVIVE) tok._surv += big(b.amount); else if (b.side === SIDE_DIE) tok._die += big(b.amount);
    }
  }
  const claimsByRecipient = new Map();
  for (const c of [...s.claims].sort(byChain)) {
    if (!claimsByRecipient.has(c.recipient)) claimsByRecipient.set(c.recipient, []);
    claimsByRecipient.get(c.recipient).push(c);
    if (c.kind === 0 || c.kind === 1) {
      const bet = tokens.get(c.token)?._bets.get(c.recipient);
      if (bet && !bet.claim) bet.claim = c;
    }
  }

  const statusOf = (tok) => deriveStatus({ deadline: tok.l.deadline, revealEnd: tok.l.reveal_end, settlement: settlementByToken.get(tok.l.token) }, now);

  const settlementView = (st) => (st ? {
    survived: st.survived, twapMcapWei: str(st.twap_mcap ?? '0'), targetMcapWei: str(st.target_mcap ?? '0'),
    survivePoolWei: str(st.survive_pool ?? '0'), diePoolWei: str(st.die_pool ?? '0'), bonusPoolWei: str(st.bonus_pool ?? '0'),
    unrevealedWei: str(st.unrevealed ?? '0'), settledAt: iso(st.ts), txHash: st.tx_hash, blockNumber: st.block_number,
  } : null);

  const betView = (bet, st) => {
    const { payoutWei, refund } = computePayout(bet, st);
    const out = {
      token: bet.token, bettor: bet.bettor, commitment: bet.commitment, amountWei: bet.amount, amountHype: hype(bet.amount),
      committedAt: iso(bet.commit.ts), commitTx: bet.commit.tx_hash, revealed: bet.revealed,
    };
    // Unrevealed bets carry no `side` field at all.
    if (bet.revealed) Object.assign(out, { side: SIDES[bet.side] ?? String(bet.side), revealedAt: iso(bet.reveal.ts), revealTx: bet.reveal.tx_hash });
    let outcome = 'pending';
    if (st) outcome = !bet.revealed ? 'unrevealed' : refund ? 'refund' : payoutWei !== '0' ? 'won' : 'lost';
    Object.assign(out, {
      outcome,
      claimed: !!bet.claim,
      claimedAt: bet.claim ? iso(bet.claim.ts) : null,
      claimTx: bet.claim?.tx_hash ?? null,
      payoutWei: bet.claim ? str(bet.claim.amount) : payoutWei,
      payoutSource: bet.claim ? 'claimed' : payoutWei != null ? 'computed' : null,
    });
    return out;
  };

  const tokenView = (tok) => {
    const l = tok.l;
    const st = settlementByToken.get(l.token);
    return {
      address: l.token, name: l.name, symbol: l.symbol, uri: l.uri, creator: l.creator,
      launchTx: l.tx_hash, launchBlock: l.block_number, launchedAt: iso(l.launch_ts ?? l.ts),
      deadline: iso(l.deadline), revealEnd: iso(l.reveal_end), deadlineTs: l.deadline ?? null, revealEndTs: l.reveal_end ?? null,
      bondWei: str(l.bond), targetMcapWei: str(l.target_mcap),
      mcapWei: str(tok._last?.mcap), virtualNativeWei: str(tok._last?.virtual_native), virtualTokensWei: str(tok._last?.virtual_tokens),
      volumeWei: String(tok._vol), volumeHype: hype(tok._vol), trades: tok.trades, buys: tok.buys, sells: tok.sells,
      uniqueTraders: tok._traders.size, lastTradeAt: tok._last ? iso(tok._last.ts) : null,
      status: st ? (st.survived ? 'survived' : 'died') : 'live',
      marketStatus: statusOf(tok),
    };
  };

  const marketView = (tok, withBets) => {
    const l = tok.l;
    const st = settlementByToken.get(l.token) || null;
    const out = {
      id: l.token, token: l.token, name: l.name, symbol: l.symbol, uri: l.uri, creator: l.creator,
      launchedAt: iso(l.launch_ts ?? l.ts), deadline: iso(l.deadline), revealEnd: iso(l.reveal_end),
      deadlineTs: l.deadline ?? null, revealEndTs: l.reveal_end ?? null,
      targetMcapWei: str(l.target_mcap), bondWei: str(l.bond), mcapWei: str(tok._last?.mcap),
      status: statusOf(tok),
      poolWei: String(tok._pool), poolHype: hype(tok._pool),
      commitments: tok._commits, reveals: tok._reveals,
      // Aggregate revealed totals only; unrevealed sides remain sealed.
      revealed: { surviveWei: String(tok._surv), dieWei: String(tok._die) },
      settlement: settlementView(st),
    };
    if (withBets) out.bets = [...tok._bets.values()].map((b) => betView(b, st));
    return out;
  };

  // ---- creators
  const creators = new Map();
  for (const tok of tokens.values()) {
    const addr = tok.l.creator;
    if (!creators.has(addr)) creators.set(addr, { address: addr, launches: 0, survived: 0, died: 0, live: 0, _vol: 0n, tokenAddresses: [] });
    const c = creators.get(addr);
    const st = settlementByToken.get(tok.l.token);
    c.launches++; c._vol += tok._vol; c.tokenAddresses.push(tok.l.token);
    c[st ? (st.survived ? 'survived' : 'died') : 'live']++;
  }
  const creatorView = (c) => {
    const settled = c.survived + c.died;
    return {
      address: c.address, launches: c.launches, survived: c.survived, died: c.died, live: c.live,
      survivalRate: settled ? c.survived / settled : null,
      volumeWei: String(c._vol), volumeHype: hype(c._vol), tokenAddresses: c.tokenAddresses,
    };
  };

  const ordered = [...tokens.values()].sort((a, b) => byChain(b.l, a.l));
  const tokenList = ordered.map(tokenView);
  const marketList = ordered.map((t) => marketView(t, false)).sort((a, b) => (b.deadlineTs ?? 0) - (a.deadlineTs ?? 0));
  const creatorList = [...creators.values()].map(creatorView)
    .sort((a, b) => b.survived - a.survived || (big(b.volumeWei) > big(a.volumeWei) ? 1 : big(b.volumeWei) < big(a.volumeWei) ? -1 : 0) || b.launches - a.launches);

  const totalVol = ordered.reduce((acc, t) => acc + t._vol, 0n);
  const betVol = ordered.reduce((acc, t) => acc + t._pool, 0n);
  const settledCount = settlementByToken.size;
  const survivedCount = [...settlementByToken.values()].filter((x) => x.survived).length;

  return {
    tokens: tokenList,
    token: (addr) => { const t = tokens.get(addr); return t ? tokenView(t) : null; },
    markets: marketList,
    market: (addr) => { const t = tokens.get(addr); return t ? marketView(t, true) : null; },
    creators: creatorList,
    creator: (addr) => {
      const c = creators.get(addr);
      if (!c) return null;
      return { ...creatorView(c), tokens: tokenList.filter((t) => t.creator === addr) };
    },
    portfolio: (addr) => {
      const bets = (betsByBettor.get(addr) ?? []).map((bet) => {
        const tok = tokens.get(bet.token);
        const st = settlementByToken.get(bet.token);
        return {
          ...betView(bet, st), name: tok.l.name, symbol: tok.l.symbol, marketStatus: statusOf(tok),
          deadline: iso(tok.l.deadline), revealEnd: iso(tok.l.reveal_end), deadlineTs: tok.l.deadline ?? null, revealEndTs: tok.l.reveal_end ?? null,
        };
      }).sort((a, b) => (b.deadlineTs ?? 0) - (a.deadlineTs ?? 0));
      const claims = (claimsByRecipient.get(addr) ?? []).map((c) => ({
        token: c.token, kind: CLAIM_KINDS[c.kind] ?? String(c.kind), amountWei: str(c.amount), amountHype: hype(c.amount),
        claimedAt: iso(c.ts), txHash: c.tx_hash,
      })).reverse();
      const staked = bets.reduce((acc, b) => acc + big(b.amountWei), 0n);
      const claimed = claims.reduce((acc, c) => acc + big(c.amountWei), 0n);
      // Tokens this address launched (the web portfolio lists them next to the bets).
      const launches = tokenList.filter((t) => t.creator === addr)
        .map((t) => ({ token: t.address, name: t.name, symbol: t.symbol, marketStatus: t.marketStatus, deadline: t.deadline }));
      return {
        address: addr, bets, claims, launches,
        totals: {
          bets: bets.length, launches: launches.length, stakedWei: String(staked), stakedHype: hype(staked), claimedWei: String(claimed), claimedHype: hype(claimed),
          toReveal: bets.filter((b) => !b.revealed && b.marketStatus === 'revealing').length,
          claimable: bets.filter((b) => !b.claimed && b.payoutWei && b.payoutWei !== '0').length,
        },
      };
    },
    stats: {
      tokens: tokens.size,
      markets: tokens.size,
      trades: s.trades.length,
      bets: ordered.reduce((acc, t) => acc + t._commits, 0),
      creators: creators.size,
      settledMarkets: settledCount,
      survivedMarkets: survivedCount,
      survivalRate: settledCount ? survivedCount / settledCount : null,
      tradeVolumeWei: String(totalVol), tradeVolumeHype: hype(totalVol),
      betVolumeWei: String(betVol), betVolumeHype: hype(betVol),
      claims: s.claims.length,
    },
  };
}

import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import type { Stovia } from "../typechain-types";
import { DAY, DIE, E18, HOUR, SURVIVE, commit, deployFixture, launch } from "./helpers";

/** Deterministic xorshift PRNG so the scenario is reproducible. */
function rng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 0x100000000;
  };
}

type BetInfo = { bettor: any; side: number; salt: string; reveal: boolean };

/**
 * Everything the contract still owes, computed only from public views:
 *   treasuryAccrued + sum(realNative + creatorFeesAccrued + unclaimed bond + bet obligations).
 */
async function obligations(stovia: Stovia, tokens: string[], bets: Record<string, BetInfo[]>) {
  let total = await stovia.treasuryAccrued();
  for (const t of tokens) {
    const m = await stovia.getMarket(t);
    total += m.realNative + m.creatorFeesAccrued;
    if (!m.bondClaimed) total += m.bond;
    if (m.status === 0n) {
      total += m.committedTotal;
      continue;
    }
    const winPool = m.status === 1n ? m.survivePool : m.diePool;
    for (const b of bets[t] ?? []) {
      const bet = await stovia.getBet(t, b.bettor.address);
      if (bet.revealed) {
        if (!bet.claimed) total += await stovia.payoutOf(t, b.bettor.address);
      } else if (!m.swept) {
        total += bet.amount;
      }
    }
    if (!m.swept && winPool === 0n) total += m.bonusPool;
  }
  return total;
}

async function checkSolvency(stovia: Stovia, tokens: string[], bets: Record<string, BetInfo[]>) {
  const bal = await ethers.provider.getBalance(await stovia.getAddress());
  const owed = await obligations(stovia, tokens, bets);
  expect(bal >= owed, `balance ${bal} < obligations ${owed}`).to.equal(true);
  // slack is only rounding dust
  expect(bal - owed < 10n ** 9n, `unexpected slack ${bal - owed}`).to.equal(true);
  return bal - owed;
}

describe("Stovia solvency invariant", function () {
  for (const seed of [7, 1337, 424242]) {
    it(`holds through a full random scenario (seed ${seed})`, async function () {
      const { stovia, creator, owner } = await loadFixture(deployFixture);
      const signers = (await ethers.getSigners()).slice(3, 18);
      const rand = rng(seed);
      const pick = <T>(a: T[]) => a[Math.floor(rand() * a.length)];
      const amt = (maxHype: number) => BigInt(Math.floor(rand() * maxHype * 1e6) + 1) * 10n ** 12n;

      await stovia.setFees(Math.floor(rand() * 300), Math.floor(rand() * 300));

      // three markets with different targets / durations
      const tokens: string[] = [];
      const targets = [40n * E18, 60n * E18, 200n * E18];
      for (let i = 0; i < 3; i++) {
        const { tokenAddr } = await launch(stovia, creator, {
          bond: amt(5),
          target: targets[i],
          duration: BigInt(2 + i) * HOUR,
        });
        tokens.push(tokenAddr);
      }
      const bets: Record<string, BetInfo[]> = {};
      const committed = new Set<string>();

      // trading + betting phase
      for (let step = 0; step < 60; step++) {
        const t = pick(tokens);
        const who = pick(signers);
        const r = rand();
        const m = await stovia.getMarket(t);
        const now = BigInt(await time.latest());
        if (r < 0.4) {
          await stovia.connect(who).buy(t, 0, { value: amt(15) });
        } else if (r < 0.65) {
          const token = await ethers.getContractAt("StoviaToken", t);
          const bal = await token.balanceOf(who.address);
          if (bal > 0n) {
            const portion = (bal * BigInt(Math.floor(rand() * 100) + 1)) / 100n;
            await stovia.connect(who).sell(t, portion, 0);
          }
        } else if (r < 0.9) {
          const key = `${t}-${who.address}`;
          if (!committed.has(key) && now + 5n < m.deadline) {
            const side = rand() < 0.5 ? SURVIVE : DIE;
            const s = await commit(stovia, t, who, side, amt(4), ethers.hexlify(ethers.randomBytes(32)));
            committed.add(key);
            (bets[t] ??= []).push({ bettor: who, side, salt: s, reveal: rand() < 0.8 });
          }
        } else {
          await stovia.poke(t);
        }
        if (step % 10 === 0) await checkSolvency(stovia, tokens, bets);
        await time.increase(Math.floor(rand() * 600) + 1);
      }

      // make one market's winning side empty-or-not by chance, then reveal phase
      const latestDeadline = (await Promise.all(tokens.map((t) => stovia.getMarket(t)))).reduce(
        (a, m) => (m.deadline > a ? m.deadline : a),
        0n,
      );
      if (latestDeadline > BigInt(await time.latest())) await time.increaseTo(latestDeadline);
      for (const t of tokens) {
        for (const b of bets[t] ?? []) {
          if (b.reveal) await stovia.connect(b.bettor).revealBet(t, b.side, b.salt);
        }
      }
      await checkSolvency(stovia, tokens, bets);

      // keep trading during the reveal window (post-deadline time does not count toward TWAP)
      for (let i = 0; i < 5; i++) await stovia.connect(pick(signers)).buy(pick(tokens), 0, { value: amt(3) });

      await time.increase(DAY);
      for (const t of tokens) {
        await stovia.settle(t);
        await checkSolvency(stovia, tokens, bets);
      }

      // every claim path, checking after each
      for (const t of tokens) {
        const m = await stovia.getMarket(t);
        let paid = 0n;
        for (const b of bets[t] ?? []) {
          const p = await stovia.payoutOf(t, b.bettor.address);
          if (p > 0n) {
            await stovia.connect(b.bettor).claimWinnings(t);
            paid += p;
          }
        }
        // payouts never exceed the revealed pools plus bonus
        expect(paid <= m.survivePool + m.diePool + m.bonusPool).to.equal(true);
        if (m.status === 1n) await stovia.connect(creator).claimBond(t);
        const unrevealed = m.committedTotal - m.revealedTotal;
        const winPool = m.status === 1n ? m.survivePool : m.diePool;
        if (unrevealed > 0n || (winPool === 0n && m.bonusPool > 0n)) await stovia.sweep(t);
        if (m.creatorFeesAccrued > 0n) await stovia.connect(creator).claimCreatorFees(t);
        await checkSolvency(stovia, tokens, bets);
      }
      if ((await stovia.treasuryAccrued()) > 0n) await stovia.connect(owner).withdrawTreasury();
      const dust = await checkSolvency(stovia, tokens, bets);

      // finally everyone sells everything back: the curve must always be able to pay
      for (const t of tokens) {
        const token = await ethers.getContractAt("StoviaToken", t);
        for (const s of signers) {
          const bal = await token.balanceOf(s.address);
          if (bal > 0n) await stovia.connect(s).sell(t, bal, 0);
        }
        const m = await stovia.getMarket(t);
        expect(m.realTokens).to.equal(await stovia.TOTAL_SUPPLY());
      }
      await checkSolvency(stovia, tokens, bets);
      expect(dust >= 0n).to.equal(true);
    });
  }
});

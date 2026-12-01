import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import {
  DAY,
  DIE,
  E18,
  HOUR,
  START_MCAP,
  SURVIVE,
  TOTAL_SUPPLY,
  V_NATIVE,
  V_TOKENS,
  bps,
  commit,
  commitment,
  deployFixture,
  launch,
  quoteBuy,
  quoteSell,
  salt,
  toReveal,
  toSettle,
} from "./helpers";

async function launchedFixture() {
  const f = await deployFixture();
  const l = await launch(f.stovia, f.creator);
  return { ...f, ...l };
}

describe("Stovia", function () {
  // ─────────────────────────────── deployment ───────────────────────────────
  describe("deployment", function () {
    it("sets constants and defaults from the interface", async function () {
      const { stovia, owner, treasury } = await loadFixture(deployFixture);
      expect(await stovia.TOTAL_SUPPLY()).to.equal(TOTAL_SUPPLY);
      expect(await stovia.REVEAL_WINDOW()).to.equal(DAY);
      expect(await stovia.MIN_DURATION()).to.equal(HOUR);
      expect(await stovia.MAX_DURATION()).to.equal(30n * DAY);
      expect(await stovia.MAX_FEE_BPS()).to.equal(500);
      expect(await stovia.SIDE_SURVIVE()).to.equal(1);
      expect(await stovia.SIDE_DIE()).to.equal(2);
      expect(await stovia.platformFeeBps()).to.equal(10);
      expect(await stovia.creatorFeeBps()).to.equal(10);
      expect(await stovia.initialVirtualNative()).to.equal(V_NATIVE);
      expect(await stovia.initialVirtualTokens()).to.equal(V_TOKENS);
      expect(await stovia.treasury()).to.equal(treasury.address);
      expect(await stovia.keeper()).to.equal(ethers.ZeroAddress);
      expect(await stovia.owner()).to.equal(owner.address);
      expect(await stovia.treasuryAccrued()).to.equal(0);
      expect(await stovia.tokenCount()).to.equal(0);
    });

    it("rejects a zero treasury", async function () {
      const F = await ethers.getContractFactory("Stovia");
      await expect(F.deploy(ethers.ZeroAddress)).to.be.revertedWithCustomError(F, "ZeroAddress");
    });
  });

  // ─────────────────────────────── launch ───────────────────────────────
  describe("launchToken", function () {
    it("deploys the token, records the market and accrues the bond fee", async function () {
      const { stovia, creator } = await loadFixture(deployFixture);
      const bond = 2n * E18;
      const target = 100n * E18;
      const { token, tokenAddr, ev, rc } = await launch(stovia, creator, { bond, target, duration: 2n * DAY });
      const ts = BigInt((await ethers.provider.getBlock(rc!.blockNumber))!.timestamp);
      const fee = bps(bond, 10n);

      expect(ev.args.creator).to.equal(creator.address);
      expect(ev.args.name).to.equal("Doge Survives");
      expect(ev.args.symbol).to.equal("DSRV");
      expect(ev.args.uri).to.equal("ipfs://x");
      expect(ev.args.targetMcap).to.equal(target);
      expect(ev.args.launchTs).to.equal(ts);
      expect(ev.args.deadline).to.equal(ts + 2n * DAY);
      expect(ev.args.revealEnd).to.equal(ts + 3n * DAY);
      expect(ev.args.bond).to.equal(bond - fee);
      expect(ev.args.platformFee).to.equal(fee);

      expect(await token.name()).to.equal("Doge Survives");
      expect(await token.symbol()).to.equal("DSRV");
      expect(await token.decimals()).to.equal(18);
      expect(await token.uri()).to.equal("ipfs://x");
      expect(await token.totalSupply()).to.equal(TOTAL_SUPPLY);
      expect(await token.balanceOf(await stovia.getAddress())).to.equal(TOTAL_SUPPLY);
      expect(await token.stovia()).to.equal(await stovia.getAddress());

      const m = await stovia.getMarket(tokenAddr);
      expect(m.creator).to.equal(creator.address);
      expect(m.status).to.equal(0);
      expect(m.virtualNative).to.equal(V_NATIVE);
      expect(m.virtualTokens).to.equal(V_TOKENS);
      expect(m.realNative).to.equal(0);
      expect(m.realTokens).to.equal(TOTAL_SUPPLY);
      expect(m.lastMcap).to.equal(START_MCAP);
      expect(m.lastTwapTs).to.equal(ts);
      expect(m.bond).to.equal(bond - fee);
      expect(await stovia.treasuryAccrued()).to.equal(fee);
      expect(await stovia.currentMcap(tokenAddr)).to.equal(START_MCAP);
      expect(await stovia.tokenCount()).to.equal(1);
      expect(await stovia.allTokens(0, 10)).to.deep.equal([tokenAddr]);
    });

    it("validates inputs", async function () {
      const { stovia, creator } = await loadFixture(deployFixture);
      const s = stovia.connect(creator);
      const ok = 50n * E18;
      await expect(s.launchToken("A", "A", "", ok, DAY)).to.be.revertedWithCustomError(stovia, "ZeroAmount");
      await expect(s.launchToken("A", "A", "", ok, HOUR - 1n, { value: E18 })).to.be.revertedWithCustomError(
        stovia,
        "InvalidDuration",
      );
      await expect(s.launchToken("A", "A", "", ok, 30n * DAY + 1n, { value: E18 })).to.be.revertedWithCustomError(
        stovia,
        "InvalidDuration",
      );
      await expect(s.launchToken("A", "A", "", START_MCAP, DAY, { value: E18 })).to.be.revertedWithCustomError(
        stovia,
        "TargetTooLow",
      );
      await expect(s.launchToken("", "A", "", ok, DAY, { value: E18 })).to.be.revertedWithCustomError(
        stovia,
        "InvalidName",
      );
      await expect(s.launchToken("x".repeat(33), "A", "", ok, DAY, { value: E18 })).to.be.revertedWithCustomError(
        stovia,
        "InvalidName",
      );
      await expect(s.launchToken("A", "", "", ok, DAY, { value: E18 })).to.be.revertedWithCustomError(
        stovia,
        "InvalidSymbol",
      );
      await expect(s.launchToken("A", "ABCDEFGHIJK", "", ok, DAY, { value: E18 })).to.be.revertedWithCustomError(
        stovia,
        "InvalidSymbol",
      );
      await expect(s.launchToken("A", "A", "u".repeat(201), ok, DAY, { value: E18 })).to.be.revertedWithCustomError(
        stovia,
        "UriTooLong",
      );
      // bond so small the net bond rounds... 1 wei bond, 10 bps fee rounds to 0, so net 1 wei is fine
      await expect(s.launchToken("A", "A", "", START_MCAP + 1n, HOUR, { value: 1n })).to.emit(
        stovia,
        "TokenLaunched",
      );
      await expect(s.launchToken("A", "A", "", ok, 30n * DAY, { value: E18 })).to.emit(stovia, "TokenLaunched");
    });

    it("paginates allTokens", async function () {
      const { stovia, creator } = await loadFixture(deployFixture);
      const addrs: string[] = [];
      for (let i = 0; i < 3; i++) addrs.push((await launch(stovia, creator)).tokenAddr);
      expect(await stovia.allTokens(0, 2)).to.deep.equal(addrs.slice(0, 2));
      expect(await stovia.allTokens(1, 100)).to.deep.equal(addrs.slice(1));
      expect(await stovia.allTokens(3, 1)).to.deep.equal([]);
      expect(await stovia.allTokens(0, 0)).to.deep.equal([]);
    });

    it("rejects unknown tokens everywhere", async function () {
      const { stovia, alice } = await loadFixture(deployFixture);
      const bad = alice.address;
      await expect(stovia.buy(bad, 0, { value: E18 })).to.be.revertedWithCustomError(stovia, "UnknownToken");
      await expect(stovia.sell(bad, 1, 0)).to.be.revertedWithCustomError(stovia, "UnknownToken");
      await expect(stovia.poke(bad)).to.be.revertedWithCustomError(stovia, "UnknownToken");
      await expect(stovia.commitBet(bad, salt(1), { value: 1 })).to.be.revertedWithCustomError(
        stovia,
        "UnknownToken",
      );
      await expect(stovia.settle(bad)).to.be.revertedWithCustomError(stovia, "UnknownToken");
      await expect(stovia.quoteBuy(bad, 1)).to.be.revertedWithCustomError(stovia, "UnknownToken");
      expect(await stovia.payoutOf(bad, bad)).to.equal(0);
    });
  });

  // ─────────────────────────────── trading ───────────────────────────────
  describe("buy / sell", function () {
    it("buy matches quoteBuy and the off-chain curve, accrues fees", async function () {
      const { stovia, token, tokenAddr, alice, creator } = await loadFixture(launchedFixture);
      const value = 5n * E18;
      const q = quoteBuy(V_NATIVE, V_TOKENS, value);
      const onchain = await stovia.quoteBuy(tokenAddr, value);
      expect(onchain.tokensOut).to.equal(q.tokensOut);
      expect(onchain.platformFee).to.equal(q.platformFee);
      expect(onchain.creatorFee).to.equal(q.creatorFee);

      const tAcc0 = await stovia.treasuryAccrued();
      const mcap = (q.newVN * TOTAL_SUPPLY) / q.newVT;
      await expect(stovia.connect(alice).buy(tokenAddr, q.tokensOut, { value }))
        .to.emit(stovia, "Trade")
        .withArgs(tokenAddr, alice.address, true, value, q.tokensOut, q.platformFee, q.creatorFee, q.newVN, q.newVT, mcap);
      expect(await token.balanceOf(alice.address)).to.equal(q.tokensOut);
      const m = await stovia.getMarket(tokenAddr);
      expect(m.realNative).to.equal(q.net);
      expect(m.realTokens).to.equal(TOTAL_SUPPLY - q.tokensOut);
      expect(m.virtualNative).to.equal(q.newVN);
      expect(m.virtualTokens).to.equal(q.newVT);
      expect(m.creatorFeesAccrued).to.equal(q.creatorFee);
      expect(m.lastMcap).to.equal(mcap);
      expect(await stovia.treasuryAccrued()).to.equal(tAcc0 + q.platformFee);
      // invariant k never decreases
      expect(q.newVN * q.newVT >= V_NATIVE * V_TOKENS).to.equal(true);
      void creator;
    });

    it("sell needs no approval and matches quoteSell", async function () {
      const { stovia, token, tokenAddr, alice } = await loadFixture(launchedFixture);
      await stovia.connect(alice).buy(tokenAddr, 0, { value: 10n * E18 });
      const bal = await token.balanceOf(alice.address);
      const half = bal / 2n;
      const m0 = await stovia.getMarket(tokenAddr);
      const q = quoteSell(m0.virtualNative, m0.virtualTokens, half);
      const onchain = await stovia.quoteSell(tokenAddr, half);
      expect(onchain.nativeOut).to.equal(q.nativeOut);
      expect(onchain.platformFee).to.equal(q.platformFee);
      expect(onchain.creatorFee).to.equal(q.creatorFee);
      expect(await token.allowance(alice.address, await stovia.getAddress())).to.equal(0);

      await expect(stovia.connect(alice).sell(tokenAddr, half, q.nativeOut)).to.changeEtherBalances(
        [alice, stovia],
        [q.nativeOut, -q.nativeOut],
      );
      const m1 = await stovia.getMarket(tokenAddr);
      expect(m1.realNative).to.equal(m0.realNative - q.gross);
      expect(m1.realTokens).to.equal(m0.realTokens + half);
      expect(m1.creatorFeesAccrued).to.equal(m0.creatorFeesAccrued + q.creatorFee);
      expect(await token.balanceOf(alice.address)).to.equal(bal - half);
    });

    it("round trip never returns more than paid", async function () {
      const { stovia, token, tokenAddr, alice } = await loadFixture(launchedFixture);
      const value = 3n * E18;
      await stovia.connect(alice).buy(tokenAddr, 0, { value });
      const bal = await token.balanceOf(alice.address);
      const [out] = await stovia.quoteSell(tokenAddr, bal);
      expect(out < value).to.equal(true);
      await stovia.connect(alice).sell(tokenAddr, bal, out);
      const m = await stovia.getMarket(tokenAddr);
      expect(m.realTokens).to.equal(TOTAL_SUPPLY);
      // all native that remains in the curve is rounding in the curve's favour
      expect(m.realNative >= 0n).to.equal(true);
      expect(m.virtualNative - m.realNative).to.equal(V_NATIVE);
    });

    it("enforces slippage, zero amounts and balances", async function () {
      const { stovia, token, tokenAddr, alice, bob } = await loadFixture(launchedFixture);
      const [out] = await stovia.quoteBuy(tokenAddr, E18);
      await expect(stovia.connect(alice).buy(tokenAddr, out + 1n, { value: E18 })).to.be.revertedWithCustomError(
        stovia,
        "SlippageExceeded",
      );
      await expect(stovia.connect(alice).buy(tokenAddr, 0)).to.be.revertedWithCustomError(stovia, "ZeroAmount");
      await stovia.connect(alice).buy(tokenAddr, out, { value: E18 });
      const [nOut] = await stovia.quoteSell(tokenAddr, out);
      await expect(stovia.connect(alice).sell(tokenAddr, out, nOut + 1n)).to.be.revertedWithCustomError(
        stovia,
        "SlippageExceeded",
      );
      await expect(stovia.connect(alice).sell(tokenAddr, 0, 0)).to.be.revertedWithCustomError(stovia, "ZeroAmount");
      // bob holds nothing: the pull fails in the token
      await expect(stovia.connect(bob).sell(tokenAddr, 1000n, 0)).to.be.reverted;
      // selling more than was bought from the curve exceeds the real reserve
      // alice now holds one wei less than `out`: the pull in the token reverts
      await token.connect(alice).transfer(bob.address, 1n);
      await expect(stovia.connect(alice).sell(tokenAddr, out, 0)).to.be.revertedWithCustomError(
        token,
        "ERC20InsufficientBalance",
      );
    });

    it("caps buys at the real token reserve", async function () {
      const { stovia, tokenAddr, alice } = await loadFixture(launchedFixture);
      // With vT0 = 1.073e27 and 1e27 real tokens, buying >= 1e27 tokens needs vN to reach
      // 30 * 1.073 / 0.073 ~ 441 HYPE net.
      await expect(stovia.connect(alice).buy(tokenAddr, 0, { value: 1000n * E18 })).to.be.revertedWithCustomError(
        stovia,
        "InsufficientLiquidity",
      );
      await stovia.connect(alice).buy(tokenAddr, 0, { value: 400n * E18 });
    });

    it("trading keeps working after the deadline and after settlement", async function () {
      const { stovia, tokenAddr, alice } = await loadFixture(launchedFixture);
      await toSettle(stovia, tokenAddr);
      await stovia.settle(tokenAddr);
      await stovia.connect(alice).buy(tokenAddr, 0, { value: E18 });
    });

    it("only Stovia can pull tokens", async function () {
      const { stovia, token, tokenAddr, alice, bob } = await loadFixture(launchedFixture);
      await stovia.connect(alice).buy(tokenAddr, 0, { value: E18 });
      await expect(token.connect(bob).pullFrom(alice.address, 1n)).to.be.revertedWithCustomError(token, "OnlyStovia");
    });
  });

  // ─────────────────────────────── creator fees ───────────────────────────────
  describe("creator fees", function () {
    it("accrue on buys and sells and only the creator can claim", async function () {
      const { stovia, token, tokenAddr, alice, creator, bob } = await loadFixture(launchedFixture);
      await stovia.connect(alice).buy(tokenAddr, 0, { value: 4n * E18 });
      const bal = await token.balanceOf(alice.address);
      await stovia.connect(alice).sell(tokenAddr, bal / 3n, 0);
      const fees = (await stovia.getMarket(tokenAddr)).creatorFeesAccrued;
      expect(fees > 0n).to.equal(true);
      await expect(stovia.connect(bob).claimCreatorFees(tokenAddr)).to.be.revertedWithCustomError(
        stovia,
        "Unauthorized",
      );
      await expect(stovia.connect(creator).claimCreatorFees(tokenAddr))
        .to.emit(stovia, "Claimed")
        .withArgs(tokenAddr, creator.address, 3, fees);
      expect((await stovia.getMarket(tokenAddr)).creatorFeesAccrued).to.equal(0);
      await expect(stovia.connect(creator).claimCreatorFees(tokenAddr)).to.be.revertedWithCustomError(
        stovia,
        "NothingToClaim",
      );
    });
  });

  // ─────────────────────────────── TWAP ───────────────────────────────
  describe("TWAP", function () {
    it("is the step-hold integral of mcap from launch to deadline", async function () {
      const { stovia, tokenAddr, alice } = await loadFixture(launchedFixture);
      const m0 = await stovia.getMarket(tokenAddr);
      const t0 = m0.launchTs;
      const dur = m0.deadline - t0;

      await time.setNextBlockTimestamp(t0 + 1000n);
      await stovia.connect(alice).buy(tokenAddr, 0, { value: 20n * E18 });
      const mcap1 = (await stovia.getMarket(tokenAddr)).lastMcap;
      let cum = START_MCAP * 1000n;
      expect((await stovia.getMarket(tokenAddr)).twapCumulative).to.equal(cum);
      expect((await stovia.getMarket(tokenAddr)).lastTwapTs).to.equal(t0 + 1000n);

      await time.setNextBlockTimestamp(t0 + 5000n);
      await stovia.poke(tokenAddr);
      cum += mcap1 * 4000n;
      expect((await stovia.getMarket(tokenAddr)).twapCumulative).to.equal(cum);

      // currentTwap holds the last mcap up to now
      await time.increaseTo(t0 + 10_000n);
      expect(await stovia.currentTwap(tokenAddr)).to.equal((cum + mcap1 * 5000n) / dur);

      // a trade after the deadline does not count
      await time.increaseTo(m0.deadline + 10n);
      const expected = (cum + mcap1 * (dur - 5000n)) / dur;
      expect(await stovia.currentTwap(tokenAddr)).to.equal(expected);
      await stovia.connect(alice).buy(tokenAddr, 0, { value: 50n * E18 });
      expect(await stovia.currentTwap(tokenAddr)).to.equal(expected);
      const m1 = await stovia.getMarket(tokenAddr);
      expect(m1.lastTwapTs).to.equal(m0.deadline);

      await toSettle(stovia, tokenAddr);
      await stovia.poke(tokenAddr);
      await stovia.settle(tokenAddr);
      const m2 = await stovia.getMarket(tokenAddr);
      expect(m2.twapMcap).to.equal(expected);
      expect(await stovia.currentTwap(tokenAddr)).to.equal(expected);
    });

    it("with no trades the TWAP equals the starting mcap", async function () {
      const { stovia, tokenAddr } = await loadFixture(launchedFixture);
      expect(await stovia.currentTwap(tokenAddr)).to.be.lessThan(START_MCAP);
      await toSettle(stovia, tokenAddr);
      expect(await stovia.currentTwap(tokenAddr)).to.equal(START_MCAP);
    });
  });

  // ─────────────────────────────── commit / reveal ───────────────────────────────
  describe("commit / reveal", function () {
    it("commitmentFor matches the client encoding", async function () {
      const { stovia, tokenAddr, alice } = await loadFixture(launchedFixture);
      const s = salt("x");
      expect(await stovia.commitmentFor(tokenAddr, alice.address, SURVIVE, s)).to.equal(
        commitment(tokenAddr, alice.address, SURVIVE, s),
      );
    });

    it("records a commit with a public stake", async function () {
      const { stovia, tokenAddr, alice } = await loadFixture(launchedFixture);
      const c = commitment(tokenAddr, alice.address, DIE, salt(1));
      await expect(stovia.connect(alice).commitBet(tokenAddr, c, { value: 2n * E18 }))
        .to.emit(stovia, "BetCommitted")
        .withArgs(tokenAddr, alice.address, c, 2n * E18);
      const b = await stovia.getBet(tokenAddr, alice.address);
      expect(b.commitment).to.equal(c);
      expect(b.amount).to.equal(2n * E18);
      expect(b.side).to.equal(0);
      expect(b.revealed).to.equal(false);
      const m = await stovia.getMarket(tokenAddr);
      expect(m.committedTotal).to.equal(2n * E18);
      expect(m.commitCount).to.equal(1);
    });

    it("rejects double commits, zero stakes, empty commitments and late commits", async function () {
      const { stovia, tokenAddr, alice, bob } = await loadFixture(launchedFixture);
      await commit(stovia, tokenAddr, alice, SURVIVE, E18);
      await expect(commit(stovia, tokenAddr, alice, DIE, E18)).to.be.revertedWithCustomError(
        stovia,
        "AlreadyCommitted",
      );
      await expect(
        stovia.connect(bob).commitBet(tokenAddr, commitment(tokenAddr, bob.address, 1, salt(2))),
      ).to.be.revertedWithCustomError(stovia, "ZeroAmount");
      await expect(stovia.connect(bob).commitBet(tokenAddr, ethers.ZeroHash, { value: 1 })).to.be.revertedWithCustomError(
        stovia,
        "InvalidCommitment",
      );
      await toReveal(stovia, tokenAddr);
      await expect(commit(stovia, tokenAddr, bob, DIE, E18)).to.be.revertedWithCustomError(stovia, "BettingClosed");
    });

    it("validates reveals", async function () {
      const { stovia, tokenAddr, alice, bob, carol } = await loadFixture(launchedFixture);
      const s = await commit(stovia, tokenAddr, alice, SURVIVE, E18);
      await commit(stovia, tokenAddr, bob, DIE, E18);

      await expect(stovia.connect(alice).revealBet(tokenAddr, SURVIVE, s)).to.be.revertedWithCustomError(
        stovia,
        "RevealNotStarted",
      );
      await toReveal(stovia, tokenAddr);
      await expect(stovia.connect(alice).revealBet(tokenAddr, SURVIVE, salt("wrong"))).to.be.revertedWithCustomError(
        stovia,
        "CommitmentMismatch",
      );
      await expect(stovia.connect(alice).revealBet(tokenAddr, DIE, s)).to.be.revertedWithCustomError(
        stovia,
        "CommitmentMismatch",
      );
      await expect(stovia.connect(alice).revealBet(tokenAddr, 3, s)).to.be.revertedWithCustomError(
        stovia,
        "InvalidSide",
      );
      await expect(stovia.connect(alice).revealBet(tokenAddr, 0, s)).to.be.revertedWithCustomError(
        stovia,
        "InvalidSide",
      );
      // someone else cannot use alice's (side, salt): the bettor is bound into the commitment
      await expect(stovia.connect(carol).revealBet(tokenAddr, SURVIVE, s)).to.be.revertedWithCustomError(
        stovia,
        "NoBet",
      );
      await expect(stovia.connect(bob).revealBet(tokenAddr, SURVIVE, s)).to.be.revertedWithCustomError(
        stovia,
        "CommitmentMismatch",
      );

      await expect(stovia.connect(alice).revealBet(tokenAddr, SURVIVE, s))
        .to.emit(stovia, "BetRevealed")
        .withArgs(tokenAddr, alice.address, SURVIVE, E18);
      await expect(stovia.connect(alice).revealBet(tokenAddr, SURVIVE, s)).to.be.revertedWithCustomError(
        stovia,
        "AlreadyRevealed",
      );
      const m = await stovia.getMarket(tokenAddr);
      expect(m.revealedTotal).to.equal(E18);
      expect(m.survivePool).to.equal(E18);
      expect(m.revealCount).to.equal(1);

      // late reveal
      await toSettle(stovia, tokenAddr);
      await expect(
        stovia.connect(bob).revealBet(tokenAddr, DIE, ethers.keccak256(ethers.toUtf8Bytes(`salt-${bob.address}-2`))),
      ).to.be.revertedWithCustomError(stovia, "RevealWindowClosed");
    });
  });

  // ─────────────────────────────── settle & payouts ───────────────────────────────
  describe("settle and claims", function () {
    it("cannot settle early or twice", async function () {
      const { stovia, tokenAddr } = await loadFixture(launchedFixture);
      await toReveal(stovia, tokenAddr);
      await expect(stovia.settle(tokenAddr)).to.be.revertedWithCustomError(stovia, "RevealWindowOpen");
      await toSettle(stovia, tokenAddr);
      await stovia.settle(tokenAddr);
      await expect(stovia.settle(tokenAddr)).to.be.revertedWithCustomError(stovia, "AlreadySettled");
      await expect(commit(stovia, tokenAddr, (await ethers.getSigners())[5], 1, 1n)).to.be.revertedWithCustomError(
        stovia,
        "MarketNotOpen",
      );
    });

    it("survived: SURVIVE revealers split the pot, creator reclaims bond, unrevealed is swept", async function () {
      const { stovia, tokenAddr, creator, alice, bob, carol, dave, eve } = await loadFixture(launchedFixture);
      // push mcap well above target 50 HYPE right after launch
      await stovia.connect(eve).buy(tokenAddr, 0, { value: 40n * E18 });
      const sa = await commit(stovia, tokenAddr, alice, SURVIVE, 3n * E18);
      const sb = await commit(stovia, tokenAddr, bob, SURVIVE, 1n * E18);
      const sc = await commit(stovia, tokenAddr, carol, DIE, 2n * E18);
      await commit(stovia, tokenAddr, dave, DIE, 5n * E18); // never revealed

      await expect(stovia.connect(alice).claimWinnings(tokenAddr)).to.be.revertedWithCustomError(stovia, "NotSettled");
      await expect(stovia.sweep(tokenAddr)).to.be.revertedWithCustomError(stovia, "NotSettled");

      await toReveal(stovia, tokenAddr);
      await stovia.connect(alice).revealBet(tokenAddr, SURVIVE, sa);
      await stovia.connect(bob).revealBet(tokenAddr, SURVIVE, sb);
      await stovia.connect(carol).revealBet(tokenAddr, DIE, sc);
      await toSettle(stovia, tokenAddr);

      const m0 = await stovia.getMarket(tokenAddr);
      const bond = m0.bond;
      const twap = await stovia.currentTwap(tokenAddr);
      await expect(stovia.settle(tokenAddr))
        .to.emit(stovia, "MarketSettled")
        .withArgs(tokenAddr, true, twap, 50n * E18, 4n * E18, 2n * E18, 0, 5n * E18);
      const m = await stovia.getMarket(tokenAddr);
      expect(m.status).to.equal(1);

      expect(await stovia.payoutOf(tokenAddr, alice.address)).to.equal(3n * E18 + (3n * E18 * 2n * E18) / (4n * E18));
      expect(await stovia.payoutOf(tokenAddr, bob.address)).to.equal(E18 + (E18 * 2n * E18) / (4n * E18));
      expect(await stovia.payoutOf(tokenAddr, carol.address)).to.equal(0);
      expect(await stovia.payoutOf(tokenAddr, dave.address)).to.equal(0);

      await expect(stovia.connect(alice).claimWinnings(tokenAddr)).to.changeEtherBalance(alice, 45n * E18 / 10n);
      await expect(stovia.connect(bob).claimWinnings(tokenAddr))
        .to.emit(stovia, "Claimed")
        .withArgs(tokenAddr, bob.address, 0, 15n * E18 / 10n);
      await expect(stovia.connect(alice).claimWinnings(tokenAddr)).to.be.revertedWithCustomError(
        stovia,
        "AlreadyClaimed",
      );
      await expect(stovia.connect(carol).claimWinnings(tokenAddr)).to.be.revertedWithCustomError(stovia, "LosingBet");
      await expect(stovia.connect(dave).claimWinnings(tokenAddr)).to.be.revertedWithCustomError(stovia, "NotRevealed");
      await expect(stovia.connect(eve).claimWinnings(tokenAddr)).to.be.revertedWithCustomError(stovia, "NoBet");

      // bond
      await expect(stovia.connect(alice).claimBond(tokenAddr)).to.be.revertedWithCustomError(stovia, "Unauthorized");
      await expect(stovia.connect(creator).claimBond(tokenAddr)).to.changeEtherBalance(creator, bond);
      await expect(stovia.connect(creator).claimBond(tokenAddr)).to.be.revertedWithCustomError(
        stovia,
        "AlreadyClaimed",
      );

      // sweep unrevealed into treasury accrual (permissionless)
      const acc0 = await stovia.treasuryAccrued();
      await expect(stovia.connect(eve).sweep(tokenAddr))
        .to.emit(stovia, "Claimed")
        .withArgs(tokenAddr, await stovia.treasury(), 4, 5n * E18);
      expect(await stovia.treasuryAccrued()).to.equal(acc0 + 5n * E18);
      await expect(stovia.sweep(tokenAddr)).to.be.revertedWithCustomError(stovia, "AlreadySwept");
    });

    it("died: bond joins the DIE pot; creator cannot claim it", async function () {
      const { stovia, tokenAddr, creator, alice, bob, carol } = await loadFixture(launchedFixture);
      const bond = (await stovia.getMarket(tokenAddr)).bond;
      const sa = await commit(stovia, tokenAddr, alice, DIE, 2n * E18);
      const sb = await commit(stovia, tokenAddr, bob, DIE, 1n * E18);
      const sc = await commit(stovia, tokenAddr, carol, SURVIVE, 3n * E18);
      await toReveal(stovia, tokenAddr);
      await stovia.connect(alice).revealBet(tokenAddr, DIE, sa);
      await stovia.connect(bob).revealBet(tokenAddr, DIE, sb);
      await stovia.connect(carol).revealBet(tokenAddr, SURVIVE, sc);
      await toSettle(stovia, tokenAddr);
      await expect(stovia.settle(tokenAddr))
        .to.emit(stovia, "MarketSettled")
        .withArgs(tokenAddr, false, START_MCAP, 50n * E18, 3n * E18, 3n * E18, bond, 0);
      const m = await stovia.getMarket(tokenAddr);
      expect(m.status).to.equal(2);
      expect(m.bonusPool).to.equal(bond);
      expect(m.bondClaimed).to.equal(true);

      const pot = 3n * E18 + bond;
      const pa = 2n * E18 + (2n * E18 * pot) / (3n * E18);
      const pb = E18 + (E18 * pot) / (3n * E18);
      expect(await stovia.payoutOf(tokenAddr, alice.address)).to.equal(pa);
      expect(await stovia.payoutOf(tokenAddr, bob.address)).to.equal(pb);
      expect(pa + pb <= 6n * E18 + bond).to.equal(true);
      await expect(stovia.connect(alice).claimWinnings(tokenAddr)).to.changeEtherBalance(alice, pa);
      await expect(stovia.connect(bob).claimWinnings(tokenAddr)).to.changeEtherBalance(bob, pb);
      await expect(stovia.connect(carol).claimWinnings(tokenAddr)).to.be.revertedWithCustomError(stovia, "LosingBet");
      await expect(stovia.connect(creator).claimBond(tokenAddr)).to.be.revertedWithCustomError(stovia, "NotSurvived");
      await expect(stovia.sweep(tokenAddr)).to.be.revertedWithCustomError(stovia, "NothingToClaim");
    });

    it("refunds revealed bettors when the winning side is empty; orphaned bonus is swept", async function () {
      const { stovia, tokenAddr, alice, bob, dave } = await loadFixture(launchedFixture);
      const bond = (await stovia.getMarket(tokenAddr)).bond;
      const sa = await commit(stovia, tokenAddr, alice, SURVIVE, 2n * E18);
      const sb = await commit(stovia, tokenAddr, bob, SURVIVE, E18);
      await commit(stovia, tokenAddr, dave, DIE, 7n * E18); // DIE bettor never reveals
      await toReveal(stovia, tokenAddr);
      await stovia.connect(alice).revealBet(tokenAddr, SURVIVE, sa);
      await stovia.connect(bob).revealBet(tokenAddr, SURVIVE, sb);
      await toSettle(stovia, tokenAddr);
      await stovia.settle(tokenAddr); // died (no trades), diePool == 0
      expect(await stovia.payoutOf(tokenAddr, alice.address)).to.equal(2n * E18);
      await expect(stovia.connect(alice).claimWinnings(tokenAddr))
        .to.emit(stovia, "Claimed")
        .withArgs(tokenAddr, alice.address, 1, 2n * E18);
      await expect(stovia.connect(bob).claimWinnings(tokenAddr)).to.changeEtherBalance(bob, E18);
      const acc0 = await stovia.treasuryAccrued();
      await stovia.sweep(tokenAddr);
      expect(await stovia.treasuryAccrued()).to.equal(acc0 + 7n * E18 + bond);
    });

    it("rounding never lets payouts exceed the pool", async function () {
      const { stovia, tokenAddr } = await loadFixture(launchedFixture);
      const signers = (await ethers.getSigners()).slice(2, 12);
      const winners = signers.slice(0, 7);
      const losers = signers.slice(7);
      const salts: Record<string, string> = {};
      for (const w of winners) salts[w.address] = await commit(stovia, tokenAddr, w, DIE, 3n);
      for (const l of losers) salts[l.address] = await commit(stovia, tokenAddr, l, SURVIVE, 1n);
      await toReveal(stovia, tokenAddr);
      for (const w of winners) await stovia.connect(w).revealBet(tokenAddr, DIE, salts[w.address]);
      for (const l of losers) await stovia.connect(l).revealBet(tokenAddr, SURVIVE, salts[l.address]);
      await toSettle(stovia, tokenAddr);
      await stovia.settle(tokenAddr);
      const m = await stovia.getMarket(tokenAddr);
      let sum = 0n;
      for (const w of winners) sum += await stovia.payoutOf(tokenAddr, w.address);
      expect(sum <= m.survivePool + m.diePool + m.bonusPool).to.equal(true);
      for (const w of winners) await stovia.connect(w).claimWinnings(tokenAddr);
    });
  });

  // ─────────────────────────────── admin ───────────────────────────────
  describe("admin", function () {
    it("only the owner can change config", async function () {
      const { stovia, alice } = await loadFixture(deployFixture);
      const s = stovia.connect(alice);
      await expect(s.setFees(1, 1)).to.be.revertedWithCustomError(stovia, "OwnableUnauthorizedAccount");
      await expect(s.setCurveParams(1, 1)).to.be.revertedWithCustomError(stovia, "OwnableUnauthorizedAccount");
      await expect(s.setTreasury(alice.address)).to.be.revertedWithCustomError(stovia, "OwnableUnauthorizedAccount");
      await expect(s.setKeeper(alice.address)).to.be.revertedWithCustomError(stovia, "OwnableUnauthorizedAccount");
      await expect(s.withdrawTreasury()).to.be.revertedWithCustomError(stovia, "OwnableUnauthorizedAccount");
    });

    it("setFees bounds and events", async function () {
      const { stovia } = await loadFixture(deployFixture);
      await expect(stovia.setFees(501, 0)).to.be.revertedWithCustomError(stovia, "FeeTooHigh");
      await expect(stovia.setFees(0, 501)).to.be.revertedWithCustomError(stovia, "FeeTooHigh");
      await expect(stovia.setFees(500, 250)).to.emit(stovia, "FeesUpdated").withArgs(500, 250);
      expect(await stovia.platformFeeBps()).to.equal(500);
      expect(await stovia.creatorFeeBps()).to.equal(250);
    });

    it("fees changes apply to trades and quotes", async function () {
      const { stovia, tokenAddr, alice } = await loadFixture(launchedFixture);
      await stovia.setFees(100, 200);
      const q = quoteBuy(V_NATIVE, V_TOKENS, E18, 100n, 200n);
      const r = await stovia.quoteBuy(tokenAddr, E18);
      expect(r.tokensOut).to.equal(q.tokensOut);
      expect(r.platformFee).to.equal(q.platformFee);
      expect(r.creatorFee).to.equal(q.creatorFee);
      await stovia.connect(alice).buy(tokenAddr, q.tokensOut, { value: E18 });
    });

    it("setCurveParams applies to future launches only", async function () {
      const { stovia, creator, tokenAddr } = await loadFixture(launchedFixture);
      await expect(stovia.setCurveParams(0, 1)).to.be.revertedWithCustomError(stovia, "InvalidCurveParams");
      await expect(stovia.setCurveParams(1, 0)).to.be.revertedWithCustomError(stovia, "InvalidCurveParams");
      await expect(stovia.setCurveParams(10n ** 36n + 1n, 1)).to.be.revertedWithCustomError(
        stovia,
        "InvalidCurveParams",
      );
      await expect(stovia.setCurveParams(10n * E18, 2_000_000_000n * E18))
        .to.emit(stovia, "CurveParamsUpdated")
        .withArgs(10n * E18, 2_000_000_000n * E18);
      expect((await stovia.getMarket(tokenAddr)).virtualNative).to.equal(V_NATIVE);
      const newStart = (10n * E18 * TOTAL_SUPPLY) / (2_000_000_000n * E18); // 5 HYPE
      await expect(
        stovia.connect(creator).launchToken("B", "B", "", newStart, DAY, { value: E18 }),
      ).to.be.revertedWithCustomError(stovia, "TargetTooLow");
      const { tokenAddr: t2 } = await launch(stovia, creator, { target: newStart + 1n });
      const m2 = await stovia.getMarket(t2);
      expect(m2.virtualNative).to.equal(10n * E18);
      expect(m2.lastMcap).to.equal(newStart);
    });

    it("treasury, keeper and withdrawals", async function () {
      const { stovia, treasury, alice, bob, tokenAddr } = await loadFixture(launchedFixture);
      await expect(stovia.setTreasury(ethers.ZeroAddress)).to.be.revertedWithCustomError(stovia, "ZeroAddress");
      await expect(stovia.setKeeper(bob.address)).to.emit(stovia, "KeeperUpdated").withArgs(bob.address);
      expect(await stovia.keeper()).to.equal(bob.address);

      await stovia.connect(alice).buy(tokenAddr, 0, { value: 10n * E18 });
      const acc = await stovia.treasuryAccrued();
      await expect(stovia.withdrawTreasury()).to.changeEtherBalance(treasury, acc);
      expect(await stovia.treasuryAccrued()).to.equal(0);
      await expect(stovia.withdrawTreasury()).to.be.revertedWithCustomError(stovia, "NothingToClaim");

      await expect(stovia.setTreasury(alice.address)).to.emit(stovia, "TreasuryUpdated").withArgs(alice.address);
      await stovia.connect(bob).buy(tokenAddr, 0, { value: E18 });
      const acc2 = await stovia.treasuryAccrued();
      await expect(stovia.withdrawTreasury())
        .to.emit(stovia, "Claimed")
        .withArgs(ethers.ZeroAddress, alice.address, 5, acc2);
    });

    it("renouncing ownership is disabled", async function () {
      const { stovia, alice } = await loadFixture(deployFixture);
      await expect(stovia.renounceOwnership()).to.be.revertedWithCustomError(stovia, "RenounceDisabled");
      await expect(stovia.connect(alice).renounceOwnership()).to.be.revertedWithCustomError(
        stovia,
        "OwnableUnauthorizedAccount",
      );
    });

    it("ownership transfer is two-step", async function () {
      const { stovia, owner, alice } = await loadFixture(deployFixture);
      await stovia.transferOwnership(alice.address);
      expect(await stovia.owner()).to.equal(owner.address);
      expect(await stovia.pendingOwner()).to.equal(alice.address);
      await stovia.connect(alice).acceptOwnership();
      expect(await stovia.owner()).to.equal(alice.address);
      await expect(stovia.setFees(1, 1)).to.be.revertedWithCustomError(stovia, "OwnableUnauthorizedAccount");
    });
  });

  // ─────────────────────────────── reentrancy ───────────────────────────────
  describe("reentrancy", function () {
    it("a reentrant receiver cannot double-claim", async function () {
      const { stovia, tokenAddr } = await loadFixture(launchedFixture);
      const Attacker = await ethers.getContractFactory("ReentrantBettor");
      const attacker = await Attacker.deploy(await stovia.getAddress(), tokenAddr);
      const s = salt("atk");
      await attacker.commit(DIE, s, { value: E18 });
      await toReveal(stovia, tokenAddr);
      await attacker.reveal(DIE, s);
      await toSettle(stovia, tokenAddr);
      await stovia.settle(tokenAddr);
      // refund path (only revealed bettor, on the winning side → wins the bonus)
      await expect(attacker.claim()).to.be.revertedWithCustomError(stovia, "TransferFailed");
      await attacker.setAttack(false);
      await attacker.claim();
      expect((await stovia.getBet(tokenAddr, await attacker.getAddress())).claimed).to.equal(true);
    });
  });
});

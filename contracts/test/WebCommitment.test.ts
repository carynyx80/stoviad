// End-to-end check that the web client's commitment (viem, web/src/lib/markets/crypto.ts) is
// byte-for-byte what the contract expects: commitmentFor() agrees, and a bet committed with the
// web-computed hash can be revealed on-chain.
import { expect } from "chai";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import { deployFixture, launch, toReveal, DIE, SURVIVE, E18 } from "./helpers";
// Imported straight from the web app so this test breaks if the client encoding drifts.
import { betCommitment, randomSalt } from "../../web/src/lib/markets/crypto";

async function launchedFixture() {
  const f = await deployFixture();
  const l = await launch(f.stovia, f.creator);
  return { ...f, ...l };
}

describe("web commitment (viem) <-> contract", function () {
  it("betCommitment equals commitmentFor for random salts and both sides", async function () {
    const { stovia, tokenAddr, alice, bob } = await loadFixture(launchedFixture);
    for (const who of [alice, bob]) {
      for (const side of [SURVIVE, DIE] as const) {
        for (let i = 0; i < 4; i++) {
          const salt = randomSalt();
          const web = betCommitment(tokenAddr as `0x${string}`, who.address as `0x${string}`, side, salt);
          expect(await stovia.commitmentFor(tokenAddr, who.address, side, salt)).to.equal(web);
        }
      }
    }
  });

  it("a bet committed with the web hash reveals on-chain", async function () {
    const { stovia, tokenAddr, alice } = await loadFixture(launchedFixture);
    const salt = randomSalt();
    const c = betCommitment(tokenAddr as `0x${string}`, alice.address as `0x${string}`, DIE, salt);
    await stovia.connect(alice).commitBet(tokenAddr, c, { value: E18 });
    await toReveal(stovia, tokenAddr);
    await expect(stovia.connect(alice).revealBet(tokenAddr, DIE, salt))
      .to.emit(stovia, "BetRevealed")
      .withArgs(tokenAddr, alice.address, DIE, E18);
  });
});

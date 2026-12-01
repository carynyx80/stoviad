import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import type { Stovia, StoviaToken } from "../typechain-types";

export const SURVIVE = 1;
export const DIE = 2;
export const HOUR = 3600n;
export const DAY = 86400n;
export const E18 = 10n ** 18n;
export const TOTAL_SUPPLY = 1_000_000_000n * E18;
export const V_NATIVE = 30n * E18;
export const V_TOKENS = 1_073_000_000n * E18;
export const START_MCAP = (V_NATIVE * TOTAL_SUPPLY) / V_TOKENS;

export async function deployFixture() {
  const [owner, treasury, creator, alice, bob, carol, dave, eve] = await ethers.getSigners();
  const Stovia = await ethers.getContractFactory("Stovia");
  const stovia = (await Stovia.deploy(treasury.address)) as unknown as Stovia;
  await stovia.waitForDeployment();
  return { stovia, owner, treasury, creator, alice, bob, carol, dave, eve };
}

export async function launch(
  stovia: Stovia,
  creator: any,
  opts: { bond?: bigint; target?: bigint; duration?: bigint; name?: string; symbol?: string; uri?: string } = {},
) {
  const bond = opts.bond ?? E18;
  const target = opts.target ?? 50n * E18;
  const duration = opts.duration ?? DAY;
  const tx = await stovia
    .connect(creator)
    .launchToken(opts.name ?? "Doge Survives", opts.symbol ?? "DSRV", opts.uri ?? "ipfs://x", target, duration, {
      value: bond,
    });
  const rc = await tx.wait();
  const ev = rc!.logs
    .map((l) => {
      try {
        return stovia.interface.parseLog(l);
      } catch {
        return null;
      }
    })
    .find((e) => e && e.name === "TokenLaunched")!;
  const tokenAddr = ev.args.token as string;
  const token = (await ethers.getContractAt("StoviaToken", tokenAddr)) as unknown as StoviaToken;
  return { token, tokenAddr, ev, rc };
}

export function salt(n: number | string): string {
  return ethers.keccak256(ethers.toUtf8Bytes(`salt-${n}`));
}

export function commitment(token: string, bettor: string, side: number, s: string): string {
  return ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(["address", "address", "uint8", "bytes32"], [token, bettor, side, s]),
  );
}

export async function commit(stovia: Stovia, token: string, who: any, side: number, amount: bigint, s?: string) {
  const sl = s ?? salt(`${who.address}-${side}`);
  await stovia.connect(who).commitBet(token, commitment(token, who.address, side, sl), { value: amount });
  return sl;
}

export async function toReveal(stovia: Stovia, token: string) {
  const m = await stovia.getMarket(token);
  await time.increaseTo(m.deadline);
}

export async function toSettle(stovia: Stovia, token: string) {
  const m = await stovia.getMarket(token);
  await time.increaseTo(m.revealEnd);
}

export const bps = (x: bigint, b: bigint) => (x * b) / 10_000n;
export const ceilDiv = (a: bigint, b: bigint) => (a === 0n ? 0n : (a - 1n) / b + 1n);

/** Off-chain mirror of the curve, for checking quotes. */
export function quoteBuy(vN: bigint, vT: bigint, value: bigint, pf = 10n, cf = 10n) {
  const platformFee = bps(value, pf);
  const creatorFee = bps(value, cf);
  const net = value - platformFee - creatorFee;
  const newVN = vN + net;
  const newVT = ceilDiv(vN * vT, newVN);
  return { tokensOut: vT - newVT, platformFee, creatorFee, newVN, newVT, net };
}

export function quoteSell(vN: bigint, vT: bigint, tokensIn: bigint, pf = 10n, cf = 10n) {
  const newVT = vT + tokensIn;
  const newVN = ceilDiv(vN * vT, newVT);
  const gross = vN - newVN;
  const platformFee = bps(gross, pf);
  const creatorFee = bps(gross, cf);
  return { nativeOut: gross - platformFee - creatorFee, gross, platformFee, creatorFee, newVN, newVT };
}

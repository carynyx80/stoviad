/**
 * Sealed-bet commitment (commit-reveal), matching IStovia.commitmentFor:
 *   keccak256(abi.encode(token, bettor, side, salt))  side: 1 SURVIVE, 2 DIE; salt: bytes32.
 * The side and salt stay in this browser until reveal. The stake amount is public (msg.value).
 */
import { encodeAbiParameters, isHex, keccak256, toHex, type Address, type Hex } from "viem";

export type Side = 1 | 2;
export const SIDE_LABEL: Record<Side, string> = { 1: "YES", 2: "NO" };

export function randomSalt(): Hex {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

export const isSalt = (s: string): s is Hex => isHex(s, { strict: true }) && s.length === 66;

/** Accepts "0x" + 64 hex or bare 64 hex; returns the normalized 0x form or null. */
export function normalizeSalt(input: string): Hex | null {
  const s = input.trim().toLowerCase();
  const withPrefix = (s.startsWith("0x") ? s : `0x${s}`) as string;
  return isSalt(withPrefix) ? (withPrefix as Hex) : null;
}

export function betCommitment(token: Address, bettor: Address, side: Side, salt: Hex): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint8" }, { type: "bytes32" }],
      [token, bettor, side, salt],
    ),
  );
}

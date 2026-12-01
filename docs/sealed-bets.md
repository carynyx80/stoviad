# Sealed bets on Elysium

Status: implemented in `contracts/contracts/Stovia.sol` against `contracts/contracts/interfaces/IStovia.sol`. Testnet only. Nothing has been audited.

## TL;DR

- A sealed bet is a **commit-reveal** bet. You lock your stake in the Stovia contract together with a hash of your side. Nobody can read the side until you reveal it after the deadline.
- **Private until reveal:** which side you took (SURVIVE or DIE).
- **Public from the start:** your address, the token, and the stake amount (it is `msg.value`).
- **Custody is on-chain.** The contract holds every stake, bond and curve balance. No operator, resolver or company wallet holds user funds.
- **Settlement is permissionless.** Anyone can call `settle(token)` once the reveal window closes. The Stovia keeper (`resolver/`) does this automatically, but it has no special rights.

## Lifecycle

Each market is keyed by its token's ERC20 address.

| Phase | When | What happens |
|---|---|---|
| Open | `launchTs` to `deadline` | Trading on the bonding curve. `commitBet(token, commitment)` with the stake as `msg.value`. One bet per wallet per market. |
| Revealing | `deadline` to `revealEnd` (24 h) | `revealBet(token, side, salt)`. The contract recomputes the commitment and adds your stake to the SURVIVE or DIE pool. |
| Settled | from `revealEnd` | `settle(token)` compares the TWAP market cap with the target. The market becomes Survived or Died. |
| Claims | after settle | Winners call `claimWinnings`. Survived: the creator calls `claimBond`. `sweep(token)` sends unrevealed stakes to the treasury. |

Payouts are pro rata within the winning side: your share of the winning pool times the whole pot (both revealed pools, plus the creator's bond on Died). If nobody revealed on the winning side, revealed bettors get their stake back. `payoutOf(token, bettor)` shows what `claimWinnings` would pay now.

## The commitment

```
commitment = keccak256(abi.encode(token, bettor, side, salt))
side: 1 = SURVIVE, 2 = DIE        salt: 32 random bytes
```

The web app builds it with viem:

```ts
const salt = toHex(crypto.getRandomValues(new Uint8Array(32)));
const commitment = keccak256(encodeAbiParameters(
  [{type:'address'},{type:'address'},{type:'uint8'},{type:'bytes32'}], [token, bettor, side, salt]));
```

Binding the token and the bettor into the hash means a commitment cannot be copied onto another market or by another wallet. The contract also exposes `commitmentFor(token, bettor, side, salt)` so clients can check their hash.

**Keep your salt.** The app stores `{token, side, salt, amount}` in the browser and offers a downloadable receipt. Without the salt you cannot reveal, and an unrevealed stake is swept to the treasury.

## What is private and what is public

| Data | Before reveal | After reveal |
|---|---|---|
| Bettor address | public | public |
| Token / market | public | public |
| Stake amount (HYPE, wei) | public | public |
| Side | **sealed** (only the hash is on-chain) | public |
| Running SURVIVE / DIE totals | not known to anyone | public |

The side is hidden, but the hash is only as strong as the salt. With a random 32-byte salt it cannot be brute-forced. Stake sizes and timing are visible, so a large bet placed right after news can still hint at a side. Stovia does not hide amounts on EVM.

## Trust model

- **The contract holds the funds.** Stakes, bonds, curve reserves and fee accruals all live in the Stovia contract. Fees accrue to the treasury and the creator and are withdrawn through explicit calls.
- **No trusted resolver.** `settle`, `poke` and `sweep` are permissionless. The keeper is a convenience that pays gas. If it stops, anyone can call these functions.
- **The owner (OZ `Ownable2Step`)** can change fees (capped at `MAX_FEE_BPS` = 5%), curve parameters for new launches, the treasury and the keeper address. The owner cannot move user stakes. Use a multisig for the owner before mainnet.

## Risks

- **TWAP manipulation.** The outcome uses a time-weighted market cap from launch to the deadline, computed from the bonding curve. Someone with enough HYPE can hold the price up or down for long enough to move the TWAP, especially in thin markets or short durations. `poke()` keeps the TWAP accruing in quiet markets, but it does not stop a well-funded actor.
- **You can miss the reveal window.** Reveals are only accepted between `deadline` and `revealEnd` (24 h). If you lose your salt or miss the window, your stake is not counted and is swept to the treasury.
- **Testnet only until audited.** The contract has not been audited. Do not use it with real value.
- **Elysium details are unverified.** The testnet chain id (99801) and RPC come from early Kinetiq material. The mainnet chain id is unconfirmed (Kinetiq's docs disagree), and finality, gas behaviour and explorer support have not been checked against a live network. All of them are configurable in `packages/config/stovia.json`.
- **Front-running of trades.** Curve trades are public transactions and can be sandwiched. Use the `minTokensOut` / `minNativeOut` slippage limits.

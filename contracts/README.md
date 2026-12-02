# Stovia contracts (Elysium)

Solidity contracts for Stovia on **Elysium**, Kinetiq's EVM L1 that settles to HyperEVM. Every amount is
in HYPE wei (18 decimals).

| File | What it is |
|---|---|
| `contracts/interfaces/IStovia.sol` | The shared interface: functions, events, structs. Web, backend and resolver code against it. |
| `contracts/Stovia.sol` | The single Stovia contract: launchpad, bonding curve, TWAP, sealed survival markets, custody. |
| `contracts/StoviaToken.sol` | Fixed-supply ERC20 (1e9 tokens, 18 decimals) deployed per launch. The supply is minted to Stovia, and Stovia can pull tokens from a seller, so `sell` needs no approval. Stores `uri`. |
| `contracts/test/ReentrantBettor.sol` | Test-only mock. |

## How it works

- **Launch**: `launchToken(name, symbol, uri, targetMcap, duration)` with `msg.value` = bond. The platform fee
  (`platformFeeBps` of the bond) goes to `treasuryAccrued`; the rest is the bond. `targetMcap` must exceed
  the starting mcap (`initialVirtualNative * TOTAL_SUPPLY / initialVirtualTokens`, about 27.96 HYPE by default).
  The duration is between 1 hour and 30 days.
- **Curve**: pump-style constant product on virtual reserves. Fees (platform and creator) are taken on the
  native side. Reserves round in the curve's favour. `quoteBuy` / `quoteSell` return exactly what a trade does.
- **TWAP**: step-hold integral of mcap from launch to the deadline, accrued on each trade and by `poke`.
  Time after the deadline never counts.
- **Bets (commit-reveal)**: `commitBet(token, keccak256(abi.encode(token, bettor, side, salt)))` with the stake as
  `msg.value`, one bet per address per market, before the deadline. The stake is public and the side is sealed.
  `revealBet(token, side, salt)` runs in `[deadline, deadline + 24h)`.
- **Settle**: anyone can call `settle(token)` at or after the reveal end. `twap >= targetMcap` means Survived.
  Survived: the creator calls `claimBond`, and SURVIVE revealers split the DIE pool. Died: the bond joins the DIE pot.
  Winners receive `stake + stake * (losingPool + bonus) / winningPool`, rounded down. If nobody revealed on
  the winning side, revealed bettors get their stakes back.
- **Sweep**: anyone can call `sweep(token)` after settlement. It moves unrevealed stakes, and an orphaned bonus,
  into `treasuryAccrued`. The owner's `withdrawTreasury()` sends the accrual to `treasury`.
- **Custody and solvency**: the contract holds every wei. Its balance always covers `treasuryAccrued` plus,
  per market, `realNative + creatorFeesAccrued + unclaimed bond + unpaid stakes and bonus`. Rounding dust
  stays in the contract.
- **Admin** (`Ownable2Step`): `setFees` (each ≤ 500 bps), `setCurveParams` (affects future launches only),
  `setTreasury`, `setKeeper`, `withdrawTreasury`. `renounceOwnership` is disabled. `keeper` is metadata only:
  `settle`, `poke` and `sweep` are permissionless.

## Commands

```bash
npm install
npx hardhat compile      # or: npm run compile
npx hardhat test         # or: npm test
npm run export-abi       # compiles, then writes the ABI files (below)
```

The compiler is solc 0.8.24 (optimizer on, `viaIR`, EVM target `paris`). The config uses the npm `solc`
package (solc-js), so compiling never has to download a compiler.

### ABI export

`npm run export-abi` writes the compiled `Stovia` ABI to:

- `packages/config/abi/Stovia.json`: a plain ABI array
- `web/src/lib/abi/stovia.ts`: `export const stoviaAbi = [...] as const`
- `backend/src/abi.js` and `resolver/src/abi.js`: `export const stoviaAbi = [...]`

Run it again after any contract change.

### Deploy

```bash
cp .env.example .env     # then fill in DEPLOYER_PRIVATE_KEY (never commit it)
TREASURY=0xYourTreasury npm run deploy:mainnet   # network elysium, chainId 99901
TREASURY=0xYourTreasury npm run deploy:mainnet   # network elysium, chainId 99901, needs ELYSIUM_RPC
```

| Env | Meaning |
|---|---|
| `DEPLOYER_PRIVATE_KEY` | Deployer key, used by both Elysium networks. |
| `TREASURY` | Treasury address. Defaults to the deployer. |
| `ELYSIUM_TESTNET_RPC` | Defaults to `https://testnet-rpc.elysium.kinetiq.xyz` (unverified). |
| `ELYSIUM_RPC` | Mainnet RPC. There is no default. |
| `ELYSIUM_TESTNET_CHAIN_ID` / `ELYSIUM_CHAIN_ID` | Override the chain ids (99801 / 99901). Mainnet RPC defaults to `https://rpc.elysium.kinetiq.xyz`. |
| `SKIP_CONFIG_WRITE=1` | Deploy without updating the config files. |

After deploying, the script writes `stoviaAddress` and `deployBlock` into `packages/config/stovia.json` and
`web/src/stovia.config.json`, keeping every other key. Running against the in-process `hardhat` network
never writes the files.

# Deploying Stovia to Elysium

Nothing has been deployed yet. The contract, web, backend and keeper build and test offline. None of them has run against a live Elysium network.

Network defaults live in `packages/config/stovia.json` (Elysium testnet, chain id 99801, gas token HYPE with 18 decimals). Every value can be overridden by env vars. The chain id and RPC are **UNVERIFIED**: check them against Kinetiq's official docs before you deploy (see the checklist at the end).

## Roles

| Role | What it is | Holds user funds? |
|---|---|---|
| Deployer | EVM key that sends the deploy tx and becomes contract `owner` (OZ `Ownable2Step`) | no |
| Treasury | Receives platform fees and swept unrevealed stakes via `withdrawTreasury()` / `sweep()`. Set it to the company wallet. | no (receives fees only) |
| Keeper | Hot wallet used by `resolver/` to pay gas for `poke`, `settle`, `sweep`. No special rights. | no |
| Stovia contract | Holds all stakes, bonds and curve reserves | **yes** |

## 1. Contracts (Hardhat, Elysium testnet)

```bash
cd contracts
npm ci
npm test                       # local Hardhat network, no RPC needed

export DEPLOYER_PRIVATE_KEY=0x...                                  # never commit it
export ELYSIUM_TESTNET_RPC=https://testnet-rpc.elysium.kinetiq.xyz # optional, this is the default
export TREASURY=0x...          # company EVM wallet; defaults to the deployer if unset
npm run deploy:testnet         # hardhat run scripts/deploy.ts --network elysiumTestnet
```

- Fund the deployer with testnet HYPE first.
- `ELYSIUM_TESTNET_CHAIN_ID` overrides the testnet chain id (default 99801). For mainnet use `ELYSIUM_RPC`, `ELYSIUM_CHAIN_ID` and `npm run deploy:mainnet`, only after the checklist below.
- The script writes `stoviaAddress` and `deployBlock` into `packages/config/stovia.json` and `web/src/stovia.config.json`. Set `SKIP_CONFIG_WRITE=1` to leave them untouched. Commit the updated config files.
- Set `companyWallet` in `packages/config/stovia.json` by hand to the company's EVM wallet. The deploy script does not write it.

Export the ABI after any contract change:

```bash
npm run export-abi
```

It compiles and writes the ABI to `packages/config/abi/Stovia.json`, `web/src/lib/abi/stovia.ts`, `backend/src/abi.js` and `resolver/src/abi.js`.

Optional owner calls after deploy: `setKeeper(<keeper address>)`, `setTreasury`, `setFees` (capped at 500 bps). Before mainnet, move ownership to a multisig with `transferOwnership` + `acceptOwnership`.

## 2. Web (Vercel)

Project root: `web/`. Environment variables:

| Var | Value |
|---|---|
| `NEXT_PUBLIC_STOVIA_ADDRESS` | deployed Stovia address (zero or unset shows the "contract not deployed yet" state) |
| `NEXT_PUBLIC_RPC_URL` | Elysium RPC URL |
| `NEXT_PUBLIC_CHAIN_ID` | `99801` for testnet |
| `NEXT_PUBLIC_API_URL` | public URL of the Railway backend |
| `NEXT_PUBLIC_WC_PROJECT_ID` | optional WalletConnect project id; injected / MetaMask wallets work without it |
| `NEXT_PUBLIC_EXPLORER_URL` | optional block explorer URL |

Unset values fall back to `web/src/stovia.config.json`.

## 3. Backend (Railway)

Service root: `backend/`. It indexes contract events and serves the API.

| Var | Value |
|---|---|
| `STOVIA_ADDRESS` | deployed Stovia address |
| `RPC_URL` | Elysium RPC URL |
| `CHAIN_ID` | `99801` (other ids are refused unless `ALLOW_ANY_CHAIN=1`) |
| `DEPLOY_BLOCK` | block the contract was deployed in (indexing starts here) |
| `COMPANY_WALLET` | company EVM wallet |
| `CORS_ORIGINS` | comma-separated web origins |
| `DATABASE_URL` | optional Postgres (Railway plugin); unset = in-memory store |
| `PORT`, `LOG_LEVEL`, `RATE_LIMIT_MAX` | optional; Railway sets `PORT` |

See `backend/.env.example` for the full list (polling, confirmations, block range).

## 4. Resolver / keeper (Railway)

Service root: `resolver/`. It calls `poke`, `settle` and `sweep`. These are permissionless, so the keeper only pays gas and holds no user funds.

| Var | Value |
|---|---|
| `STOVIA_ADDRESS` | deployed Stovia address (zero = keeper idles) |
| `RPC_URL` | Elysium RPC URL |
| `CHAIN_ID` | `99801` |
| `KEEPER_PRIVATE_KEY` | hot wallet with a little HYPE for gas; empty = dry-run (logs only). Never commit it. |
| `WORKER_INTERVAL_MS`, `POKE_ENABLED`, `POKE_INTERVAL_SECS` | optional tuning |
| `PORT`, `LOG_LEVEL` | optional |

See `resolver/.env.example`.

## Pre-launch checklist

- [ ] Verify the Elysium chain id and RPC (testnet and mainnet) against Kinetiq's official docs. The mainnet id 99901 is unconfirmed. Update `packages/config/stovia.json`, `contracts/hardhat.config.ts` env and the service `CHAIN_ID` allow-list if they differ.
- [ ] Get the contract audited. Until then, testnet only.
- [ ] Set `companyWallet` in `packages/config/stovia.json` and `TREASURY` at deploy to the company's EVM wallet.
- [ ] Deploy, commit the updated config files, and run `npm run export-abi`.
- [ ] Set the Vercel and Railway env vars above, and point `NEXT_PUBLIC_API_URL` at the backend.
- [ ] Fund the keeper wallet and call `setKeeper` if you want it recorded on-chain.
- [ ] Move contract ownership to a multisig.
- [ ] Set an explorer URL once Elysium has one.

## Risks

- The contract is unaudited. See `docs/sealed-bets.md` for TWAP manipulation, the reveal window and the trust model.
- The deployer key becomes `owner`. If it leaks, an attacker can change fees (up to 5%), the treasury and the keeper. It cannot move user stakes.
- Elysium network details (finality, gas, explorer) have not been checked against a live network.

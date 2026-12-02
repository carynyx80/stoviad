# Stovia keeper

On Elysium the **Stovia contract is the market engine**: it custodies bonds and stakes, runs the bonding curve, accrues the TWAP, settles markets and pays winners. This package is no longer the engine. It is an **optional keeper** that makes markets progress when nobody else touches them. It is a small Node 22 service that deploys as its own Railway service with root `resolver/`.

Market data, portfolios, creator stats and the activity feed are served by the indexer in [`../backend`](../backend). The web app talks to the contract directly for every user action.

## What it does

Every `WORKER_INTERVAL_MS` the keeper lists all markets (`tokenCount` / `allTokens`), reads each with `getMarket`, takes `now` from the latest block's timestamp, and decides at most one call per market:

| Call | When | Why |
|---|---|---|
| `poke(token)` | status `Open`, `now < deadline`, TWAP last accrued `>= POKE_INTERVAL_SECS` ago (by a trade, a poke, or the keeper's own pending poke). Off with `POKE_ENABLED=false`. | The TWAP is a step-hold integral, so it is correct without pokes. Pokes only refresh `lastTwapTs` / `lastMcap` in quiet markets so views stay current. Post-deadline time never counts. |
| `settle(token)` | status `Open` and `now >= revealEnd` | Fixes the outcome (`twap >= targetMcap` means Survived) so winners can claim. |
| `sweep(token)` | settled, not swept, and something to sweep: unrevealed stakes, or an orphaned bond when the winning side is empty | Moves unclaimable HYPE to the treasury accrual (the contract's `treasury`, not the keeper). |

`sweep` usually runs on the pass after `settle`. Each call is first simulated with `simulateContract`. If the simulation reverts (another keeper or a user got there first, for example), the market is skipped and retried next pass. Transactions go out one at a time, so the wallet keeps a single nonce stream.

The decision logic is the pure function `decideActions(market, now, opts)` in `src/keeper.js`, covered by `test/keeper.test.js`.

## Trust model

- **The keeper holds no user funds.** `KEEPER_PRIVATE_KEY` is a hot wallet that only pays gas. Fund it with a little HYPE and nothing more.
- **It has no special rights.** `poke`, `settle` and `sweep` are permissionless, so anyone can make the same calls from any wallet or block explorer. If this service is down, markets still settle as soon as anyone calls `settle`, and winners can always `claimWinnings` themselves. The contract's `keeper()` address is informational. The keeper never needs it to act.
- The key is read once at boot and deleted from `process.env`. Logs never include it.
- Without a key the service runs in **dry-run** mode: it simulates and logs what it would send, and sends nothing.

## HTTP

| Method | Path | Response |
|---|---|---|
| GET | `/health` | `{ok, chainId, stoviaAddress (null if not deployed), keeper (address or null), dryRun, lastRunAt, lastError}` |
| GET | `/queue` | Read-only plan computed from chain state (cached 5 s): `{deployed, now, items:[{token, symbol, action, reason}], lastResults}`. Returns 503 `rpc_unavailable` when the RPC can't be reached. |

## Configuration

See `.env.example`. Defaults come from `../packages/config/stovia.json` when the monorepo is present. Env vars always win.

| Var | Default | Notes |
|---|---|---|
| `CHAIN_ID` | shared config | Elysium mainnet 99901 |
| `RPC_URL` | shared config | Without it, the keeper idles |
| `STOVIA_ADDRESS` | shared config | The zero address means "not deployed": the keeper idles |
| `KEEPER_PRIVATE_KEY` | empty | Empty means dry-run |
| `WORKER_INTERVAL_MS` | 30000 | |
| `POKE_ENABLED` | true | |
| `POKE_INTERVAL_SECS` | 600 | |
| `PORT` / `LOG_LEVEL` | 8080 / info | |

The service boots even when the RPC is unreachable. Each failed pass is logged, shown as `lastError` in `/health`, and retried on the next interval.

## Run

```bash
npm install
npm test          # node:test, no network needed
npm start
```

`src/abi.js` is generated from the compiled contract (`cd ../contracts && npm run export-abi`). Do not edit it by hand.

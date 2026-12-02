# Stovia API

Backend API + log indexer for Stovia on **Elysium** (Kinetiq's EVM L1, settles to HyperEVM; gas
token HYPE, 18 decimals). Plain ESM JavaScript on Node 22 (no build step), Fastify 5, viem 2, zod, `pg`.

Custody is fully on-chain in the `Stovia` contract (`contracts/contracts/interfaces/IStovia.sol`):
the bonding curve, sealed commit-reveal bets and payouts all live there. This service only reads
the chain; it never holds funds or keys.

## Run

```bash
npm ci
npm start            # node src/index.js, listens on 0.0.0.0:$PORT (default 8080)
npm test             # node:test, no network
```

Boots with no database and no reachable RPC: the API serves from the store, and the indexer logs the
RPC error and retries with exponential backoff (up to 60s). With `STOVIA_ADDRESS` at the zero
address (not deployed yet) the indexer stays idle and lists are empty. `CHAIN_ID` must be 99901
(mainnet, default) or 99801 (testnet) unless `ALLOW_ANY_CHAIN=1`.

## Env

See `.env.example`: `PORT`, `CHAIN_ID`, `RPC_URL`, `STOVIA_ADDRESS`, `DEPLOY_BLOCK`,
`CONFIRMATIONS` (default 3), `POLL_MS` (4000), `MAX_BLOCK_RANGE` (2000), `REORG_DEPTH` (64),
`COMPANY_WALLET`, `EXPLORER_URL`, `CORS_ORIGINS` (+ any `https://*.vercel.app`), `DATABASE_URL`
(optional; `stv_*` tables auto-created on boot), `RATE_LIMIT_MAX`, `RPC_PROXY_RATE_MAX`,
`INDEXER_ENABLED`, `LOG_LEVEL`, `ALLOW_ANY_CHAIN`, `DEV_SEED`. Defaults mirror
`packages/config/stovia.json`.

## Endpoints

Addresses are 0x hex (any case in, checksummed out). Amounts are decimal **wei strings** (`*Wei`)
plus a float convenience in HYPE (`*Hype`). Times are ISO strings plus unix seconds (`*Ts`).

| Method | Path | Notes |
|---|---|---|
| GET | `/health` | `{ok, network, chainId, stoviaAddress, contractDeployed, db, version, indexedBlock, headBlock, indexer}` |
| GET | `/config` | chain (id, name, explorer, HYPE/18), `stoviaAddress`, `deployBlock`, `companyWallet`, fee bps, `rpcProxy` |
| GET | `/tokens`, `/tokens/:address` | list supports `?limit=&offset=`; detail adds `currentMcapWei`, `twapWei` |
| GET | `/markets`, `/markets/:address` | `?status=open\|revealing\|settleable\|survived\|died\|settled`; market id = token address; detail includes bets |
| GET | `/stats` | counts, volume, survival rate, indexer counters |
| GET | `/creators`, `/creators/:address` | leaderboard (survived, then volume) |
| GET | `/portfolio/:address` | a wallet's bets: commitment, amount, revealed side, outcome, payout, claimed; plus its claims and the tokens it launched (`launches`) |
| POST | `/rpc` | read-only JSON-RPC passthrough to `RPC_URL` (allowlisted `eth_*` reads; no `eth_sendRawTransaction`) |

Lists return `{items, total, limit, offset}`.

**Market status** is derived from chain data plus time: `open` before `deadline`, `revealing` until
`revealEnd`, `settleable` after `revealEnd` while unsettled (anyone may call `settle()`), then
`survived` / `died` once `MarketSettled` is indexed. Token objects keep `status: live|survived|died`
and add `marketStatus`.

**Privacy:** the stake amount of a bet is public on-chain; its side is sealed by the commitment.
The API never returns `side` for a bet whose `BetRevealed` has not been indexed (the field is absent).

`payoutWei` on a bet: the claimed amount once `Claimed` is indexed (`payoutSource: "claimed"`),
otherwise the contract's `payoutOf` when reachable (`"chain"`), otherwise computed from the
`MarketSettled` pools with the contract's formula (`"computed"`), or `null` before settlement.
`currentMcapWei` / `twapWei` come from the `currentMcap` / `currentTwap` views (cached 15s, best
effort; `null` when the RPC is unreachable).

## Indexer

`src/indexer.js` polls `eth_getLogs` for `STOVIA_ADDRESS` from `DEPLOY_BLOCK` in ranges of at most
`MAX_BLOCK_RANGE` blocks, only up to `head - CONFIRMATIONS`. Logs are decoded with viem
`decodeEventLog` against `src/abi.js` (`TokenLaunched`, `Trade`, `BetCommitted`, `BetRevealed`,
`MarketSettled`, `Claimed`; other events are ignored), stamped with the block timestamp, and stored
idempotently on `(txHash, logIndex)`. The cursor `{block, hash}` is saved in the same transaction as
the events. If the saved block hash no longer matches the chain, the last `REORG_DEPTH` blocks are
deleted and re-indexed.

Store: in-memory by default, Postgres when `DATABASE_URL` is set (tables `stv_events`,
`stv_launches`, `stv_trades`, `stv_bets`, `stv_settlements`, `stv_claims`, `stv_indexer_state`;
amounts `NUMERIC(78,0)`, addresses checksummed text).

## Local testing without a chain

`node scripts/fake-events.js` ABI-encodes a scenario (open, revealing, settleable and survived
markets) as real logs, decodes them and prints the resulting views. `DEV_SEED=1 npm start` seeds a
running server's in-memory store with the same events; with `DATABASE_URL`, `node
scripts/fake-events.js --write` inserts them into Postgres.

## Railway

Root directory `backend/`. `railway.json` uses Nixpacks (Node 22 via `nixpacks.toml`), start
`node src/index.js`, healthcheck `/health`. Set `CHAIN_ID`, `RPC_URL`, `STOVIA_ADDRESS` and
`DEPLOY_BLOCK`, and add the Postgres plugin (`DATABASE_URL`) to persist the index.

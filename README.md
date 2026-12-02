# Stoxhome

Bet on which tokens survive. Sealed survival markets on Elysium.

Every token launched on Stoxhome carries a survival market. Bettors commit a sealed SURVIVE or DIE side with a public HYPE stake, reveal after the deadline, and the market settles on the token's time-weighted market cap. Funds sit in the Stoxhome contract, not with an operator.

- `contracts/` Solidity contract (Hardhat): launchpad, built-in bonding curve, commit-reveal markets
- `web/` Next.js frontend (Vercel), wagmi + viem
- `backend/` API + indexer (Railway)
- `resolver/` keeper (Railway): pokes, settles and sweeps markets; holds no funds
- `packages/config` shared network config (`stovia.json`) and the exported ABI

Docs:

- [`docs/deploy.md`](docs/deploy.md) deploying to Elysium mainnet, Vercel and Railway
- [`docs/sealed-bets.md`](docs/sealed-bets.md) how sealed bets work and the trust model
- [`docs/elysium-port.md`](docs/elysium-port.md) the Elysium port spec shared by all packages

Status: Elysium mainnet, unaudited.

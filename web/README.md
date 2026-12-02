# Stoxhome web

Next.js 15 app for Stoxhome on **Elysium** (Kinetiq's EVM L1, settling to HyperEVM; gas token HYPE, 18 decimals).
Wallets connect through wagmi v2 + viem v2. Every write goes straight from the user's wallet to the `Stoxhome`
contract: no operator ever holds funds.

```bash
npm install
npm run dev        # http://localhost:3000
npx tsc --noEmit   # type-check
npm run build      # production build
```

## Configuration

Chain and contract settings live in `src/stovia.config.json` (mirrors `packages/config/stovia.json`). Nothing
chain-specific is hard-coded anywhere else. Env vars override the file:

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_STOVIA_ADDRESS` | Stoxhome contract address. Zero address (the default) = "contract not deployed yet": every transaction button shows a "launching soon" state and nothing is signed. |
| `NEXT_PUBLIC_CHAIN_ID` | Elysium chain id (default 99901, mainnet). |
| `NEXT_PUBLIC_RPC_URL` | Elysium JSON-RPC URL. |
| `NEXT_PUBLIC_EXPLORER_URL` | Block explorer base URL (optional; explorer links are hidden when empty). |
| `NEXT_PUBLIC_API_URL` | Stoxhome backend/indexer (`/tokens`, `/markets`, `/stats`, `/creators`, `/portfolio`). Optional: without it, markets are read from the contract over RPC. |
| `NEXT_PUBLIC_WC_PROJECT_ID` | WalletConnect project id. WalletConnect is offered only when this is set; injected wallets and MetaMask always work. |

## How it maps to the contract (`contracts/contracts/interfaces/IStovia.sol`)

- **Launch** (`/app/launch`): `launchToken(name, symbol, uri, targetMcap, duration)` with the bond as `msg.value`.
  The new token's address comes from the `TokenLaunched` event.
- **Trade** (`/app/token/[mint]`, where the param is the token address): `buy` / `sell` on the built-in bonding curve.
  Quotes come from `quoteBuy` / `quoteSell`; `src/lib/curve.ts` mirrors the spec formulas as a local fallback.
- **Sealed bets** (`/app/bets`): commit-reveal. The browser makes a random 32-byte salt and sends
  `commitBet(token, keccak256(abi.encode(token, bettor, side, salt)))` with the stake as `msg.value`. The stake amount
  is public and the side stays sealed. Side + salt are stored locally (`src/lib/markets/receipts.ts`) and can be
  downloaded as a JSON receipt. After the deadline, `revealBet(token, side, salt)` (from the receipt or a pasted salt);
  after settlement, `claimWinnings`.
- **Creator vault** (`/app/creator`): `claimCreatorFees`, `claimBond`.
- **Admin** (`/app/admin`, owner only): `setFees`, `setCurveParams`, `setTreasury`, `setKeeper`, `withdrawTreasury`, plus a
  keeper queue with permissionless `settle` / `sweep` buttons.

The ABI is imported from `src/lib/abi` (re-exports the generated `src/lib/abi/stovia.ts`).

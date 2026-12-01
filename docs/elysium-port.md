# Stovia on Elysium: port spec (shared by all workstreams)

Stovia moves from Solana to **Elysium**, Kinetiq's EVM L1 that settles to HyperEVM. Its gas token is **HYPE** (18 decimals).

## Network (all values configurable; never hard-code outside the config files)
| | Testnet (default) | Mainnet |
|---|---|---|
| chainId | 99801 | 99901 (UNVERIFIED, Kinetiq docs disagree) |
| RPC | https://testnet-rpc.elysium.kinetiq.xyz (UNVERIFIED) | TBD |
| Native | HYPE, 18 decimals | HYPE |
| Explorer | TBD (configurable, may be empty) | TBD |

Config lives in `packages/config/stovia.json` and is mirrored into `web/src/stovia.config.json`. Shape:
```json
{
  "name": "Stovia",
  "chain": { "id": 99801, "name": "Elysium Testnet", "rpcUrl": "https://testnet-rpc.elysium.kinetiq.xyz",
             "explorerUrl": "", "nativeSymbol": "HYPE", "nativeDecimals": 18 },
  "stoviaAddress": "0x0000000000000000000000000000000000000000",
  "deployBlock": 0,
  "companyWallet": "0x0000000000000000000000000000000000000000",
  "platformFeeBps": 10,
  "creatorFeeBps": 10,
  "domain": "www.stovia.xyz"
}
```
The zero `stoviaAddress` means "not deployed". UIs show a "contract not deployed yet" state, the same as today's `PROGRAM_LIVE = false`. Env overrides: `NEXT_PUBLIC_STOVIA_ADDRESS`, `NEXT_PUBLIC_RPC_URL`, `NEXT_PUBLIC_CHAIN_ID` (web) and `STOVIA_ADDRESS`, `RPC_URL`, `CHAIN_ID`, `DEPLOY_BLOCK` (services).

## Contract
A single contract, `Stovia` (`contracts/contracts/Stovia.sol`), implements `contracts/contracts/interfaces/IStovia.sol`. That file is the source of truth. A token's market id is its ERC20 address. The ABI is exported as JSON to:
- `packages/config/abi/Stovia.json` (plain ABI array)
- `web/src/lib/abi/stovia.ts` (`export const stoviaAbi = [...] as const` for viem type inference)
- `backend/src/abi.js` and `resolver/src/abi.js` (`export const stoviaAbi = [...]`)

Until the contracts workstream finishes, other workstreams hand-write the ABI from `IStovia.sol` with viem's `parseAbi` (human-readable). They must match the interface exactly.

## What goes away
- Helius Privacy Rings (`packages/rings`, the vault page, the shielded stakes, `@heliuslabs/spr`). On EVM, privacy comes from **commit-reveal**: the bet side stays sealed until the deadline, and stake amounts are public. Custody is on-chain in the contract, and no operator holds the funds.
- Meteora DBC (replaced by the built-in bonding curve), the Anchor program, the Rust tests and the Solana wallet adapters.
- "Powered by Helius Privacy Rings" branding, which becomes "Built on Elysium".

## Stack
- web: wagmi v2 + viem v2 + @tanstack/react-query, injected/MetaMask connectors (plus WalletConnect when `NEXT_PUBLIC_WC_PROJECT_ID` is set).
- backend / resolver: viem v2 (`createPublicClient`, `getLogs`/`watchContractEvent` polling). Addresses are 0x hex, checksummed with `getAddress`.
- contracts: Hardhat + OpenZeppelin v5, Solidity 0.8.24.

## Bet commitment (client side)
```ts
const salt = toHex(crypto.getRandomValues(new Uint8Array(32)));
const commitment = keccak256(encodeAbiParameters(
  [{type:'address'},{type:'address'},{type:'uint8'},{type:'bytes32'}], [token, bettor, side, salt]));
```
Store `{token, side, salt, amount}` locally (as the existing receipts.ts does) so the user can reveal later. Also offer a downloadable receipt.

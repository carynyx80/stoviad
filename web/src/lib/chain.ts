/**
 * Read-only viem client for the Elysium RPC (outside React). Components that already live
 * under the wagmi provider can use wagmi hooks instead; both point at the same chain config.
 */
import { createPublicClient, http, type PublicClient } from "viem";
import { elysium, RPC_URL } from "./config";

let client: PublicClient | null = null;

export function publicClient(): PublicClient {
  if (!client) client = createPublicClient({ chain: elysium, transport: http(RPC_URL, { timeout: 12_000 }) }) as PublicClient;
  return client;
}

"use client";

import { useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createConfig, http, WagmiProvider, type CreateConnectorFn } from "wagmi";
import { injected, metaMask, walletConnect } from "wagmi/connectors";
import { elysium, RPC_URL, STOVIA } from "@/lib/config";
import { ConnectModalProvider } from "./ConnectModal";

import "./wallet-theme.css";

const WC_PROJECT_ID = process.env.NEXT_PUBLIC_WC_PROJECT_ID?.trim() || "";

function connectors(): CreateConnectorFn[] {
  const list: CreateConnectorFn[] = [
    injected({ shimDisconnect: true }),
    metaMask({ dappMetadata: { name: STOVIA.name, url: `https://${STOVIA.domain}` } }),
  ];
  if (WC_PROJECT_ID) {
    list.push(
      walletConnect({
        projectId: WC_PROJECT_ID,
        showQrModal: true,
        metadata: { name: STOVIA.name, description: "Sealed survival markets on Elysium", url: `https://${STOVIA.domain}`, icons: [`https://${STOVIA.domain}/stoxhome-mark.svg`] },
      }),
    );
  }
  return list;
}

/** Stoxhome runs on one chain (Elysium, from config/env). There is intentionally no network picker. */
export const wagmiConfig = createConfig({
  chains: [elysium],
  connectors: connectors(),
  transports: { [elysium.id]: http(RPC_URL) },
  ssr: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}

export function Web3Provider({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } }));
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <ConnectModalProvider>{children}</ConnectModalProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}

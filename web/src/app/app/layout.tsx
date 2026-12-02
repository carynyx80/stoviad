import type { Metadata } from "next";
import { Web3Provider } from "@/components/wallet/Web3Provider";
import { ConnectBar } from "@/components/wallet/ConnectBar";

export const metadata: Metadata = {
  title: "Stoxhome App — launch, bet, survive",
  description: "Launch memecoins with sealed survival markets on Elysium. Paid in HYPE, settled on-chain.",
};

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Web3Provider>
      <div className="min-h-[100dvh] overflow-x-hidden pb-16">{children}</div>
      <ConnectBar />
    </Web3Provider>
  );
}

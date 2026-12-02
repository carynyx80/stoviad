import type { Metadata } from "next";
import { Bricolage_Grotesque, Instrument_Serif, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import ElysiumBar from "@/components/brand/ElysiumBar";

const display = Bricolage_Grotesque({ variable: "--font-display", subsets: ["latin"] });
const serif = Instrument_Serif({ variable: "--font-serif", subsets: ["latin"], weight: "400", style: ["normal", "italic"] });
const mono = JetBrains_Mono({ variable: "--font-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Stoxhome — sealed survival markets on Elysium",
  description: "The Elysium launchpad where every token carries a sealed survival market. Stakes held by the contract, sides sealed by commit-reveal, settled on-chain.",
  metadataBase: new URL("https://www.stoxhome.xyz"),
  twitter: { card: "summary_large_image", site: "@stoxhomedot", creator: "@stoxhomedot" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`${display.variable} ${serif.variable} ${mono.variable} antialiased bg-ink text-bone`}>
        <ElysiumBar />
        {children}
      </body>
    </html>
  );
}

import { SectionShell } from "@/components/app/SectionShell";
import { MarketsList } from "@/components/app/MarketsList";

export const metadata = { title: "Live markets — Stoxhome" };

export default function MarketsPage() {
  return (
    <SectionShell k="markets">
      <MarketsList />
    </SectionShell>
  );
}

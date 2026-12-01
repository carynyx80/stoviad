// Site-wide top strip: "Built on Elysium". Server component, no JS.
import config from "@/stovia.config.json";

export default function ElysiumBar() {
  return (
    <div
      aria-label="Built on Elysium"
      className="relative z-[60] flex h-8 items-center justify-center gap-3 overflow-hidden border-b border-blood/60 bg-[linear-gradient(90deg,#3a0405_0%,#8e0b0b_50%,#3a0405_100%)] px-4 font-mono text-[10px] uppercase tracking-[0.28em] text-bone sm:text-[11px]"
    >
      <span aria-hidden className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-gold opacity-60 motion-reduce:animate-none" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-gold" />
      </span>
      <span className="whitespace-nowrap">
        Built on <span className="font-semibold text-gold">Elysium</span>
      </span>
      <span aria-hidden className="hidden text-bone/50 sm:inline">·</span>
      <span className="hidden whitespace-nowrap text-bone/70 sm:inline">
        sides sealed on-chain &middot; {config.chain.name}
      </span>
    </div>
  );
}

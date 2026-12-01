// "Built on Elysium" badge. Elysium is Kinetiq's EVM L1 that settles to HyperEVM.
// Server-safe, no JS. Chain name comes from config, never hard-coded.
import config from "@/stovia.config.json";

export function ElysiumIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      <path d="M12 2.5 20.5 7.25v9.5L12 21.5 3.5 16.75v-9.5Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M12 8.2 15.6 12 12 15.8 8.4 12Z" fill="currentColor" />
    </svg>
  );
}

export function BuiltOnElysium({ size = "md", className = "" }: { size?: "sm" | "md"; className?: string }) {
  const title = `Built on Elysium (${config.chain.name}), settling to HyperEVM`;
  if (size === "sm") {
    return (
      <span title={title} className={`inline-flex items-center gap-2 text-bone-dim ${className}`}>
        <ElysiumIcon className="h-3 w-3 text-blood-hot" />
        BUILT ON <span className="text-blood-hot">ELYSIUM</span>
      </span>
    );
  }
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-2.5 rounded-full border border-blood-hot/50 bg-blood/15 py-1.5 pl-2 pr-3.5 font-mono text-[10px] uppercase tracking-[0.22em] text-bone sm:text-[11px] ${className}`}
    >
      <span className="grid h-5 w-5 place-items-center rounded-full bg-blood text-bone">
        <ElysiumIcon className="h-3 w-3" />
      </span>
      <span>
        Built on <span className="font-semibold text-blood-hot">Elysium</span>
      </span>
      <span aria-hidden className="text-bone/40">·</span>
      <span className="text-bone-dim">{config.chain.nativeSymbol}</span>
    </span>
  );
}

export default BuiltOnElysium;

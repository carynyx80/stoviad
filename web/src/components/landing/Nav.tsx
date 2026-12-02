import { StoviaLogo } from "@/components/brand/StoviaLogo";
import Link from "next/link";
import config from "@/stovia.config.json";

export const X_URL = `https://x.com/${config.twitter}`;

export function XIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

export function Logo({ className = "" }: { className?: string }) {
  return <StoviaLogo className={className} />;
}

export default function Nav() {
  return (
    <header className="sticky top-0 z-40 border-b border-line/80 bg-ink/75 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between px-5 sm:px-8 lg:px-12">
        <Link href="/" aria-label="Stoxhome home">
          <Logo />
        </Link>
        <nav className="hidden md:flex items-center gap-8 font-mono text-[11px] tracking-[0.25em] text-bone-dim">
          <a href="#how" className="hover:text-gold transition-colors">HOW IT WORKS</a>
          <a href="#sealed" className="hover:text-gold transition-colors">WHY SEALED</a>
          <a href="#fees" className="hover:text-gold transition-colors">FEES</a>
        </nav>
        <div className="flex items-center gap-3">
        <a
          href={X_URL}
          target="_blank"
          rel="noreferrer"
          aria-label={`Stoxhome on X (@${config.twitter})`}
          className="inline-flex h-9 w-9 items-center justify-center border border-line text-bone-dim transition-colors hover:border-gold hover:text-gold"
        >
          <XIcon />
        </a>
        <Link
          href="/app"
          className="group inline-flex items-center gap-2 border border-gold px-4 py-2 font-mono text-[11px] tracking-[0.25em] text-gold transition-colors hover:bg-gold hover:text-ink"
        >
          ENTER APP <span className="transition-transform group-hover:translate-x-0.5">&rarr;</span>
        </Link>
        </div>
      </div>
    </header>
  );
}

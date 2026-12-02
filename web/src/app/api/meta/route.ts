// Stateless token metadata JSON for Stoxhome launches (the ERC20's `uri`, set once at launchToken).
// The on-chain URI (immutable) carries name/symbol/image in its query string, so this route
// stores nothing and its output for a given URI can never change.
import config from "@/stovia.config.json";

export const dynamic = "force-dynamic";

const SITE = `https://${config.domain}`;
const clip = (v: string | null, max: number) => (v ?? "").slice(0, max);

export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const name = clip(q.get("n"), 32);
  const symbol = clip(q.get("s"), 10);
  const rawImage = clip(q.get("i"), 200);
  const image = /^(https?:\/\/|ipfs:\/\/|ar:\/\/)\S+$/i.test(rawImage) ? rawImage : "";
  const body = {
    name,
    symbol,
    decimals: 18,
    description: `${name} ($${symbol}), launched on Stoxhome: sealed survival markets on Elysium. ${SITE}`,
    image,
    external_url: SITE,
  };
  return Response.json(body, {
    headers: {
      "cache-control": "public, max-age=31536000, immutable",
      "access-control-allow-origin": "*",
    },
  });
}

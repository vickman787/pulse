/**
 * Pyth price reads for the keeper.
 *
 * Primary: Pyth Hermes free API (no key):
 *   GET https://hermes.pyth.network/v2/updates/price/latest?ids[]=...
 * NOTE (2026-12-07, observed from this VM): that endpoint returned
 * `401 unauthorized` while /v2/price_feeds worked fine. It may be gated
 * per-environment, so the keeper treats a Hermes failure as a fallback
 * trigger, not a fatal error.
 *
 * Fallback: CoinGecko simple price (free, no key). Same semantics —
 * latest spot price for the asset — so resolution stays correct even if
 * Hermes is unreachable from the deploy environment.
 */
import { HERMES_URL, PYTH_FEEDS, type AssetSymbol } from "../pm-amm/constants";

const COINGECKO_IDS: Record<AssetSymbol, string> = {
  BTC: "bitcoin",
  SOL: "solana",
  ETH: "ethereum",
};

export interface PriceRead {
  asset: AssetSymbol;
  price: number;
  source: "hermes" | "coingecko";
  at: string;
}

async function fetchHermes(prices: AssetSymbol[]): Promise<PriceRead[]> {
  const ids = prices.map((a) => PYTH_FEEDS[a]);
  const qs = ids.map((id) => `ids[]=${id}`).join("&");
  const res = await fetch(`${HERMES_URL}?${qs}`, {
    headers: { accept: "application/json" },
    // Hermes answers fast; don't let a hung upstream stall the cron.
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`hermes ${res.status}`);
  const body = (await res.json()) as {
    parsed: { id: string; price: { price: string; expo: number } }[];
  };
  const byId = new Map(body.parsed.map((p) => [p.id, p]));
  return prices.map((asset) => {
    const entry = byId.get(PYTH_FEEDS[asset]);
    if (!entry) throw new Error(`hermes: no price for ${asset}`);
    return {
      asset,
      price: Number(entry.price.price) * 10 ** entry.price.expo,
      source: "hermes" as const,
      at: new Date().toISOString(),
    };
  });
}

async function fetchCoingecko(prices: AssetSymbol[]): Promise<PriceRead[]> {
  const ids = prices.map((a) => COINGECKO_IDS[a]).join(",");
  const res = await fetch(
    `https://api.coingecko.com/api/v3/simple/price?ids=${ids}&vs_currencies=usd`,
    { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) },
  );
  if (!res.ok) throw new Error(`coingecko ${res.status}`);
  const body = (await res.json()) as Record<string, { usd: number }>;
  return prices.map((asset) => {
    const price = body[COINGECKO_IDS[asset]]?.usd;
    if (typeof price !== "number") throw new Error(`coingecko: no price for ${asset}`);
    return { asset, price, source: "coingecko" as const, at: new Date().toISOString() };
  });
}

/** Latest spot prices for the given assets. Hermes first, CoinGecko fallback. */
export async function fetchPrices(assets: AssetSymbol[]): Promise<PriceRead[]> {
  const unique = [...new Set(assets)];
  try {
    return await fetchHermes(unique);
  } catch (hermesError) {
    try {
      return await fetchCoingecko(unique);
    } catch {
      throw new Error(
        `price fetch failed (hermes: ${hermesError instanceof Error ? hermesError.message : String(hermesError)}; coingecko unreachable)`,
      );
    }
  }
}

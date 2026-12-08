/**
 * GET /api/price-history?pda=<pda>&name=<urlencoded market name>&days=1|7
 *
 * Price history + live price for a market's "ASSET above $TARGET" condition.
 * Server-side only; the chart data comes from public price APIs, not the
 * chain (the devnet RPC is irrelevant here).
 *
 * Condition resolution: the seed manifest (data/markets.json) by PDA first,
 * else a regex on the market name. If neither yields an asset + target, the
 * market has no price condition and this returns 404 — never invented
 * numbers, never synthetic points.
 *
 * History: Pyth Benchmarks TradingView shim first, CoinGecko market_chart
 * fallback. NOTE (2026-12-08, re-verified from this VM): Hermes
 * /v2/updates/price/latest returns 401 and the Pyth Benchmarks shim
 * returns 404, so in practice CoinGecko carries history; the Pyth attempt
 * stays first so the route heals itself if Pyth comes back. The reported
 * historySource is whichever source actually answered.
 *
 * Live price: the keeper's fetchPrices (Hermes first, CoinGecko fallback).
 * The live price is appended as the trailing point so the line ends at
 * "now". On any failure: 502/404 with {error} and no points.
 */
import { promises as fs } from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { fetchPrices } from "@/lib/keeper/pyth";
import type { AssetSymbol } from "@/lib/pm-amm/constants";

export const revalidate = 60;

const COINGECKO_IDS: Record<AssetSymbol, string> = {
  BTC: "bitcoin",
  SOL: "solana",
  ETH: "ethereum",
};

const PYTH_TV_SYMBOLS: Record<AssetSymbol, string> = {
  BTC: "Crypto.BTC/USD",
  SOL: "Crypto.SOL/USD",
  ETH: "Crypto.ETH/USD",
};

const MAX_POINTS = 120;

interface ManifestEntry {
  pda: string;
  asset: AssetSymbol;
  target: number;
  endTs: number;
}

interface Condition {
  asset: AssetSymbol;
  target: number;
  /** Seconds epoch when the market ends, if known (manifest only). */
  endTs: number | null;
}

interface Point {
  t: number;
  price: number;
}

async function loadManifest(): Promise<ManifestEntry[]> {
  try {
    const file = path.join(process.cwd(), "data", "markets.json");
    const raw = await fs.readFile(file, "utf8");
    const parsed = JSON.parse(raw) as ManifestEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// Seeded demo names carry a "DEMO: " prefix; the market names themselves are
// "BTC above $50,000 by Fri Dec 11?" — allow the prefix so the regex fallback
// works for unseeded demo-style markets too. The target may carry decimals:
// 5-minute markets strike at the live price at creation (SOL $58.83,
// ETH $1,430.83), so the capture allows an optional fraction.
const CONDITION_RE = /^(?:DEMO:\s*)?(BTC|SOL|ETH) above \$([\d,]+(?:\.\d+)?)/i;

function resolveCondition(pda: string, name: string, manifest: ManifestEntry[]): Condition | null {
  const hit = manifest.find((m) => m.pda === pda);
  if (hit) return { asset: hit.asset, target: hit.target, endTs: hit.endTs };
  const m = CONDITION_RE.exec(name.trim());
  if (!m) return null;
  const target = Number(m[2].replace(/,/g, ""));
  if (!Number.isFinite(target) || target <= 0) return null;
  return { asset: m[1].toUpperCase() as AssetSymbol, target, endTs: null };
}

async function fetchPythHistory(asset: AssetSymbol, days: number): Promise<Point[]> {
  const to = Math.floor(Date.now() / 1000);
  const from = to - days * 86400;
  const resolution = days <= 1 ? "5" : "60";
  const url =
    `https://benchmarks.pyth.network/v1/shims/tradingview/history` +
    `?symbol=${encodeURIComponent(PYTH_TV_SYMBOLS[asset])}&resolution=${resolution}&from=${from}&to=${to}`;
  const res = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`pyth history ${res.status}`);
  const body = (await res.json()) as { s?: string; t?: number[]; c?: number[] };
  if (body.s !== "ok" || !Array.isArray(body.t) || !Array.isArray(body.c) || body.t.length === 0) {
    throw new Error("pyth history: no data");
  }
  return body.t
    .map((t, i) => ({ t: t * 1000, price: body.c![i] }))
    .filter((p) => Number.isFinite(p.price));
}

async function fetchCoingeckoHistory(asset: AssetSymbol, days: number): Promise<Point[]> {
  const url =
    `https://api.coingecko.com/api/v3/coins/${COINGECKO_IDS[asset]}/market_chart` +
    `?vs_currency=usd&days=${days}`;
  const res = await fetch(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`coingecko ${res.status}`);
  const body = (await res.json()) as { prices?: [number, number][] };
  if (!Array.isArray(body.prices) || body.prices.length === 0) {
    throw new Error("coingecko: no data");
  }
  return body.prices
    .map(([t, price]) => ({ t, price }))
    .filter((p) => Number.isFinite(p.price));
}

function downsample(points: Point[], max = MAX_POINTS): Point[] {
  if (points.length <= max) return points;
  const step = points.length / max;
  const out: Point[] = [];
  for (let i = 0; i < max; i++) out.push(points[Math.floor(i * step)]);
  return out;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const pda = url.searchParams.get("pda") ?? "";
  const name = url.searchParams.get("name") ?? "";
  const daysParam = url.searchParams.get("days");

  const manifest = await loadManifest();
  const condition = resolveCondition(pda, name, manifest);
  if (!condition) {
    return NextResponse.json(
      { error: "no price condition for this market (no asset and target)" },
      { status: 404 },
    );
  }

  // Days: explicit ?days=1|7 wins; otherwise pick from the market's time
  // left — 1 day if it ends within ~36h, else 7. Unknown end time → 7.
  let days: number;
  if (daysParam === "1") days = 1;
  else if (daysParam === "7") days = 7;
  else if (condition.endTs) {
    const secondsLeft = condition.endTs - Math.floor(Date.now() / 1000);
    days = secondsLeft <= 36 * 3600 ? 1 : 7;
  } else {
    days = 7;
  }

  let points: Point[];
  let historySource: "pyth" | "coingecko";
  try {
    points = await fetchPythHistory(condition.asset, days);
    historySource = "pyth";
  } catch (pythError) {
    try {
      points = await fetchCoingeckoHistory(condition.asset, days);
      historySource = "coingecko";
    } catch (cgError) {
      return NextResponse.json(
        {
          error:
            `price history unavailable (pyth: ${pythError instanceof Error ? pythError.message : String(pythError)}; ` +
            `coingecko: ${cgError instanceof Error ? cgError.message : String(cgError)})`,
        },
        { status: 502 },
      );
    }
  }

  let live: { price: number; source: string };
  try {
    const [read] = await fetchPrices([condition.asset]);
    live = { price: read.price, source: read.source };
  } catch (e) {
    return NextResponse.json(
      { error: `live price unavailable: ${e instanceof Error ? e.message : String(e)}` },
      { status: 502 },
    );
  }

  points = downsample(points);
  // Trailing live point so the line ends at "now" (history lags a few
  // minutes behind the live read). Keeps at most ~120 points.
  const last = points[points.length - 1];
  if (!last || last.t < Date.now() - 60_000) {
    points = [...points, { t: Date.now(), price: live.price }];
  }

  return NextResponse.json({
    asset: condition.asset,
    target: condition.target,
    points,
    live,
    historySource,
    liveSource: live.source,
  });
}

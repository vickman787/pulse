"use client";

/**
 * Slim spot-price ticker: one quiet line at the top of the markets list —
 * BTC / SOL / ETH from CoinGecko's public simple-price endpoint, the same
 * source the keeper falls back to when Pyth Hermes is unreachable. No API
 * key, no mock data: if the fetch fails (rate-limit, offline), the strip
 * renders nothing rather than fake numbers. Polls every 60s; paused while
 * the tab is hidden. Neutral text and mono tabular numbers; only the tiny
 * 24h delta is green/red.
 */
import { useEffect, useState } from "react";
import { TrendDownIcon, TrendUpIcon } from "@/components/icons";

const COINS = [
  { id: "bitcoin", symbol: "BTC" },
  { id: "solana", symbol: "SOL" },
  { id: "ethereum", symbol: "ETH" },
] as const;

type Spot = { price: number; change24h: number };

export default function SpotPrices() {
  const [spots, setSpots] = useState<Record<string, Spot> | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(
          "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,solana,ethereum&vs_currencies=usd&include_24hr_change=true",
        );
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        const next: Record<string, Spot> = {};
        for (const c of COINS) {
          if (typeof data[c.id]?.usd === "number") {
            next[c.symbol] = {
              price: data[c.id].usd,
              change24h: data[c.id].usd_24h_change ?? 0,
            };
          }
        }
        if (Object.keys(next).length > 0) setSpots(next);
      } catch {
        /* offline / rate-limited: hide the strip, never show stale numbers */
      }
    };
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  if (!spots) return null;

  return (
    <div
      aria-label="Live spot prices"
      className="flex items-center gap-5 overflow-x-auto whitespace-nowrap border-y border-line py-2.5 text-xs"
    >
      {COINS.map((c) => {
        const s = spots[c.symbol];
        if (!s) return null;
        const up = s.change24h >= 0;
        return (
          <span key={c.symbol} className="inline-flex items-baseline gap-2">
            <span className="font-bold text-muted">{c.symbol}</span>
            <span className="font-mono font-bold tabular-nums text-ink">
              ${s.price.toLocaleString("en-US", { maximumFractionDigits: 2 })}
            </span>
            <span
              className={`inline-flex items-center gap-0.5 font-mono font-semibold tabular-nums ${
                up ? "text-green-400" : "text-rose-400"
              }`}
            >
              {up ? <TrendUpIcon className="h-3 w-3" /> : <TrendDownIcon className="h-3 w-3" />}
              {up ? "+" : ""}
              {s.change24h.toFixed(2)}%
            </span>
          </span>
        );
      })}
    </div>
  );
}

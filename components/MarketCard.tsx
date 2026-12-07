"use client";

import Link from "next/link";
import type { MarketView } from "@/lib/pm-amm/client";
import { formatPct, formatTimeLeft, formatUsd } from "@/lib/format";

export default function MarketCard({ market }: { market: MarketView }) {
  const yesPct = market.yesPrice * 100;
  const status = market.resolved
    ? market.winner === "yes"
      ? "RESOLVED · YES"
      : "RESOLVED · NO"
    : market.expired
      ? "ENDED · AWAITING KEEPER"
      : "LIVE";

  const statusClass = market.resolved
    ? "bg-zinc-700/60 text-zinc-200"
    : market.expired
      ? "bg-amber-400/15 text-amber-300 border border-amber-400/40"
      : "bg-lime-400/15 text-lime-300 border border-lime-400/40";

  return (
    <Link
      // PDA is the canonical identifier: numeric ids are random u48 values
      // and re-deriving the PDA from them is an extra failure mode. The
      // detail page also accepts a numeric id as a fallback.
      href={`/market/${market.pda}`}
      className="group block rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 transition hover:border-lime-400/60 hover:bg-zinc-900"
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-[15px] font-bold leading-snug text-zinc-50 group-hover:text-lime-300">
          {market.name}
        </h3>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide ${statusClass}`}>
          {status}
        </span>
      </div>

      {/* YES / NO price bar */}
      <div className="mt-4">
        <div className="flex items-end justify-between">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-lime-300">Yes</span>
            <span className="ml-2 font-mono text-2xl font-bold text-lime-300">{formatPct(market.yesPrice)}</span>
          </div>
          <div className="text-right">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-300">No</span>
            <span className="ml-2 font-mono text-2xl font-bold text-rose-300">{formatPct(1 - market.yesPrice)}</span>
          </div>
        </div>
        <div className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-zinc-800">
          <div className="bg-lime-400 transition-all" style={{ width: `${yesPct}%` }} />
          <div className="flex-1 bg-rose-400/80" />
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between text-xs text-zinc-400">
        <span>
          ⏱ {market.resolved || market.expired ? "ended" : `${formatTimeLeft(market.secondsLeft)} left`}
        </span>
        <span>
          💧 <span className="font-mono text-zinc-200">{formatUsd(market.liquidityUsdc)}</span> mUSDC pool
        </span>
        <span className="text-lime-300 font-semibold group-hover:underline">Trade →</span>
      </div>
    </Link>
  );
}

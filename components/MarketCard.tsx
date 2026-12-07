"use client";

import Link from "next/link";
import type { MarketView } from "@/lib/pm-amm/client";
import { formatPct, formatTimeLeft, formatUsd } from "@/lib/format";
import { ArrowRightIcon, ClockIcon, DropletIcon } from "@/components/icons";

/**
 * Dense market row (Polymarket-style): the list is the product, so each
 * market is one quiet row separated by a hairline — not a card. Lime is
 * reserved for the YES price and the YES bar segment only; the status is a
 * neutral gray label with a small dot, never a colored pill.
 */
export default function MarketCard({ market }: { market: MarketView }) {
  const yesPct = market.yesPrice * 100;
  const status = market.resolved
    ? market.winner === "yes"
      ? "Resolved · Yes"
      : "Resolved · No"
    : market.expired
      ? "Ended · awaiting keeper"
      : null;

  return (
    <Link
      // PDA is the canonical identifier: numeric ids are random u48 values
      // and re-deriving the PDA from them is an extra failure mode. The
      // detail page also accepts a numeric id as a fallback.
      href={`/market/${market.pda}`}
      aria-label={`${market.name} — YES ${formatPct(market.yesPrice)}, NO ${formatPct(1 - market.yesPrice)}${status ? `, ${status.toLowerCase()}` : ", live"}`}
      className="group block border-b border-line px-1 py-3 transition-colors duration-150 hover:bg-surface active:bg-surface-raised sm:px-2"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <h3 className="text-balance text-[15px] font-semibold leading-snug text-ink">
            {market.name}
          </h3>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5">
              <ClockIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">
                {market.resolved || market.expired ? "ended" : `${formatTimeLeft(market.secondsLeft)} left`}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <DropletIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="font-mono tabular-nums text-body">{formatUsd(market.liquidityUsdc)}</span>
              <span>mUSDC pool</span>
            </span>
            {status && (
              <span className="inline-flex items-center gap-1.5 font-semibold text-muted">
                <span className="h-1.5 w-1.5 rounded-full bg-zinc-500" aria-hidden="true" />
                {status}
              </span>
            )}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-4">
          <div className="flex items-baseline gap-3">
            <span className="inline-flex items-baseline gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">Yes</span>
              <span className="font-mono text-lg font-bold tabular-nums text-volt">
                {formatPct(market.yesPrice)}
              </span>
            </span>
            <span className="inline-flex items-baseline gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">No</span>
              <span className="font-mono text-lg font-bold tabular-nums text-rose-300">
                {formatPct(1 - market.yesPrice)}
              </span>
            </span>
          </div>
          <span className="inline-flex min-h-9 items-center gap-1 rounded-md border border-line bg-surface px-3 text-xs font-bold text-body transition-colors duration-150 group-hover:border-zinc-500 group-hover:text-ink">
            Trade
            <ArrowRightIcon className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </div>
      </div>

      {/* Thin YES/NO split bar: volt YES segment, neutral remainder. */}
      <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-zinc-800" aria-hidden="true">
        <div
          className="h-full bg-volt transition-[width] duration-300 ease-out"
          style={{ width: `${yesPct}%` }}
        />
      </div>
    </Link>
  );
}

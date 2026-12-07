"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import type { MarketAccount } from "@pm-amm/sdk";
import { fetchMarketById, type MarketView } from "@/lib/pm-amm/client";
import { POLL_MS } from "@/lib/pm-amm/constants";
import { formatDateTime, formatPct, formatTimeLeft, formatUsd } from "@/lib/format";
import TradePanel from "@/components/TradePanel";

export default function MarketPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const [data, setData] = useState<{ view: MarketView; account: MarketAccount } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!Number.isFinite(id)) return;
    try {
      const row = await fetchMarketById(id);
      if (!row) {
        setError(`Market #${id} does not exist on devnet yet.`);
        return;
      }
      setData(row);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [id]);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  if (error && !data) {
    return (
      <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-6">
        <p className="font-bold text-red-200">{error}</p>
        <Link href="/" className="mt-2 inline-block text-sm text-lime-300 underline">
          ← Back to markets
        </Link>
      </div>
    );
  }

  if (!data) {
    return <div className="h-96 animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900/70" />;
  }

  const { view } = data;
  const yesPct = view.yesPrice * 100;

  return (
    <div>
      <Link href="/" className="text-sm font-semibold text-zinc-400 hover:text-lime-300">
        ← All markets
      </Link>

      <div className="mt-3 grid gap-5 lg:grid-cols-[1fr_380px]">
        <div>
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 sm:p-6">
            <span
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold tracking-wide ${
                view.resolved
                  ? "bg-zinc-700/60 text-zinc-200"
                  : view.expired
                    ? "border border-amber-400/40 bg-amber-400/15 text-amber-300"
                    : "border border-lime-400/40 bg-lime-400/15 text-lime-300"
              }`}
            >
              {view.resolved
                ? `RESOLVED · ${view.winner?.toUpperCase()} WON`
                : view.expired
                  ? "ENDED · AWAITING KEEPER"
                  : "LIVE"}
            </span>
            <h1 className="mt-3 text-2xl font-black leading-tight sm:text-3xl">{view.name}</h1>
            <p className="mt-1 text-sm text-zinc-400">
              Ends {formatDateTime(view.endTs)} ·{" "}
              {view.resolved || view.expired ? "ended" : `${formatTimeLeft(view.secondsLeft)} left`}
            </p>

            <div className="mt-6">
              <div className="flex items-end justify-between">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-lime-300">Yes</span>
                  <span className="ml-2 font-mono text-4xl font-bold text-lime-300">{formatPct(view.yesPrice)}</span>
                </div>
                <div className="text-right">
                  <span className="text-xs font-semibold uppercase tracking-wider text-rose-300">No</span>
                  <span className="ml-2 font-mono text-4xl font-bold text-rose-300">{formatPct(1 - view.yesPrice)}</span>
                </div>
              </div>
              <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-zinc-800">
                <div className="bg-lime-400 transition-all" style={{ width: `${yesPct}%` }} />
                <div className="flex-1 bg-rose-400/80" />
              </div>
              <p className="mt-2 text-xs text-zinc-500">
                Price = market-implied probability. It moves with every trade on the pm-AMM curve.
              </p>
            </div>

            <div className="mt-6 grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl bg-zinc-950/70 p-3">
                <p className="text-[11px] uppercase tracking-wider text-zinc-500">Pool</p>
                <p className="mt-1 font-mono font-bold">{formatUsd(view.liquidityUsdc)}</p>
                <p className="text-[11px] text-zinc-500">mUSDC</p>
              </div>
              <div className="rounded-xl bg-zinc-950/70 p-3">
                <p className="text-[11px] uppercase tracking-wider text-zinc-500">Market #</p>
                <p className="mt-1 font-mono font-bold">{view.id}</p>
                <p className="text-[11px] text-zinc-500">on-chain id</p>
              </div>
              <div className="rounded-xl bg-zinc-950/70 p-3">
                <p className="text-[11px] uppercase tracking-wider text-zinc-500">Fee</p>
                <p className="mt-1 font-mono font-bold">2%</p>
                <p className="text-[11px] text-zinc-500">per swap</p>
              </div>
            </div>

            <div className="mt-6 rounded-xl bg-zinc-950/70 p-4 text-sm leading-relaxed text-zinc-300">
              <h2 className="font-bold text-zinc-100">How this market resolves</h2>
              <p className="mt-1">
                When the clock hits zero, the Pyth keeper checks the live price of the
                asset (Pyth Hermes, CoinGecko fallback). If the price is above the
                target in the market name, YES wins; otherwise NO wins. Winners claim
                1 mUSDC per winning token.
              </p>
              <p className="mt-2 font-mono text-xs text-zinc-500">
                market PDA: {view.pda}
              </p>
              <a
                href={`https://solscan.io/account/${view.pda}?cluster=devnet`}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-block text-xs text-lime-300 underline"
              >
                View on Solscan ↗
              </a>
            </div>
          </div>
        </div>

        <TradePanel view={view} account={data.account} onTraded={load} />
      </div>
    </div>
  );
}

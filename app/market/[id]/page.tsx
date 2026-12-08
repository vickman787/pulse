"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { PublicKey } from "@solana/web3.js";
import type { MarketAccount } from "@pm-amm/sdk";
import {
  fetchMarketById,
  fetchMarketByPda,
  getConnection,
  getReadOnlyClient,
  type MarketView,
} from "@/lib/pm-amm/client";
import { POLL_MS } from "@/lib/pm-amm/constants";
import { formatDateTime, formatPct, formatTimeLeft, formatUsd } from "@/lib/format";
import { ArrowLeftIcon, ArrowUpRightIcon } from "@/components/icons";
import BlinkShareLink from "@/components/BlinkShareLink";
import CreatorResolve from "@/components/CreatorResolve";
import PriceChart from "@/components/PriceChart";
import TradePanel from "@/components/TradePanel";

// mm:ss countdown for short markets (the 5-minute ones): "04:29" reads
// live at a glance, "4m 29s" does not, and it must tick every second.
function formatCountdown(secondsLeft: number): string {
  if (secondsLeft <= 0) return "00:00";
  const m = Math.floor(secondsLeft / 60);
  const s = secondsLeft % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function MarketPage() {
  const params = useParams<{ id: string }>();
  const raw = params.id ?? "";
  const [data, setData] = useState<{ view: MarketView; account: MarketAccount } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadedRef = useRef(false);
  // Tick every second so the countdown moves live between the 20s data
  // polls; for a 5-minute market a 20s jump looks frozen.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const load = useCallback(async () => {
    // PDA is canonical; a numeric id is accepted as a fallback for old links.
    const isNumeric = /^\d+$/.test(raw);
    let pda: PublicKey | null = null;
    try {
      if (isNumeric) {
        // BigInt, not Number: market ids are u64 and ~10% of devnet markets
        // exceed 2^53-1, where Number() would silently lose precision and
        // derive the wrong PDA.
        const row = await fetchMarketById(BigInt(raw));
        if (row) {
          loadedRef.current = true;
          setData(row);
          setError(null);
          return;
        }
        // fetchMarket returned null: verify whether the account really
        // exists before claiming it does not exist (it may just be an
        // RPC hiccup / decode issue on an old-layout market).
        pda = getReadOnlyClient().marketPda(BigInt(raw));
      } else {
        try {
          pda = new PublicKey(raw);
        } catch {
          setError(`"${raw}" is not a valid market address or market number.`);
          return;
        }
        const row = await fetchMarketByPda(pda);
        if (row) {
          loadedRef.current = true;
          setData(row);
          setError(null);
          return;
        }
      }
      // Null result: check the account directly before declaring it missing.
      const info = pda ? await getConnection().getAccountInfo(pda) : null;
      if (!info) {
        setError(
          isNumeric
            ? `Market #${raw} was not found on devnet, it may have been created on a different cluster or with an older program layout.`
            : `No market account was found at ${raw} on devnet.`,
        );
      } else {
        setError(
          "Could not load this market from devnet right now, the account exists but the read failed (the public devnet RPC rate-limits). Please retry.",
        );
      }
    } catch (e) {
      setError(
        `Could not load this market from devnet: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }, [raw]);

  useEffect(() => {
    loadedRef.current = false;
    setData(null);
    setError(null);
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, POLL_MS);
    // Never sit on the loading skeleton forever: if the RPC hangs, say so
    // and offer a retry instead of a blank page.
    const stall = setTimeout(() => {
      if (!loadedRef.current) {
        setError(
          (prev) =>
            prev ??
            "Still loading after 20s, the devnet RPC may be rate-limiting. Please retry.",
        );
      }
    }, 20_000);
    return () => {
      clearInterval(timer);
      clearTimeout(stall);
    };
  }, [load]);

  const retry = useCallback(() => {
    setError(null);
    load();
  }, [load]);

  if (error && !data) {
    return (
      <div role="alert" className="rounded-2xl border border-red-500/40 bg-red-500/10 p-6 shadow-card">
        <p className="font-bold text-red-200">{error}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            onClick={retry}
            className="min-h-11 rounded-xl bg-white px-4 py-2 text-sm font-bold text-black transition-colors duration-150 hover:bg-zinc-200 active:scale-[0.98]"
          >
            Retry
          </button>
          <Link href="/markets" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-body transition-colors duration-150 hover:bg-surface-raised">
            <ArrowLeftIcon className="h-4 w-4" />
            Back to markets
          </Link>
        </div>
      </div>
    );
  }

  if (!data) {
    return <div className="h-96 animate-pulse rounded-2xl bg-surface shadow-card" />;
  }

  const { view } = data;
  const yesPct = view.yesPrice * 100;
  // Countdown from the live clock, not the last 20s poll: for markets with
  // under an hour left this reads mm:ss and ticks every second; longer
  // markets keep the day/hour wording, still derived from the live clock.
  const secondsLeftLive = Math.max(0, view.endTs - Math.floor(nowMs / 1000));
  const endedLive = view.resolved || view.expired || secondsLeftLive <= 0;
  const countdownText = endedLive
    ? "ended"
    : secondsLeftLive < 3600
      ? `${formatCountdown(secondsLeftLive)} left`
      : `${formatTimeLeft(secondsLeftLive)} left`;

  return (
    <div>
      <Link href="/markets" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 py-2 text-sm font-semibold text-muted transition-colors duration-150 hover:text-ink">
        <ArrowLeftIcon className="h-4 w-4" />
        All markets
      </Link>

      <div className="mt-3 grid gap-5 lg:grid-cols-[1fr_380px]">
        <div>
          <div className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold tracking-wide ${
                view.resolved
                  ? "bg-zinc-700/60 text-zinc-200"
                  : view.expired
                    ? "border border-amber-400/40 bg-amber-400/15 text-amber-300"
                    : "border border-zinc-600 text-zinc-400"
              }`}
            >
              {!view.resolved && !view.expired && (
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-zinc-400" aria-hidden="true" />
              )}
              {view.resolved
                ? `RESOLVED · ${view.winner?.toUpperCase()} WON`
                : view.expired
                  ? "ENDED · AWAITING KEEPER"
                  : "LIVE"}
            </span>
            <h1 className="mt-3 text-2xl font-extrabold leading-tight sm:text-3xl">{view.name}</h1>
            <p className="mt-1 text-sm tabular-nums text-muted">
              Ends {formatDateTime(view.endTs)} ·{" "}
              <span className="font-mono tabular-nums">{countdownText}</span>
            </p>

            <div className="mt-6">
              <div className="flex items-end justify-between">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted">Yes</span>
                  <span className="ml-2 font-mono text-4xl font-bold tabular-nums text-emerald-400">{formatPct(view.yesPrice)}</span>
                </div>
                <div className="text-right">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted">No</span>
                  <span className="ml-2 font-mono text-4xl font-bold tabular-nums text-rose-400">{formatPct(1 - view.yesPrice)}</span>
                </div>
              </div>
              <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-surface-sunken">
                <div className="bg-emerald-400 transition-[width] duration-300 ease-out" style={{ width: `${yesPct}%` }} />
                <div className="flex-1 bg-rose-400" />
              </div>
              <p className="mt-2 text-xs text-muted">
                Price = market-implied probability. It moves with every trade on the pm-AMM curve.
              </p>
            </div>

            <PriceChart pda={view.pda} name={view.name} />

            <div className="mt-6 grid grid-cols-3 gap-3 text-center">
              <div className="rounded-lg border border-line bg-surface-sunken p-3">
                <p className="text-[11px] uppercase tracking-wider text-muted">Pool</p>
                <p className="mt-1 font-mono font-bold tabular-nums">{formatUsd(view.liquidityUsdc)}</p>
                <p className="text-[11px] text-muted">mUSDC</p>
              </div>
              <div className="rounded-lg border border-line bg-surface-sunken p-3">
                <p className="text-[11px] uppercase tracking-wider text-muted">Market #</p>
                <p className="mt-1 break-all font-mono text-sm font-bold tabular-nums">{view.id}</p>
                <p className="text-[11px] text-muted">on-chain id</p>
              </div>
              <div className="rounded-lg border border-line bg-surface-sunken p-3">
                <p className="text-[11px] uppercase tracking-wider text-muted">Fee</p>
                <p className="mt-1 font-mono font-bold tabular-nums">2%</p>
                <p className="text-[11px] text-muted">per swap</p>
              </div>
            </div>

            <div className="mt-6 rounded-lg border border-line bg-surface p-4 text-sm leading-relaxed text-body">
              <h2 className="font-bold text-ink">How this market resolves</h2>
              <p className="mt-1">
                When the clock hits zero, the Pyth keeper checks the live price of the
                asset (Pyth Hermes, CoinGecko fallback). If the price is above the
                target in the market name, YES wins; otherwise NO wins. Winners claim
                1 mUSDC per winning token.
              </p>
              <p className="mt-2 break-all font-mono text-xs text-muted">
                market PDA: {view.pda}
              </p>
              <a
                href={`https://solscan.io/account/${view.pda}?cluster=devnet`}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex min-h-9 items-center gap-1 rounded-lg px-1 text-xs font-semibold text-zinc-300 transition-colors duration-150 hover:underline"
              >
                View on Solscan
                <ArrowUpRightIcon className="h-3.5 w-3.5" />
              </a>
              <BlinkShareLink pda={view.pda} />
            </div>
          </div>
        </div>

        <div>
          <TradePanel view={view} account={data.account} onTraded={load} />
          <CreatorResolve view={view} onResolved={load} />
        </div>
      </div>
    </div>
  );
}

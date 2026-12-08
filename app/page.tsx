"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import SpotPrices from "@/components/SpotPrices";
import { formatUsd } from "@/lib/format";
import type { TractionResponse } from "@/app/api/traction/route";

interface TractionBody extends Partial<TractionResponse> {
  error?: string;
}

const POLL_MS = 60_000;

const CARDS = [
  {
    href: "/markets",
    tag: "Trade",
    title: "Markets",
    copy: "Short BTC, SOL and ETH price markets, live now. Buy YES or NO in one tap.",
    go: "Browse markets",
  },
  {
    href: "/markets",
    tag: "Fast",
    title: "5 Minute Markets",
    copy: "Up or down in five minutes, with a live price chart and a strike line to watch.",
    go: "See live rounds",
  },
  {
    href: "/create",
    tag: "Create",
    title: "Create a market",
    copy: "Pick an asset, a target and a duration, seed it with liquidity, and only you resolve it.",
    go: "Create a market",
  },
  {
    href: "/faucet",
    tag: "Free",
    title: "Faucet",
    copy: "Claim 12 mUSDC plus 0.05 SOL a day, once per wallet, straight from the Pulse reserve.",
    go: "Claim play money",
  },
  {
    href: "/activity",
    tag: "On-chain",
    title: "Activity",
    copy: "Every trade, creation, resolution and claim, read straight from the chain.",
    go: "See activity",
  },
  {
    href: "/traction",
    tag: "Proof",
    title: "Traction",
    copy: "Real on-chain totals for Pulse, markets created, bets placed, volume and claims.",
    go: "See the numbers",
  },
] as const;

const STEPS = [
  {
    title: "Claim play money",
    copy: "Tap Faucet and claim 12 mUSDC plus 0.05 SOL into your wallet, once a day.",
  },
  {
    title: "Trade in one tap",
    copy: "Pick a market and buy YES or NO. The price moves with demand, winners take the pool.",
  },
  {
    title: "Get paid automatically",
    copy: "When the clock ends, Pyth prices settle the market and winners claim from the pool.",
  },
] as const;

function DevnetStrip() {
  const [data, setData] = useState<TractionResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadingRef = useRef(false);

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const res = await fetch("/api/traction", { cache: "no-store" });
      const body = (await res.json()) as TractionBody;
      if (!res.ok) throw new Error(body.error ?? `traction returned ${res.status}`);
      setData(body as TractionResponse);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      loadingRef.current = false;
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  const stats: { value: string; label: string }[] | null =
    data === null
      ? null
      : [
          { value: String(data.marketsCreated), label: "Markets created" },
          { value: String(data.betsPlaced), label: "Bets placed" },
          { value: formatUsd(data.volumeUsdc), label: "mUSDC volume" },
          { value: String(data.uniqueWallets), label: "Unique wallets" },
          {
            value: data.faucetClaims === null ? "Unavailable" : String(data.faucetClaims),
            label: "Faucet claims given",
          },
          { value: String(data.marketsResolved), label: "Markets resolved" },
        ];

  return (
    <div className="mt-6 rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
      {error && data === null && (
        <p role="alert" className="text-sm text-body">
          Live numbers unavailable right now ({error}), please check the{" "}
          <Link href="/traction" className="font-semibold text-ink underline">
            Traction
          </Link>{" "}
          page later.
        </p>
      )}
      {error && data !== null && (
        <p aria-live="polite" className="mb-4 text-xs text-muted">
          Refresh failed, showing the last good numbers. Retrying automatically.
        </p>
      )}
      {data === null && !error && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6" aria-label="Loading live numbers">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-[64px] animate-pulse rounded-lg bg-surface-raised" />
          ))}
        </div>
      )}
      {stats !== null && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {stats.map((s) => (
            <div key={s.label}>
              <p className="text-2xl font-extrabold tabular-nums tracking-tight text-ink">{s.value}</p>
              <p className="mt-1 text-xs leading-snug text-body">{s.label}</p>
            </div>
          ))}
        </div>
      )}
      <p className="mt-5 border-t border-line pt-4 text-xs leading-relaxed text-muted">
        On-chain devnet activity, from building and testing the app so far. mUSDC is play money with no real
        value, the trades are real transactions but no real money moves.
      </p>
    </div>
  );
}

export default function LandingPage() {
  return (
    <div>
      {/* Hero */}
      <section aria-label="About Pulse" className="pb-8 pt-8 sm:pb-10 sm:pt-14">
        <h1 className="max-w-xl text-[40px] font-extrabold leading-[1.08] tracking-tight text-ink sm:text-6xl">
          Trade what happens next.
        </h1>
        <p className="mt-4 max-w-lg text-base leading-relaxed text-body sm:text-lg">
          Short crypto price markets on Solana. Resolved automatically by Pyth, no waiting on a judge.
        </p>
        <div className="mt-7 flex flex-wrap gap-2.5">
          <Link
            href="/markets"
            className="inline-flex min-h-11 items-center rounded-lg bg-white px-5 py-3 text-sm font-semibold text-black transition-colors duration-150 hover:bg-zinc-200 active:scale-[0.98]"
          >
            Browse markets
          </Link>
          <Link
            href="/how-it-works"
            className="inline-flex min-h-11 items-center rounded-lg border border-zinc-600 bg-transparent px-5 py-3 text-sm font-semibold text-ink transition-colors duration-150 hover:bg-surface active:scale-[0.98]"
          >
            How it works
          </Link>
        </div>
        <p className="mt-5 max-w-lg text-[13px] leading-relaxed text-muted">
          <span className="font-semibold text-body">No wallet needed to start.</span> The app makes you a burner
          wallet, claim play money from the faucet and trade in one tap.
        </p>
      </section>

      {/* Live spot-price ticker, same component as the dashboard. */}
      <SpotPrices />

      {/* What you can do */}
      <section aria-label="What you can do" className="pt-11">
        <h2 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">What you can do</h2>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-body sm:text-[15px]">
          Everything on Pulse lives on its own page. Pick one and go.
        </p>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {CARDS.map((c) => (
            <Link
              key={c.title}
              href={c.href}
              className="block rounded-2xl border border-line bg-surface p-5 shadow-card transition-shadow duration-150 hover:shadow-card-hover"
            >
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted">{c.tag}</span>
              <h3 className="mt-2 text-base font-bold text-ink">{c.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-body">{c.copy}</p>
              <span className="mt-4 inline-block text-[13px] font-semibold text-ink">{c.go} &rarr;</span>
            </Link>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section aria-label="How it works" className="pt-11">
        <h2 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">How it works</h2>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-body sm:text-[15px]">
          Three steps, no sign up, no wallet connection needed.
        </p>
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          {STEPS.map((s, i) => (
            <div key={s.title} className="rounded-2xl border border-line bg-surface p-5 shadow-card">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-white text-[13px] font-extrabold text-black">
                {i + 1}
              </span>
              <h3 className="mt-3 text-base font-bold text-ink">{s.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-body">{s.copy}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Live on Solana devnet */}
      <section aria-label="Live on Solana devnet" className="pt-11">
        <h2 className="text-xl font-extrabold tracking-tight text-ink sm:text-2xl">Live on Solana devnet</h2>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-body sm:text-[15px]">
          Every number below comes from real on-chain transactions, never invented.
        </p>
        <DevnetStrip />
      </section>
    </div>
  );
}

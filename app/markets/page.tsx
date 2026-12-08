"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { fetchAllMarkets, type MarketView } from "@/lib/pm-amm/client";
import { BUILDER_PUBKEY, POLL_MS } from "@/lib/pm-amm/constants";
import MarketCard from "@/components/MarketCard";
import FaucetCard from "@/components/FaucetCard";
import SpotPrices from "@/components/SpotPrices";
import UpOrDownCard from "@/components/UpOrDownCard";

// A 5-minute market is an "ASSET above $STRIKE in 5 min?" market created
// with a 300s duration; the name is the identifier (the chain has no
// duration field on the view, and the strike is the live price at creation).
const isFiveMin = (m: MarketView) => /in 5 min\?/i.test(m.name);

export default function MarketsPage() {
  const [markets, setMarkets] = useState<MarketView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  // Only render the first 60 live rows: the full list is 1,500+ markets and
  // re-rendering all of it every 20s is what makes the page feel like it
  // hangs on a phone. "Show more" loads the next 60.
  const [visibleLive, setVisibleLive] = useState(60);
  // The single Resolved section shows the first 20 ended markets;
  // "Show more" loads 20 more at a time.
  const [visibleResolved, setVisibleResolved] = useState(20);
  // First load has nothing to show, so a transient fetch failure must not
  // leave a red screen until the next 20s poll: retry after 3s, up to 4 times.
  const marketsRef = useRef<MarketView[] | null>(null);
  const retriesRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Never stack polls on top of each other: a slow 8 MB fetch plus the next
  // 20s tick would fire two giant downloads at once.
  const loadingRef = useRef(false);

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const rows = await fetchAllMarkets();
      marketsRef.current = rows;
      retriesRef.current = 0;
      setMarkets(rows);
      setError(null);
      setUpdatedAt(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      if (marketsRef.current === null && retriesRef.current < 4) {
        retriesRef.current += 1;
        retryTimerRef.current = setTimeout(() => void load(), 3000);
      }
    } finally {
      loadingRef.current = false;
    }
  }, []);

  useEffect(() => {
    load();
    // Poll >= 15s; pause when the tab is hidden (public devnet RPC rate-limits).
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, POLL_MS);
    return () => {
      clearInterval(timer);
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, [load]);

  const live = markets?.filter((m) => !m.resolved && !m.expired) ?? [];
  const closed = markets?.filter((m) => m.resolved || m.expired) ?? [];
  // Pulse's own seeded markets, pinned at the top: among ~1,700 live devnet
  // markets they are invisible in the general list (buried by sort order,
  // the phone check found only 1 of 8 in the first 120 cards). The ended
  // ones lead the single Resolved section below, as proof the keeper
  // resolves and pays out.
  const pulseLive = live.filter((m) => m.authority === BUILDER_PUBKEY && !isFiveMin(m));
  const pulseClosed = closed.filter((m) => m.authority === BUILDER_PUBKEY && !isFiveMin(m));
  // The 5-minute markets get their own section with the Up or Down cards;
  // they are excluded from the Pulse markets list above so they do not show twice.
  const fiveMinLive = live.filter((m) => m.authority === BUILDER_PUBKEY && isFiveMin(m));
  const fiveMinClosed = closed.filter((m) => m.authority === BUILDER_PUBKEY && isFiveMin(m));
  const otherLive = live.filter((m) => m.authority !== BUILDER_PUBKEY);
  // Ended markets that are not Pulse's own: they join the single Resolved
  // section below, after Pulse's own ended markets.
  const otherClosed = closed.filter((m) => m.authority !== BUILDER_PUBKEY);
  // One Resolved section for every ended market: Pulse's own first (the
  // demos and the 5-minute batches are the keeper proof), then the rest.
  // The three groups are disjoint by construction (authority + isFiveMin),
  // so no market appears twice. All render as MarketCard rows, one
  // consistent style and badge.
  const resolvedAll = [...pulseClosed, ...fiveMinClosed, ...otherClosed];

  return (
    <div>
      {/* Hero: plain type, two actions, and a compact stat row. The stats
          come from the fetched markets only, so the row renders once the
          first load lands, never with made-up numbers. */}
      <section aria-label="About Pulse" className="pb-7 pt-6 sm:pt-10">
        <h1 className="max-w-xl text-[34px] font-extrabold leading-[1.12] tracking-tight text-ink sm:text-5xl">
          Trade what happens next.
        </h1>
        <p className="mt-3 max-w-md text-[15px] leading-relaxed text-body">
          Short crypto price markets on Solana. Resolved automatically by Pyth, no waiting on a judge.
        </p>
        <div className="mt-5 flex flex-wrap gap-2.5">
          <a
            href="#pulse-markets"
            className="inline-flex min-h-11 items-center rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-black transition-colors duration-150 hover:bg-zinc-200 active:scale-[0.98]"
          >
            Browse markets
          </a>
          <Link
            href="/how-it-works"
            className="inline-flex min-h-11 items-center rounded-lg border border-zinc-600 bg-transparent px-4 py-2.5 text-sm font-semibold text-ink transition-colors duration-150 hover:bg-surface active:scale-[0.98]"
          >
            How it works
          </Link>
        </div>
        {markets !== null && (
          <p className="mt-5 text-xs tabular-nums text-muted">
            <span className="font-semibold text-body">{pulseLive.length}</span> Pulse markets live ·{" "}
            <span className="font-semibold text-body">{live.length.toLocaleString()}</span> live markets ·{" "}
            <span className="font-semibold text-body">{closed.length.toLocaleString()}</span> resolved
          </p>
        )}
      </section>

      {/* Slim spot-price ticker: one quiet line, no panel. Renders nothing
          while loading or on failure, never fake numbers. */}
      <SpotPrices />

      {/* Mini faucet: 12 mUSDC + 0.05 SOL per wallet per day from the builder
          reserve, while the pm-AMM faucet is capped. One tap from the
          homepage, above the market sections. */}
      <div className="mt-5">
        <FaucetCard />
      </div>

      {error && markets === null && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200"
        >
          Couldn&apos;t load markets from devnet: {error}{" "}
          <button onClick={load} className="min-h-11 rounded-lg px-2 font-bold underline">Retry</button>
          <span className="text-red-300/70"> (devnet RPC hiccup, wait a few seconds and retry)</span>
        </div>
      )}

      {error && markets !== null && (
        <div
          aria-live="polite"
          className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200/90"
        >
          Refresh failed ({error}), showing the last good data
          {updatedAt && <> from {updatedAt.toLocaleTimeString()}</>}. Retrying
          automatically.{" "}
          <button onClick={load} className="min-h-8 rounded-lg px-1 font-bold underline">Retry now</button>
        </div>
      )}

      {markets === null && !error && (
        <div className="mt-4" aria-label="Loading markets">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-[68px] animate-pulse border-b border-line bg-surface" />
          ))}
        </div>
      )}

      {markets !== null && markets.length === 0 && (
        <div className="mt-4 rounded-lg border border-dashed border-line p-8 text-center">
          <p className="text-base font-bold">No markets on devnet yet</p>
          <p className="mt-1 text-sm text-muted">
            The seed script hasn&apos;t run yet. Markets are created with{" "}
            <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs">node scripts/seed-markets.cjs</code>
            , see STATUS.md.
          </p>
        </div>
      )}

      {pulseLive.length > 0 && (
        <section aria-label="Pulse markets" id="pulse-markets" className="mt-2 scroll-mt-20">
          <div className="flex items-baseline justify-between gap-3 border-b border-line pb-2">
            <h2 className="text-sm font-bold text-ink">
              Pulse markets{" "}
              <span className="font-mono font-semibold tabular-nums text-muted">
                {pulseLive.length} live
              </span>
            </h2>
            <span className="text-xs text-muted">created by Pulse · Pyth-resolved</span>
          </div>
          <div>
            {pulseLive.map((m) => (
              <MarketCard key={m.pda} market={m} />
            ))}
          </div>
        </section>
      )}

      {fiveMinLive.length > 0 && (
        <section aria-label="5 minute markets" id="five-minute-markets" className="mt-6 scroll-mt-20">
          <div className="flex items-baseline justify-between gap-3 border-b border-line pb-2">
            <h2 className="text-sm font-bold text-ink">
              5 Minute Markets{" "}
              <span className="font-mono font-semibold tabular-nums text-muted">
                {fiveMinLive.length} live
              </span>
            </h2>
            <span className="text-xs text-muted">up or down, 5 minutes, Pyth-resolved</span>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {fiveMinLive.map((m) => (
              <UpOrDownCard key={m.pda} market={m} />
            ))}
          </div>
        </section>
      )}

      {otherLive.length > 0 && (
        <section aria-label="Live markets" className="mt-6">
          <div className="flex items-baseline justify-between gap-3 border-b border-line pb-2">
            <h2 className="text-sm font-bold text-ink">
              Live markets{" "}
              <span className="font-mono font-semibold tabular-nums text-muted">
                {otherLive.length.toLocaleString()}
              </span>
            </h2>
            {updatedAt && (
              <span className="text-xs tabular-nums text-muted">
                updated {updatedAt.toLocaleTimeString()} · every 20s
              </span>
            )}
          </div>
          <div>
            {otherLive.slice(0, visibleLive).map((m) => (
              <MarketCard key={m.pda} market={m} />
            ))}
          </div>
          {visibleLive < otherLive.length && (
            <button
              onClick={() => setVisibleLive((v) => v + 60)}
              className="mt-4 min-h-11 w-full rounded-lg border border-line bg-surface px-4 py-3 text-sm font-bold text-body transition-colors duration-150 hover:border-zinc-500 hover:text-ink active:bg-surface-raised"
            >
              Show more ({otherLive.length - visibleLive} more live markets)
            </button>
          )}
        </section>
      )}

      {resolvedAll.length > 0 && (
        <section aria-label="Resolved markets" className="mt-6">
          <div className="border-b border-line pb-2">
            <h2 className="text-sm font-bold text-ink">
              Resolved{" "}
              <span className="font-mono font-semibold tabular-nums text-muted">
                {resolvedAll.length.toLocaleString()}
              </span>
            </h2>
          </div>
          <div>
            {resolvedAll.slice(0, visibleResolved).map((m) => (
              <MarketCard key={m.pda} market={m} />
            ))}
          </div>
          {visibleResolved < resolvedAll.length && (
            <button
              onClick={() => setVisibleResolved((v) => v + 20)}
              className="mt-4 min-h-11 w-full rounded-lg border border-line bg-surface px-4 py-3 text-sm font-bold text-body transition-colors duration-150 hover:border-zinc-500 hover:text-ink active:bg-surface-raised"
            >
              Show more ({resolvedAll.length - visibleResolved} more resolved markets)
            </button>
          )}
        </section>
      )}
    </div>
  );
}

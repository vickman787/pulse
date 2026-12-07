"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchAllMarkets, type MarketView } from "@/lib/pm-amm/client";
import { BUILDER_PUBKEY, POLL_MS } from "@/lib/pm-amm/constants";
import MarketCard from "@/components/MarketCard";

export default function HomePage() {
  const [markets, setMarkets] = useState<MarketView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  // Only render the first 60 live cards: the full list is 1,500+ cards and
  // re-rendering all of it every 20s is what makes the page feel like it
  // hangs on a phone. "Show more" loads the next 60.
  const [visibleLive, setVisibleLive] = useState(60);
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
  // markets they are invisible in the general list (buried by sort order —
  // the phone check found only 1 of 8 in the first 120 cards). The resolved
  // demos stay visible too, as proof the keeper resolves and pays out.
  const pulseLive = live.filter((m) => m.authority === BUILDER_PUBKEY);
  const pulseClosed = closed.filter((m) => m.authority === BUILDER_PUBKEY);
  const otherLive = live.filter((m) => m.authority !== BUILDER_PUBKEY);

  return (
    <div>
      <section className="rounded-3xl border border-zinc-800 bg-gradient-to-br from-lime-400/15 via-zinc-900 to-zinc-900 p-6 sm:p-8">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-lime-300">
          Solana devnet · pm-AMM · Pyth-resolved
        </p>
        <h1 className="mt-2 text-3xl font-black leading-tight sm:text-5xl">
          Bet the next move.
          <br />
          <span className="text-lime-400">Get paid in minutes.</span>
        </h1>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-zinc-300 sm:text-base">
          Short-duration crypto price markets: will BTC, SOL or ETH be above a
          target price by Friday — or in the next 10 minutes? Buy YES or NO in
          one tap with a burner wallet. A Pyth keeper resolves every market
          automatically when time runs out.
        </p>
        <div className="mt-5 flex flex-wrap gap-3 text-xs font-semibold">
          <span className="rounded-full bg-zinc-800 px-3 py-1.5 text-zinc-200">⚡ 1-tap trades, no wallet install</span>
          <span className="rounded-full bg-zinc-800 px-3 py-1.5 text-zinc-200">🤖 Pyth keeper auto-resolves</span>
          <span className="rounded-full bg-zinc-800 px-3 py-1.5 text-zinc-200">💵 1,000 mUSDC free on join</span>
        </div>
      </section>

      {error && markets === null && (
        <div className="mt-6 rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200">
          Couldn&apos;t load markets from devnet: {error}{" "}
          <button onClick={load} className="font-bold underline">Retry</button>
          <span className="text-red-300/70"> (devnet RPC hiccup — wait a few seconds and retry)</span>
        </div>
      )}

      {error && markets !== null && (
        <div className="mt-6 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200/90">
          Refresh failed ({error}) — showing the last good data
          {updatedAt && <> from {updatedAt.toLocaleTimeString()}</>}. Retrying
          automatically.{" "}
          <button onClick={load} className="font-bold underline">Retry now</button>
        </div>
      )}

      {markets === null && !error && (
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900/70" />
          ))}
        </div>
      )}

      {markets !== null && markets.length === 0 && (
        <div className="mt-6 rounded-2xl border border-dashed border-zinc-700 p-8 text-center">
          <p className="text-lg font-bold">No markets on devnet yet</p>
          <p className="mt-1 text-sm text-zinc-400">
            The seed script hasn&apos;t run yet. Markets are created with{" "}
            <code className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-xs">node scripts/seed-markets.cjs</code>{" "}
            — see STATUS.md.
          </p>
        </div>
      )}

      {(pulseLive.length > 0 || pulseClosed.length > 0) && (
        <>
          <div className="mt-8 flex items-baseline justify-between">
            <h2 className="text-lg font-black">
              Pulse markets <span className="text-lime-400">({pulseLive.length} live)</span>
            </h2>
            <span className="text-xs text-zinc-500">created by Pulse · Pyth-resolved</span>
          </div>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {pulseLive.map((m) => (
              <MarketCard key={m.pda} market={m} />
            ))}
          </div>
          {pulseClosed.length > 0 && (
            <>
              <p className="mt-4 text-xs font-bold uppercase tracking-[0.15em] text-zinc-400">
                Resolved by the keeper
              </p>
              <div className="mt-2 grid gap-4 sm:grid-cols-2">
                {pulseClosed.map((m) => (
                  <MarketCard key={m.pda} market={m} />
                ))}
              </div>
            </>
          )}
        </>
      )}

      {otherLive.length > 0 && (
        <>
          <div className="mt-8 flex items-baseline justify-between">
            <h2 className="text-lg font-black">
              Live markets <span className="text-lime-400">({otherLive.length})</span>
            </h2>
            {updatedAt && (
              <span className="text-xs text-zinc-500">
                updated {updatedAt.toLocaleTimeString()} · refreshes every 20s
              </span>
            )}
          </div>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {otherLive.slice(0, visibleLive).map((m) => (
              <MarketCard key={m.pda} market={m} />
            ))}
          </div>
          {visibleLive < otherLive.length && (
            <button
              onClick={() => setVisibleLive((v) => v + 60)}
              className="mt-4 w-full rounded-2xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm font-bold text-zinc-200 hover:border-lime-400/60 hover:text-lime-300"
            >
              Show more ({otherLive.length - visibleLive} more live markets)
            </button>
          )}
        </>
      )}

      {closed.length > 0 && (
        <>
          <h2 className="mt-8 text-lg font-black text-zinc-300">
            Ended &amp; resolved <span className="text-zinc-500">({closed.length})</span>
          </h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {closed.slice(0, 20).map((m) => (
              <MarketCard key={m.pda} market={m} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { POLL_MS } from "@/lib/pm-amm/constants";
import { formatUsd, shortAddress } from "@/lib/format";
import { solscanTx } from "@/lib/pm-amm/client";
import type { ActivityEvent } from "@/app/api/activity/route";

interface ActivityResponse {
  events: ActivityEvent[];
  updatedAt: string;
  source: string;
  error?: string;
}

function relativeTime(blockTime: number, nowSecs: number): string {
  const diff = Math.max(0, nowSecs - blockTime);
  if (diff < 60) return "just now";
  const m = Math.floor(diff / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m ago`;
  const d = Math.floor(h / 24);
  return `${d}d ${h % 24}h ago`;
}

/** Plain-language label for an event, with the side kept separate so the
 *  outcome color can carry it. */
function eventLabel(e: ActivityEvent): string {
  switch (e.type) {
    case "swap":
      return "Trade";
    case "resolve":
      return "Resolved";
    case "claim":
      return "Claim";
    case "create":
      return "Market created";
  }
}

export default function ActivityPage() {
  const [events, setEvents] = useState<ActivityEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [nowSecs, setNowSecs] = useState(() => Math.floor(Date.now() / 1000));
  const loadingRef = useRef(false);

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const res = await fetch("/api/activity", { cache: "no-store" });
      const body = (await res.json()) as ActivityResponse;
      if (!res.ok) throw new Error(body.error ?? `activity feed returned ${res.status}`);
      setEvents(body.events);
      setError(null);
      setUpdatedAt(new Date(body.updatedAt));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      loadingRef.current = false;
    }
  }, []);

  useEffect(() => {
    load();
    // Same 20s cadence as the market list, paused when the tab is hidden.
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, POLL_MS);
    // Keep the relative times fresh between polls.
    const clock = setInterval(() => setNowSecs(Math.floor(Date.now() / 1000)), 30_000);
    return () => {
      clearInterval(timer);
      clearInterval(clock);
    };
  }, [load]);

  return (
    <div>
      <h1 className="text-3xl font-extrabold sm:text-4xl">
        Activity<span className="text-muted">, on-chain</span>
      </h1>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-body sm:text-base">
        On-chain activity from Pulse markets on Solana devnet. Every row below
        is a real transaction on devnet, newest first, refreshed every 20
        seconds.
      </p>

      {updatedAt && events !== null && (
        <p className="mt-4 text-xs tabular-nums text-muted">
          updated {updatedAt.toLocaleTimeString()} · every 20s · {events.length} events
        </p>
      )}

      {error && events === null && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200"
        >
          Couldn&apos;t load activity from devnet: {error}{" "}
          <button onClick={load} className="min-h-11 rounded-lg px-2 font-bold underline">
            Retry
          </button>
          <span className="text-red-300/70"> (devnet RPC hiccup, wait a few seconds and retry)</span>
        </div>
      )}

      {error && events !== null && (
        <div
          aria-live="polite"
          className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200/90"
        >
          Refresh failed ({error}), showing the last good data
          {updatedAt && <> from {updatedAt.toLocaleTimeString()}</>}. Retrying
          automatically.{" "}
          <button onClick={load} className="min-h-8 rounded-lg px-1 font-bold underline">
            Retry now
          </button>
        </div>
      )}

      {events === null && !error && (
        <div className="mt-4" aria-label="Loading activity">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-[68px] animate-pulse border-b border-line bg-surface" />
          ))}
        </div>
      )}

      {events !== null && events.length === 0 && (
        <div className="mt-4 rounded-lg border border-dashed border-line p-8 text-center">
          <p className="text-base font-bold">No activity yet</p>
          <p className="mt-1 text-sm text-muted">
            No transactions have been found on Pulse markets yet. Trades,
            resolutions and claims will show up here as they happen on devnet.
          </p>
        </div>
      )}

      {events !== null && events.length > 0 && (
        <div className="mt-4">
          {events.map((e) => (
            <div
              key={e.signature}
              className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-line px-1 py-3 sm:px-2"
            >
              <div className="min-w-0 flex-1 basis-56">
                <Link
                  href={`/market/${e.marketPda}`}
                  className="text-balance text-[15px] font-semibold leading-snug text-ink hover:underline"
                >
                  {e.marketName}
                </Link>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
                  <span className="font-semibold text-body">{eventLabel(e)}</span>
                  {e.side && (
                    <span
                      className={
                        e.side === "yes"
                          ? "font-mono font-bold tabular-nums text-emerald-400"
                          : "font-mono font-bold tabular-nums text-rose-400"
                      }
                    >
                      {e.side === "yes" ? "Yes" : "No"}
                    </span>
                  )}
                  {e.amountUsdc !== null && (
                    <span className="font-mono tabular-nums text-body">
                      {formatUsd(e.amountUsdc)} mUSDC
                    </span>
                  )}
                  {e.trader && (
                    <a
                      href={`https://solscan.io/account/${e.trader}?cluster=devnet`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono tabular-nums hover:text-ink hover:underline"
                      title={e.trader}
                    >
                      {shortAddress(e.trader)}
                    </a>
                  )}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-3">
                <span className="text-xs tabular-nums text-muted">
                  {relativeTime(e.blockTime, nowSecs)}
                </span>
                <a
                  href={solscanTx(e.signature)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-9 items-center rounded-md border border-line bg-surface px-3 text-xs font-bold text-body transition-colors duration-150 hover:border-zinc-500 hover:text-ink"
                  aria-label={`View transaction ${e.signature} on Solscan`}
                >
                  Tx
                </a>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

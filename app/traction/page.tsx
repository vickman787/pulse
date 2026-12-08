"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { formatUsd } from "@/lib/format";
import type { TractionResponse } from "@/app/api/traction/route";

interface TractionBody extends Partial<TractionResponse> {
  error?: string;
}

const POLL_MS = 60_000;

function StatCard({
  label,
  value,
  unit,
  source,
  note,
}: {
  label: string;
  value: string;
  unit?: string;
  source: string;
  note?: string;
}) {
  return (
    <div className="rounded-lg bg-surface p-5 shadow-card">
      <p className="text-sm font-semibold text-body">{label}</p>
      <p className="mt-2 text-3xl font-extrabold tabular-nums sm:text-4xl">
        {value}
        {unit && <span className="ml-2 text-base font-bold text-muted">{unit}</span>}
      </p>
      <p className="mt-2 text-xs leading-relaxed text-muted">Source: {source}</p>
      {note && <p className="mt-1 text-xs leading-relaxed text-muted">{note}</p>}
    </div>
  );
}

export default function TractionPage() {
  const [data, setData] = useState<TractionResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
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
      setUpdatedAt(new Date(body.updatedAt as string));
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

  return (
    <div>
      <h1 className="text-3xl font-extrabold sm:text-4xl">
        Traction<span className="text-muted">, on-chain</span>
      </h1>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-body sm:text-base">
        Real usage of Pulse on Solana devnet. Every number below comes from
        real on-chain transactions, never invented, and each card names its
        source. All amounts are mUSDC, devnet play money with no real value.
      </p>

      {updatedAt && data !== null && (
        <p className="mt-4 text-xs tabular-nums text-muted">
          updated {updatedAt.toLocaleTimeString()} · every 60s ·{" "}
          {data.eventsScanned} on-chain events scanned
        </p>
      )}

      {error && data === null && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200"
        >
          Couldn&apos;t load traction from devnet: {error}{" "}
          <button onClick={load} className="min-h-11 rounded-lg px-2 font-bold underline">
            Retry
          </button>
          <span className="text-red-300/70"> (devnet RPC hiccup, wait a few seconds and retry)</span>
        </div>
      )}

      {error && data !== null && (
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

      {data === null && !error && (
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Loading traction">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-[148px] animate-pulse rounded-lg bg-surface" />
          ))}
        </div>
      )}

      {data !== null && (
        <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <StatCard
            label="Markets created"
            value={String(data.marketsCreated)}
            source="Seed manifest, data/markets.json"
            note={`${data.createEvents} creation transactions seen in the activity feed.`}
          />
          <StatCard
            label="Bets placed"
            value={String(data.betsPlaced)}
            source="Activity feed, on-chain swap transactions on manifest markets"
          />
          <StatCard
            label="Total volume"
            value={formatUsd(data.volumeUsdc)}
            unit="mUSDC"
            source="Activity feed, sum of swap amounts in mUSDC"
          />
          <StatCard
            label="Unique wallets"
            value={String(data.uniqueWallets)}
            source="Activity feed, distinct traders, creators and claimants"
          />
          <StatCard
            label="Faucet claims given"
            value={data.faucetClaims === null ? "Unavailable" : String(data.faucetClaims)}
            source="Builder wallet transfer history on devnet"
            note={
              data.faucetClaims === null
                ? `Faucet count could not be read right now (${data.faucetError ?? "devnet RPC hiccup"}), the other numbers are unaffected.`
                : `${data.faucetClaimants ?? 0} distinct wallets claimed. Each claim is one on-chain drip of 12 mUSDC plus 0.05 SOL from the builder wallet.`
            }
          />
          <StatCard
            label="Markets resolved"
            value={String(data.marketsResolved)}
            source="Activity feed, distinct markets with a resolve transaction"
            note={`${data.resolveEvents} resolutions and ${data.claimEvents} claims seen in the feed.`}
          />
        </div>
      )}

      <div className="mt-8 rounded-lg border border-line bg-surface p-5">
        <h2 className="text-lg font-bold">How these numbers are counted</h2>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-body">
          <li>
            Bets, volume, wallets and resolutions come from the activity feed,
            which scans the manifest markets on devnet and classifies real
            transactions. See the full event list on the{" "}
            <Link href="/activity" className="font-semibold text-ink underline">
              Activity
            </Link>{" "}
            page.
          </li>
          <li>
            Faucet claims are counted from the builder wallet&apos;s on-chain
            transfer history. Only a transaction that sends exactly 12 mUSDC
            plus 0.05 SOL to the same wallet counts as one claim.
          </li>
          <li>
            Markets created counts the seeded markets in the manifest. Markets
            created from the browser by other wallets are not in the manifest
            and do not appear in the activity feed, so they are not counted
            here. Bets, volume and wallets likewise cover manifest markets
            only.
          </li>
          <li>
            Everything here is Solana devnet. mUSDC is play money, the trades
            are real transactions but no real money moves.
          </li>
        </ul>
      </div>
    </div>
  );
}

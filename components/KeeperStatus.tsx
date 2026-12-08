"use client";

import { useCallback, useEffect, useState } from "react";

interface StatusBody {
  ok: boolean;
  lastRun: {
    at: string;
    durationMs: number;
    dryRun: boolean;
    markets: { marketId: string; name: string; action: string; reason: string; side?: string; signature?: string }[];
    error?: string;
  } | null;
  keeperConfigured: boolean;
  note: string;
}

export default function KeeperStatus() {
  const [status, setStatus] = useState<StatusBody | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/keeper/status");
      setStatus(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const runNow = async () => {
    setRunning(true);
    setError(null);
    try {
      await fetch("/api/keeper", { method: "POST" });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-extrabold">Keeper status</h2>
        <button
          onClick={runNow}
          disabled={running}
          className="min-h-11 rounded-lg bg-white px-4 py-2 text-sm font-bold text-black transition-colors duration-150 hover:bg-zinc-200 disabled:opacity-50 active:scale-[0.98]"
        >
          {running ? "Running…" : "Run keeper now"}
        </button>
      </div>

      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}

      {!status ? (
        <p className="mt-3 text-sm text-muted">Loading…</p>
      ) : (
        <div className="mt-3 space-y-2 text-sm">
          <p>
            <span className="text-muted">Signing key configured: </span>
            <span className={status.keeperConfigured ? "font-bold text-emerald-400" : "font-bold text-amber-300"}>
              {status.keeperConfigured ? "yes, keeper can resolve on-chain" : "no, runs are dry-runs (reports only)"}
            </span>
          </p>
          {status.lastRun ? (
            <>
              <p>
                <span className="text-muted">Last run: </span>
                <span className="font-mono tabular-nums">{new Date(status.lastRun.at).toLocaleString()}</span>
                <span className="text-muted"> ({status.lastRun.durationMs} ms{status.lastRun.dryRun ? ", dry run" : ""})</span>
              </p>
              {status.lastRun.error && <p className="text-amber-300">{status.lastRun.error}</p>}
              {status.lastRun.markets.length === 0 ? (
                <p className="text-muted">No markets were due for resolution on the last run.</p>
              ) : (
                <ul className="space-y-1.5">
                  {status.lastRun.markets.map((m) => (
                    <li key={m.marketId} className="rounded-lg bg-surface-sunken p-3">
                      <span className="font-bold">#{m.marketId} {m.name}</span>
                      <span className="ml-2 rounded-full bg-zinc-800 px-2 py-0.5 text-xs font-bold">{m.action}</span>
                      <span className="block text-xs text-muted">{m.reason}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className="text-muted">{status.note}</p>
          )}
        </div>
      )}
    </div>
  );
}

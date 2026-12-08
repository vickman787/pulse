"use client";

/**
 * Creator resolve: shown only when the market has expired, is not
 * resolved, and the active wallet is the market authority (creator).
 * Only the authority can call resolveMarket on-chain, so anyone else
 * never sees this box (the keeper "Resolve now" path in TradePanel
 * remains the fallback for everyone else).
 *
 * The winning side comes from the same source the chart uses:
 * GET /api/price-history?pda=&name= returns the market's target and the
 * live price. YES wins iff the live price is above the target, NO
 * otherwise, including the exact tie where NO wins (same rule as the
 * keeper in lib/keeper/run.ts).
 */
import { useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { useActiveWallet } from "@/lib/pm-amm/useActiveWallet";
import { resolveMarket, signatureFromError, solscanTx, type MarketView } from "@/lib/pm-amm/client";
import { formatUsd } from "@/lib/format";
import { ArrowUpRightIcon } from "@/components/icons";

export default function CreatorResolve({
  view,
  onResolved,
}: {
  view: MarketView;
  onResolved: () => void;
}) {
  const { publicKey, client } = useActiveWallet({ storageKey: "pulse-burner" });
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [outcome, setOutcome] = useState<{
    side: "yes" | "no";
    price: number;
    target: number;
    asset: string;
    source: string;
  } | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string; sig?: string } | null>(null);

  const isAuthority = !!publicKey && publicKey.toBase58() === view.authority;
  if (!view.expired || view.resolved || !isAuthority) return null;

  const checkOutcome = async () => {
    setChecking(true);
    setMessage(null);
    setOutcome(null);
    try {
      const url = `/api/price-history?pda=${encodeURIComponent(view.pda)}&name=${encodeURIComponent(view.name)}`;
      const res = await fetch(url);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? `price check failed (${res.status})`);
      const price = Number(body.live?.price);
      const target = Number(body.target);
      if (!Number.isFinite(price) || !Number.isFinite(target) || target <= 0) {
        throw new Error("price check returned no usable live price or target.");
      }
      // YES wins iff price > target; a tie (price === target) is NO,
      // matching the keeper rule.
      setOutcome({
        side: price > target ? "yes" : "no",
        price,
        target,
        asset: String(body.asset ?? ""),
        source: String(body.live?.source ?? body.liveSource ?? "unknown"),
      });
    } catch (e) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setChecking(false);
    }
  };

  const doResolve = async () => {
    if (!client || !outcome) return;
    setBusy(true);
    setMessage(null);
    try {
      const sig = await resolveMarket(client, new PublicKey(view.pda), outcome.side);
      setMessage({
        kind: "ok",
        text: `Resolved ${outcome.side.toUpperCase()} (live ${outcome.asset} $${formatUsd(outcome.price)} vs target $${formatUsd(outcome.target)}).`,
        sig,
      });
      onResolved();
    } catch (e) {
      setMessage({
        kind: "err",
        text: e instanceof Error ? e.message : String(e),
        sig: signatureFromError(e) ?? undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-5">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Resolve as creator</h2>
      <p className="mt-2 text-sm leading-relaxed text-body">
        This market ended and you created it, so only your wallet can resolve
        it on-chain. The outcome comes from the live price against the target
        in the market name.
      </p>

      {!outcome && (
        <button
          onClick={checkOutcome}
          disabled={checking}
          className="mt-3 min-h-11 w-full rounded-xl border border-zinc-600 py-2.5 text-sm font-bold text-zinc-200 transition-colors duration-150 hover:bg-white/5 disabled:opacity-40 active:scale-[0.98]"
        >
          {checking ? "Checking live price…" : "Check outcome"}
        </button>
      )}

      {outcome && (
        <div className="mt-3 rounded-lg bg-surface-sunken p-3 text-sm">
          <div className="flex justify-between gap-3">
            <span className="text-muted">Live {outcome.asset} price</span>
            <span className="font-mono font-bold tabular-nums text-ink">${formatUsd(outcome.price)}</span>
          </div>
          <div className="mt-1 flex justify-between gap-3">
            <span className="text-muted">Target</span>
            <span className="font-mono tabular-nums text-body">${formatUsd(outcome.target)}</span>
          </div>
          <div className="mt-1 flex justify-between gap-3">
            <span className="text-muted">Price source</span>
            <span className="font-mono tabular-nums text-body">{outcome.source}</span>
          </div>
          <p className="mt-2 font-bold text-ink">
            {outcome.side === "yes"
              ? `Price is above the target, YES wins.`
              : `Price is at or below the target, NO wins.`}
          </p>
          <button
            onClick={doResolve}
            disabled={busy}
            className="mt-3 min-h-11 w-full rounded-xl bg-white py-2.5 text-sm font-bold text-black transition-colors duration-150 hover:bg-zinc-200 disabled:opacity-40 active:scale-[0.98]"
          >
            {busy ? "Resolving on devnet…" : `Resolve ${outcome.side.toUpperCase()}`}
          </button>
        </div>
      )}

      {message && (
        <div
          aria-live="polite"
          role={message.kind === "err" ? "alert" : undefined}
          className={`mt-3 rounded-lg p-3 text-sm ${message.kind === "ok" ? "bg-emerald-400/10 text-emerald-200" : "bg-red-500/10 text-red-300"}`}
        >
          {message.text}{" "}
          {message.sig && (
            <a href={solscanTx(message.sig)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-semibold underline">
              View on Solscan
              <ArrowUpRightIcon className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}

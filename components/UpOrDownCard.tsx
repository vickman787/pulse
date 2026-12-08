"use client";

/**
 * Up or Down card: the 5-minute market in one compact card, in the style of
 * the short-duration price markets the user showed us — live ticking price,
 * a mini price chart with the strike line, a live mm:ss countdown, and the
 * Up (YES) / Down (NO) split front and center with one-tap trade buttons.
 *
 * Trading reuses the app's own path exactly: the active wallet (connected
 * Phantom/Solflare, else the burner) and buyOutcome with the copied
 * quoteSwap/minOutput helpers. One tap buys 5 mUSDC of the chosen side.
 * The MarketAccount is fetched lazily on the first trade tap, so the
 * homepage does not pay an extra RPC call per card on load.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { PublicKey } from "@solana/web3.js";
import { useActiveWallet } from "@/lib/pm-amm/useActiveWallet";
import {
  buyOutcome,
  fetchMarketByPda,
  solscanTx,
  type MarketView,
} from "@/lib/pm-amm/client";
import { formatPct } from "@/lib/format";
import PriceChart from "@/components/PriceChart";
import { ArrowUpRightIcon } from "@/components/icons";

const TRADE_AMOUNT = 5;

function formatCountdown(secondsLeft: number): string {
  if (secondsLeft <= 0) return "00:00";
  const m = Math.floor(secondsLeft / 60);
  const s = secondsLeft % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function UpOrDownCard({ market }: { market: MarketView }) {
  const { publicKey, client, status, refresh } = useActiveWallet({
    storageKey: "pulse-burner",
  });
  // Tick every second so the countdown moves live between 20s polls.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const [busySide, setBusySide] = useState<"yes" | "no" | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string; sig?: string } | null>(null);

  const marketPda = useMemo(() => new PublicKey(market.pda), [market.pda]);
  const secondsLeft = Math.max(0, market.endTs - Math.floor(nowMs / 1000));
  const tradable = !market.resolved && !market.expired && secondsLeft > 0;
  const walletReady = status === "ready" && !!client && !!publicKey;
  const yesPct = market.yesPrice * 100;

  const doTrade = useCallback(
    async (side: "yes" | "no") => {
      if (!client || !publicKey || busySide) return;
      setBusySide(side);
      setMessage(null);
      try {
        // The quote needs the on-chain account; fetch it on demand.
        const row = await fetchMarketByPda(marketPda);
        if (!row) throw new Error("Could not load this market from devnet right now, please retry.");
        const res = await buyOutcome(client, row.account, marketPda, side, TRADE_AMOUNT);
        setMessage({
          kind: "ok",
          text: `Bought ${side === "yes" ? "Up" : "Down"}, quoted ~${res.quotedOut.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${side.toUpperCase()}.`,
          sig: res.signature,
        });
        await refresh();
      } catch (e) {
        setMessage({ kind: "err", text: e instanceof Error ? e.message : String(e) });
      } finally {
        setBusySide(null);
      }
    },
    [client, publicKey, busySide, marketPda, refresh],
  );

  return (
    <article className="rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
            Up or Down · 5 min
          </p>
          <Link
            href={`/market/${market.pda}`}
            className="mt-1 block truncate text-base font-extrabold leading-tight text-ink hover:underline"
          >
            {market.name}
          </Link>
        </div>
        {market.resolved ? (
          <span className="shrink-0 rounded-full bg-zinc-700/60 px-2.5 py-1 text-[11px] font-bold tracking-wide text-zinc-200">
            RESOLVED · {market.winner === "yes" ? "UP" : "DOWN"} WON
          </span>
        ) : (
          <span
            className={`shrink-0 rounded-full border px-2.5 py-1 font-mono text-sm font-bold tabular-nums ${
              secondsLeft <= 60
                ? "border-rose-400/40 bg-rose-400/10 text-rose-300"
                : "border-line bg-surface-sunken text-body"
            }`}
            aria-label={`${formatCountdown(secondsLeft)} left`}
          >
            {formatCountdown(secondsLeft)}
          </span>
        )}
      </div>

      <PriceChart
        pda={market.pda}
        name={market.name}
        compact
        outcomeLabels={{ up: "Up", down: "Down" }}
      />

      {/* Up / Down split */}
      <div className="mt-4">
        <div className="flex items-end justify-between">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">Up</span>
            <span className="ml-2 font-mono text-3xl font-bold tabular-nums text-emerald-400">
              {formatPct(market.yesPrice)}
            </span>
          </div>
          <div className="text-right">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">Down</span>
            <span className="ml-2 font-mono text-3xl font-bold tabular-nums text-rose-400">
              {formatPct(1 - market.yesPrice)}
            </span>
          </div>
        </div>
        <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-surface-sunken">
          <div
            className="bg-emerald-400 transition-[width] duration-300 ease-out"
            style={{ width: `${yesPct}%` }}
          />
          <div className="flex-1 bg-rose-400" />
        </div>
        <p className="mt-2 text-xs text-muted">
          Up wins if the price is above the strike when the clock hits zero, otherwise Down wins.
        </p>
      </div>

      {tradable ? (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            onClick={() => void doTrade("yes")}
            disabled={!walletReady || busySide !== null}
            className="min-h-12 rounded-xl border-2 border-emerald-400 bg-emerald-400/10 py-2.5 text-sm font-bold text-emerald-300 transition-colors duration-150 hover:bg-emerald-400/20 disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.98]"
          >
            {busySide === "yes" ? "Confirming…" : `Buy Up (${TRADE_AMOUNT} mUSDC)`}
          </button>
          <button
            onClick={() => void doTrade("no")}
            disabled={!walletReady || busySide !== null}
            className="min-h-12 rounded-xl border-2 border-rose-400 bg-rose-400/10 py-2.5 text-sm font-bold text-rose-300 transition-colors duration-150 hover:bg-rose-400/20 disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.98]"
          >
            {busySide === "no" ? "Confirming…" : `Buy Down (${TRADE_AMOUNT} mUSDC)`}
          </button>
        </div>
      ) : (
        <p className="mt-4 rounded-lg bg-surface-sunken px-3 py-2.5 text-center text-sm text-muted">
          {market.resolved
            ? `This market resolved ${market.winner === "yes" ? "Up" : "Down"}.`
            : "Market ended, waiting on the keeper."}
        </p>
      )}

      {!walletReady && tradable && (
        <p className="mt-2 text-center text-[11px] text-muted">Waiting for wallet…</p>
      )}

      {message && (
        <div
          aria-live="polite"
          role={message.kind === "err" ? "alert" : undefined}
          className={`mt-3 rounded-lg p-3 text-sm ${message.kind === "ok" ? "bg-emerald-400/10 text-emerald-200" : "bg-red-500/10 text-red-300"}`}
        >
          {message.text}{" "}
          {message.sig && (
            <a
              href={solscanTx(message.sig)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 font-semibold underline"
            >
              View on Solscan
              <ArrowUpRightIcon className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      )}
    </article>
  );
}

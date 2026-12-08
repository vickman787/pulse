"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import type { MarketAccount } from "@pm-amm/sdk";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useActiveWallet } from "@/lib/pm-amm/useActiveWallet";
import {
  buyOutcome,
  claimWinnings,
  fetchPosition,
  sellOutcome,
  signatureFromError,
  solscanTx,
  type MarketView,
  type Position,
} from "@/lib/pm-amm/client";
import { minOutput, quoteSwap } from "@/lib/pm-amm/pm-amm-helpers";
import { formatPct, formatUsd, shortAddress } from "@/lib/format";
import { ArrowUpRightIcon } from "@/components/icons";

const PRESETS = [1, 5, 10, 25];

export default function TradePanel({
  view,
  account,
  onTraded,
}: {
  view: MarketView;
  account: MarketAccount;
  onTraded: () => void;
}) {
  // Active wallet: a connected Phantom/Solflare wallet signs trades when one
  // is connected; otherwise the auto-created burner wallet (same as before).
  const { publicKey, client, balances, status, source, refresh } = useActiveWallet({
    storageKey: "pulse-burner",
  });
  const { setVisible: openWalletModal } = useWalletModal();
  const [tab, setTab] = useState<"buy" | "sell">("buy");
  const [side, setSide] = useState<"yes" | "no">("yes");
  const [amount, setAmount] = useState("5");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string; sig?: string } | null>(null);
  const [position, setPosition] = useState<Position | null>(null);
  const [keeperMsg, setKeeperMsg] = useState<string | null>(null);

  const marketPda = useMemo(() => new PublicKey(view.pda), [view.pda]);
  const amountNum = Number(amount) || 0;
  const tradable = !view.resolved && !view.expired;

  const loadPosition = useCallback(async () => {
    if (!publicKey) return;
    try {
      setPosition(await fetchPosition(marketPda, publicKey));
    } catch {
      /* positions are best-effort; trading still works */
    }
  }, [marketPda, publicKey]);

  useEffect(() => {
    loadPosition();
  }, [loadPosition]);

  // Live quote via the copied helper (fee-aware, accrual-corrected).
  const quote = useMemo(() => {
    if (!tradable || amountNum <= 0) return null;
    try {
      if (tab === "buy") {
        const q = quoteSwap(account, side === "yes" ? "usdcToYes" : "usdcToNo", Math.round(amountNum * 1_000_000));
        return { out: q.out / 1_000_000, fee: q.fee / 1_000_000, minOut: minOutput(q) / 1_000_000, label: side.toUpperCase() };
      }
      const q = quoteSwap(account, side === "yes" ? "yesToUsdc" : "noToUsdc", Math.round(amountNum * 1_000_000));
      return { out: q.out / 1_000_000, fee: q.fee / 1_000_000, minOut: minOutput(q) / 1_000_000, label: "mUSDC" };
    } catch {
      return null;
    }
  }, [account, amountNum, side, tab, tradable]);

  const doTrade = async () => {
    if (!client || !publicKey) return;
    if (amountNum <= 0) {
      setMessage({ kind: "err", text: "Enter an amount above 0." });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const res =
        tab === "buy"
          ? await buyOutcome(client, account, marketPda, side, amountNum)
          : await sellOutcome(client, account, marketPda, side, amountNum);
      setMessage({
        kind: "ok",
        text: `${tab === "buy" ? "Bought" : "Sold"}, quoted ~${formatUsd(res.quotedOut)} ${tab === "buy" ? side.toUpperCase() : "mUSDC"}.`,
        sig: res.signature,
      });
      await Promise.all([refresh(), loadPosition()]);
      onTraded();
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

  const doClaim = async () => {
    if (!client) return;
    setBusy(true);
    setMessage(null);
    try {
      const sig = await claimWinnings(client, marketPda);
      setMessage({ kind: "ok", text: "Winnings claimed.", sig });
      await Promise.all([refresh(), loadPosition()]);
      onTraded();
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

  const triggerKeeper = async () => {
    setKeeperMsg("Running keeper…");
    try {
      const res = await fetch("/api/keeper", { method: "POST" });
      const body = await res.json();
      // Match by PDA (canonical): market ids are u64 strings now, and a
      // numeric === would break for ids > 2^53-1.
      const mine = body.run?.markets?.find(
        (m: { pda: string }) => m.pda === view.pda,
      );
      setKeeperMsg(
        mine
          ? `Keeper: ${mine.action}, ${mine.reason}${mine.signature ? ` (tx ${mine.signature.slice(0, 8)}…)` : ""}`
          : (body.run?.error ?? "Keeper ran, this market was not due or had no manifest entry."),
      );
      onTraded();
    } catch (e) {
      setKeeperMsg(`Keeper failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const walletReady = status === "ready" && !!client && !!publicKey;
  const held = side === "yes" ? (position?.yes ?? 0) : (position?.no ?? 0);

  return (
    <div className="rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-5">
      {/* Tabs */}
      <div className="flex gap-2" role="group" aria-label="Trade action">
        {(["buy", "sell"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            aria-pressed={tab === t}
            className={`min-h-11 flex-1 rounded-lg py-2 text-sm font-bold capitalize transition-colors duration-150 active:scale-[0.98] ${
              tab === t ? "bg-white text-black" : "bg-surface-sunken text-body hover:bg-zinc-800"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Side toggle */}
      <div className="mt-4 grid grid-cols-2 gap-2" role="group" aria-label="Outcome">
        <button
          onClick={() => setSide("yes")}
          aria-pressed={side === "yes"}
          className={`rounded-lg border-2 py-3 transition-colors duration-150 active:scale-[0.98] ${side === "yes" ? "border-emerald-400 bg-emerald-400/10" : "border-line bg-surface-sunken"}`}
        >
          <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400">Yes</div>
          <div className="font-mono text-xl font-bold tabular-nums text-emerald-400">{formatPct(view.yesPrice)}</div>
        </button>
        <button
          onClick={() => setSide("no")}
          aria-pressed={side === "no"}
          className={`rounded-lg border-2 py-3 transition-colors duration-150 active:scale-[0.98] ${side === "no" ? "border-rose-400 bg-rose-400/10" : "border-line bg-surface-sunken"}`}
        >
          <div className="text-xs font-semibold uppercase tracking-wider text-rose-400">No</div>
          <div className="font-mono text-xl font-bold tabular-nums text-rose-400">{formatPct(1 - view.yesPrice)}</div>
        </button>
      </div>

      {/* Amount */}
      <label htmlFor="trade-amount" className="mt-4 block text-xs font-semibold uppercase tracking-wider text-muted">
        {tab === "buy" ? "Amount (mUSDC)" : `Amount (${side.toUpperCase()} tokens)`}
      </label>
      <div className="mt-1.5 flex gap-2">
        <input
          id="trade-amount"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
          className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2.5 font-mono text-lg tabular-nums text-ink outline-none transition-colors duration-150 focus:border-zinc-400"
        />
        <span className="shrink-0 self-center text-xs tabular-nums text-muted">
          {tab === "buy"
            ? `bal ${balances?.usdc.toLocaleString() ?? "…"}`
            : `you hold ${formatUsd(held)}`}
        </span>
      </div>
      <div className="mt-2 flex gap-2" role="group" aria-label="Amount presets">
        {PRESETS.map((p) => (
          <button
            key={p}
            onClick={() => setAmount(String(p))}
            aria-pressed={amount === String(p)}
            className={`min-h-11 rounded-lg px-3 py-1 text-xs font-bold transition-colors duration-150 active:scale-[0.98] ${amount === String(p) ? "bg-white text-black" : "bg-surface-sunken text-body hover:bg-zinc-800"}`}
          >
            {p}
          </button>
        ))}
        <button
          onClick={() => setAmount(tab === "buy" ? String(Math.floor(balances?.usdc ?? 0)) : String(held))}
          className="min-h-11 rounded-lg bg-surface-sunken px-3 py-1 text-xs font-bold text-body transition-colors duration-150 hover:bg-zinc-800 active:scale-[0.98]"
        >
          MAX
        </button>
      </div>

      {/* Quote */}
      <div className="mt-4 space-y-1 rounded-lg bg-surface-sunken p-3 text-sm">
        {quote ? (
          <>
            <div className="flex justify-between gap-3">
              <span className="text-muted">You receive (approx)</span>
              <span className="font-mono font-bold tabular-nums text-ink">
                ~{formatUsd(quote.out)} {quote.label}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted">Fee (2%)</span>
              <span className="font-mono tabular-nums text-body">{formatUsd(quote.fee)} mUSDC</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted">Min. received (1% slippage)</span>
              <span className="font-mono tabular-nums text-body">{formatUsd(quote.minOut)} {quote.label}</span>
            </div>
          </>
        ) : (
          <p className="text-muted">
            {tradable ? "Enter an amount to see your exact quote." : "Market is closed, no more trading."}
          </p>
        )}
      </div>

      {/* Action */}
      <button
        onClick={doTrade}
        disabled={!walletReady || !tradable || busy || amountNum <= 0 || (tab === "sell" && held <= 0)}
        className="mt-4 min-h-12 w-full rounded-xl bg-white py-3 text-base font-bold text-black transition-colors duration-150 hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.98]"
      >
        {busy
          ? "Confirming on devnet…"
          : !walletReady
            ? "Waiting for wallet…"
            : !tradable
              ? "Market closed"
              : tab === "buy"
                ? `Buy ${side.toUpperCase()} (${amountNum || "0"} mUSDC)`
                : `Sell ${amountNum || "0"} ${side.toUpperCase()}`}
      </button>

      {/* No usable wallet yet (e.g. faucet capped the burner): offer a real wallet. */}
      {!walletReady && (
        <button
          onClick={() => openWalletModal(true)}
          className="mt-2 min-h-11 w-full rounded-xl border border-zinc-600 py-2.5 text-sm font-bold text-zinc-200 transition-colors duration-150 hover:bg-white/5 active:scale-[0.98]"
        >
          Connect Wallet to trade with Phantom / Solflare instead
        </button>
      )}
      {walletReady && publicKey && (
        <p className="mt-2 text-center text-[11px] text-muted">
          Signing with {source === "connected" ? "connected wallet" : "burner wallet"} ·{" "}
          <span className="font-mono">{shortAddress(publicKey.toBase58())}</span>
        </p>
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

      {/* Position + claim */}
      <div className="mt-5 border-t border-line pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">Your position</h3>
        <div className="mt-2 flex justify-between text-sm">
          <span className="text-body">YES tokens</span>
          <span className="font-mono font-bold tabular-nums text-emerald-400">{formatUsd(position?.yes ?? 0)}</span>
        </div>
        <div className="mt-1 flex justify-between text-sm">
          <span className="text-body">NO tokens</span>
          <span className="font-mono font-bold tabular-nums text-rose-400">{formatUsd(position?.no ?? 0)}</span>
        </div>
        {view.resolved && (position?.claimableUsdc ?? 0) > 0 && (
          <button
            onClick={doClaim}
            disabled={!walletReady || busy}
            className="mt-3 min-h-11 w-full rounded-xl bg-amber-400 py-2.5 font-bold text-black transition-colors duration-150 hover:bg-amber-300 disabled:opacity-40 active:scale-[0.98]"
          >
            Claim {formatUsd(position!.claimableUsdc)} mUSDC winnings
          </button>
        )}
        {view.resolved && (position?.claimableUsdc ?? 0) === 0 && (
          <p className="mt-2 text-xs text-muted">This market resolved {view.winner?.toUpperCase()}, you hold no winning tokens.</p>
        )}
      </div>

      {/* Manual resolution backup */}
      {view.expired && !view.resolved && (
        <div className="mt-4 rounded-lg border border-amber-400/30 bg-amber-400/5 p-3">
          <p className="text-xs leading-snug text-amber-200">
            Market ended and is waiting on the keeper (Pyth price check, runs every minute).
          </p>
          <button
            onClick={triggerKeeper}
            className="mt-2 min-h-11 w-full rounded-lg border border-amber-400/60 py-2 text-sm font-bold text-amber-200 transition-colors duration-150 hover:bg-amber-400/10 active:scale-[0.98]"
          >
            Resolve now (run keeper)
          </button>
          {keeperMsg && <p className="mt-2 text-xs text-body">{keeperMsg}</p>}
        </div>
      )}
    </div>
  );
}

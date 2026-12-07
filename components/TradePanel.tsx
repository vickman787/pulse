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
  solscanTx,
  type MarketView,
  type Position,
} from "@/lib/pm-amm/client";
import { minOutput, quoteSwap } from "@/lib/pm-amm/pm-amm-helpers";
import { formatPct, formatUsd, shortAddress } from "@/lib/format";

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
        text: `${tab === "buy" ? "Bought" : "Sold"} — quoted ~${formatUsd(res.quotedOut)} ${tab === "buy" ? side.toUpperCase() : "mUSDC"}.`,
        sig: res.signature,
      });
      await Promise.all([refresh(), loadPosition()]);
      onTraded();
    } catch (e) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : String(e) });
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
      setMessage({ kind: "err", text: e instanceof Error ? e.message : String(e) });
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
          ? `Keeper: ${mine.action} — ${mine.reason}${mine.signature ? ` (tx ${mine.signature.slice(0, 8)}…)` : ""}`
          : (body.run?.error ?? "Keeper ran — this market was not due or had no manifest entry."),
      );
      onTraded();
    } catch (e) {
      setKeeperMsg(`Keeper failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const walletReady = status === "ready" && !!client && !!publicKey;
  const held = side === "yes" ? (position?.yes ?? 0) : (position?.no ?? 0);

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 sm:p-5">
      {/* Tabs */}
      <div className="flex gap-2">
        {(["buy", "sell"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`flex-1 rounded-lg py-2 text-sm font-bold capitalize ${
              tab === t ? "bg-lime-400 text-black" : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Side toggle */}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button
          onClick={() => setSide("yes")}
          className={`rounded-xl border-2 py-3 ${side === "yes" ? "border-lime-400 bg-lime-400/10" : "border-zinc-700 bg-zinc-800/50"}`}
        >
          <div className="text-xs font-semibold uppercase tracking-wider text-lime-300">Yes</div>
          <div className="font-mono text-xl font-bold text-lime-300">{formatPct(view.yesPrice)}</div>
        </button>
        <button
          onClick={() => setSide("no")}
          className={`rounded-xl border-2 py-3 ${side === "no" ? "border-rose-400 bg-rose-400/10" : "border-zinc-700 bg-zinc-800/50"}`}
        >
          <div className="text-xs font-semibold uppercase tracking-wider text-rose-300">No</div>
          <div className="font-mono text-xl font-bold text-rose-300">{formatPct(1 - view.yesPrice)}</div>
        </button>
      </div>

      {/* Amount */}
      <label className="mt-4 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
        {tab === "buy" ? "Amount (mUSDC)" : `Amount (${side.toUpperCase()} tokens)`}
      </label>
      <div className="mt-1.5 flex gap-2">
        <input
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
          className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 font-mono text-lg text-zinc-50 outline-none focus:border-lime-400"
        />
        <span className="shrink-0 self-center text-xs text-zinc-400">
          {tab === "buy"
            ? `bal ${balances?.usdc.toLocaleString() ?? "…"}`
            : `you hold ${formatUsd(held)}`}
        </span>
      </div>
      <div className="mt-2 flex gap-2">
        {PRESETS.map((p) => (
          <button
            key={p}
            onClick={() => setAmount(String(p))}
            className={`rounded-md px-3 py-1 text-xs font-bold ${amount === String(p) ? "bg-lime-400 text-black" : "bg-zinc-800 text-zinc-300"}`}
          >
            {p}
          </button>
        ))}
        <button
          onClick={() => setAmount(tab === "buy" ? String(Math.floor(balances?.usdc ?? 0)) : String(held))}
          className="rounded-md bg-zinc-800 px-3 py-1 text-xs font-bold text-zinc-300"
        >
          MAX
        </button>
      </div>

      {/* Quote */}
      <div className="mt-4 space-y-1 rounded-xl bg-zinc-950/70 p-3 text-sm">
        {quote ? (
          <>
            <div className="flex justify-between">
              <span className="text-zinc-400">You receive (approx)</span>
              <span className="font-mono font-bold text-zinc-100">
                ~{formatUsd(quote.out)} {quote.label}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-400">Fee (2%)</span>
              <span className="font-mono text-zinc-300">{formatUsd(quote.fee)} mUSDC</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-400">Min. received (1% slippage)</span>
              <span className="font-mono text-zinc-300">{formatUsd(quote.minOut)} {quote.label}</span>
            </div>
          </>
        ) : (
          <p className="text-zinc-500">
            {tradable ? "Enter an amount to see your exact quote." : "Market is closed — no more trading."}
          </p>
        )}
      </div>

      {/* Action */}
      <button
        onClick={doTrade}
        disabled={!walletReady || !tradable || busy || amountNum <= 0 || (tab === "sell" && held <= 0)}
        className="mt-4 w-full rounded-xl bg-lime-400 py-3 text-base font-bold text-black transition hover:bg-lime-300 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {busy
          ? "Confirming on devnet…"
          : !walletReady
            ? "Waiting for wallet…"
            : !tradable
              ? "Market closed"
              : tab === "buy"
                ? `Buy ${side.toUpperCase()} — ${amountNum || "—"} mUSDC`
                : `Sell ${amountNum || "—"} ${side.toUpperCase()}`}
      </button>

      {/* No usable wallet yet (e.g. faucet capped the burner): offer a real wallet. */}
      {!walletReady && (
        <button
          onClick={() => openWalletModal(true)}
          className="mt-2 w-full rounded-xl border border-lime-400/60 py-2.5 text-sm font-bold text-lime-300 hover:bg-lime-400/10"
        >
          Connect Wallet — trade with Phantom / Solflare instead
        </button>
      )}
      {walletReady && publicKey && (
        <p className="mt-2 text-center text-[11px] text-zinc-500">
          Signing with {source === "connected" ? "connected wallet" : "burner wallet"} ·{" "}
          <span className="font-mono">{shortAddress(publicKey.toBase58())}</span>
        </p>
      )}

      {message && (
        <div
          className={`mt-3 rounded-xl p-3 text-sm ${message.kind === "ok" ? "bg-lime-400/10 text-lime-200" : "bg-red-500/10 text-red-300"}`}
        >
          {message.text}{" "}
          {message.sig && (
            <a href={solscanTx(message.sig)} target="_blank" rel="noreferrer" className="underline">
              View on Solscan ↗
            </a>
          )}
        </div>
      )}

      {/* Position + claim */}
      <div className="mt-5 border-t border-zinc-800 pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Your position</h3>
        <div className="mt-2 flex justify-between text-sm">
          <span className="text-zinc-300">YES tokens</span>
          <span className="font-mono font-bold text-lime-300">{formatUsd(position?.yes ?? 0)}</span>
        </div>
        <div className="mt-1 flex justify-between text-sm">
          <span className="text-zinc-300">NO tokens</span>
          <span className="font-mono font-bold text-rose-300">{formatUsd(position?.no ?? 0)}</span>
        </div>
        {view.resolved && (position?.claimableUsdc ?? 0) > 0 && (
          <button
            onClick={doClaim}
            disabled={!walletReady || busy}
            className="mt-3 w-full rounded-xl bg-amber-400 py-2.5 font-bold text-black hover:bg-amber-300 disabled:opacity-40"
          >
            Claim {formatUsd(position!.claimableUsdc)} mUSDC winnings
          </button>
        )}
        {view.resolved && (position?.claimableUsdc ?? 0) === 0 && (
          <p className="mt-2 text-xs text-zinc-500">This market resolved {view.winner?.toUpperCase()} — you hold no winning tokens.</p>
        )}
      </div>

      {/* Manual resolution backup */}
      {view.expired && !view.resolved && (
        <div className="mt-4 rounded-xl border border-amber-400/30 bg-amber-400/5 p-3">
          <p className="text-xs leading-snug text-amber-200">
            Market ended and is waiting on the keeper (Pyth price check, runs every minute).
          </p>
          <button
            onClick={triggerKeeper}
            className="mt-2 w-full rounded-lg border border-amber-400/60 py-2 text-sm font-bold text-amber-200 hover:bg-amber-400/10"
          >
            Resolve now (run keeper)
          </button>
          {keeperMsg && <p className="mt-2 text-xs text-zinc-300">{keeperMsg}</p>}
        </div>
      )}
    </div>
  );
}

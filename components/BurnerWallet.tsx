"use client";

import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useBurnerWallet } from "@/lib/pm-amm/useBurnerWallet";
import { ensureFunded } from "@/lib/pm-amm/burner";
import { shortAddress } from "@/lib/format";

/**
 * Header wallet chip: auto-creates a browser burner keypair on first visit,
 * auto-funds it via the pm-AMM faucet (1,000 mUSDC + devnet SOL), shows
 * balances. DEVNET ONLY — the key lives in localStorage.
 *
 * When a real wallet (Phantom/Solflare) is connected, the burner stands by:
 * trades sign with the connected wallet, so a faucet error on the burner is
 * shown as a muted note instead of the red error pill.
 */
export default function BurnerWallet() {
  const { publicKey, connection, balances, status, error, refresh, exportKey, reset } =
    useBurnerWallet({ storageKey: "pulse-burner" });
  const { connected: realWalletConnected } = useWallet();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showMenu, setShowMenu] = useState(false);

  const topUp = async () => {
    if (!publicKey) return;
    setBusy(true);
    try {
      // Same funding path the hook uses (faucet, 1 claim per wallet per hour).
      const { fund } = await ensureFunded(connection, publicKey);
      if (fund && !fund.funded) alert(`Faucet: ${fund.reason}`);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const copyKey = async () => {
    const key = exportKey();
    if (!key) return;
    await navigator.clipboard.writeText(key);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex items-center gap-2">
      <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-lime-400/40 bg-lime-400/10 px-2.5 py-1 text-[11px] font-bold tracking-wider text-lime-300">
        <span className="h-1.5 w-1.5 rounded-full bg-lime-400" />
        DEVNET ONLY
      </span>

      {status === "loading" || status === "funding" ? (
        <span className="rounded-full bg-zinc-800 px-3 py-1.5 text-xs text-zinc-400">
          {status === "loading" ? "Creating wallet…" : "Funding wallet…"}
        </span>
      ) : status === "error" ? (
        realWalletConnected ? (
          <span
            className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-500"
            title={`Burner on standby (faucet: ${error ?? "unavailable"}) — trading uses your connected wallet.`}
          >
            Burner on standby
          </span>
        ) : (
          <button
            onClick={() => window.location.reload()}
            className="rounded-full bg-red-500/15 border border-red-500/40 px-3 py-1.5 text-xs font-semibold text-red-300"
            title={error ?? "wallet error"}
          >
            Wallet error — retry
          </button>
        )
      ) : (
        <div className="relative">
          <button
            onClick={() => setShowMenu((v) => !v)}
            className="flex items-center gap-2 rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs hover:border-lime-400/60"
          >
            <span className="font-mono text-zinc-200">{shortAddress(publicKey!.toBase58())}</span>
            <span className="hidden md:inline text-lime-300 font-semibold">
              {balances ? `${balances.usdc.toLocaleString()} mUSDC` : "…"}
            </span>
            <span className="hidden md:inline text-zinc-400">
              {balances ? `${balances.sol.toFixed(3)} SOL` : ""}
            </span>
            <span className="text-zinc-500">▾</span>
          </button>
          {showMenu && (
            <div className="absolute right-0 z-50 mt-2 w-72 rounded-xl border border-zinc-700 bg-zinc-900 p-3 shadow-2xl">
              <p className="text-[11px] uppercase tracking-wider text-zinc-500">Burner wallet</p>
              <p className="mt-1 break-all font-mono text-xs text-zinc-200">{publicKey!.toBase58()}</p>
              <p className="mt-2 text-sm text-zinc-300">
                {balances?.usdc.toLocaleString() ?? "—"} mUSDC ·{" "}
                {balances?.sol.toFixed(4) ?? "—"} SOL
              </p>
              <p className="mt-1 text-[11px] leading-snug text-zinc-500">
                Auto-created in this browser and funded with devnet play money. Never
                send real funds to it.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  onClick={topUp}
                  disabled={busy}
                  className="rounded-lg bg-lime-400 px-3 py-1.5 text-xs font-bold text-black disabled:opacity-50"
                >
                  {busy ? "…" : "Top up (faucet)"}
                </button>
                <button
                  onClick={copyKey}
                  className="rounded-lg border border-zinc-600 px-3 py-1.5 text-xs text-zinc-200"
                >
                  {copied ? "Copied!" : "Copy secret key"}
                </button>
                <button
                  onClick={() => {
                    reset();
                    setShowMenu(false);
                  }}
                  className="rounded-lg border border-zinc-600 px-3 py-1.5 text-xs text-zinc-400"
                >
                  New wallet
                </button>
                <a
                  href={`https://solscan.io/account/${publicKey!.toBase58()}?cluster=devnet`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-lg border border-zinc-600 px-3 py-1.5 text-xs text-zinc-200"
                >
                  Solscan ↗
                </a>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useBurnerWallet } from "@/lib/pm-amm/useBurnerWallet";
import { ensureFunded } from "@/lib/pm-amm/burner";
import { shortAddress } from "@/lib/format";
import { ArrowUpRightIcon, ChevronDownIcon } from "@/components/icons";

/**
 * Header wallet chip: auto-creates a browser burner keypair on first visit,
 * auto-funds it via the pm-AMM faucet (1,000 mUSDC + devnet SOL), shows
 * balances. DEVNET ONLY, the key lives in localStorage.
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
      <span className="hidden sm:inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-bold tracking-wider text-muted">
        <span className="h-1.5 w-1.5 rounded-full bg-zinc-400" />
        DEVNET ONLY
      </span>

      {status === "loading" || status === "funding" ? (
        <span className="inline-flex min-h-10 items-center rounded-full bg-surface px-3 py-2 text-xs text-muted">
          {status === "loading" ? "Creating wallet…" : "Funding wallet…"}
        </span>
      ) : status === "error" ? (
        realWalletConnected ? (
          <span
            className="inline-flex min-h-10 items-center rounded-full border border-line bg-surface px-3 py-2 text-xs text-muted"
            title={`Burner on standby (faucet: ${error ?? "unavailable"}), trading uses your connected wallet.`}
          >
            Burner on standby
          </span>
        ) : (
          <button
            onClick={() => window.location.reload()}
            className="min-h-10 rounded-full border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-300 transition-colors duration-150 hover:bg-red-500/25 active:scale-[0.98]"
            title={error ?? "wallet error"}
          >
            Wallet error, retry
          </button>
        )
      ) : (
        <div className="relative">
          <button
            onClick={() => setShowMenu((v) => !v)}
            aria-expanded={showMenu}
            aria-haspopup="true"
            className="flex min-h-10 items-center gap-2 rounded-full border border-line bg-surface px-3 py-2 text-xs transition-colors duration-150 hover:border-zinc-500 active:scale-[0.98]"
          >
            <span className="font-mono tabular-nums text-body">{shortAddress(publicKey!.toBase58())}</span>
            <span className="hidden md:inline font-semibold tabular-nums text-zinc-300">
              {balances ? `${balances.usdc.toLocaleString()} mUSDC` : "…"}
            </span>
            <span className="hidden md:inline tabular-nums text-muted">
              {balances ? `${balances.sol.toFixed(3)} SOL` : ""}
            </span>
            <ChevronDownIcon className={`h-3.5 w-3.5 text-muted transition-transform duration-150 ${showMenu ? "rotate-180" : ""}`} />
          </button>
          {showMenu && (
            <div className="absolute right-0 z-50 mt-2 w-72 rounded-xl border border-line bg-surface p-3 shadow-popover">
              <p className="text-[11px] uppercase tracking-wider text-muted">Burner wallet</p>
              <p className="mt-1 break-all font-mono text-xs text-body">{publicKey!.toBase58()}</p>
              <p className="mt-2 text-sm tabular-nums text-body">
                {balances?.usdc.toLocaleString() ?? "…"} mUSDC ·{" "}
                {balances?.sol.toFixed(4) ?? "…"} SOL
              </p>
              <p className="mt-1 text-[11px] leading-snug text-muted">
                Auto-created in this browser and funded with devnet play money. Never
                send real funds to it.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  onClick={topUp}
                  disabled={busy}
                  className="min-h-11 rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-black transition-colors duration-150 hover:bg-zinc-200 disabled:opacity-50 active:scale-[0.98]"
                >
                  {busy ? "…" : "Top up (faucet)"}
                </button>
                <button
                  onClick={copyKey}
                  className="min-h-11 rounded-lg border border-line px-3 py-1.5 text-xs text-body transition-colors duration-150 hover:bg-surface-raised active:scale-[0.98]"
                >
                  {copied ? "Copied!" : "Copy secret key"}
                </button>
                <button
                  onClick={() => {
                    reset();
                    setShowMenu(false);
                  }}
                  className="min-h-11 rounded-lg border border-line px-3 py-1.5 text-xs text-muted transition-colors duration-150 hover:bg-surface-raised active:scale-[0.98]"
                >
                  New wallet
                </button>
                <a
                  href={`https://solscan.io/account/${publicKey!.toBase58()}?cluster=devnet`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs text-body transition-colors duration-150 hover:bg-surface-raised"
                >
                  Solscan
                  <ArrowUpRightIcon className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

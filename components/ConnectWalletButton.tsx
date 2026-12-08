"use client";
/**
 * Header "Connect Wallet" button: opens the wallet-adapter modal (Phantom /
 * Solflare, devnet). When connected it shows the truncated address with a
 * menu (balances, Solscan, Disconnect). Sits next to the burner-wallet chip;
 * trading uses this wallet whenever it is connected (see useActiveWallet).
 */
import { useEffect, useState } from "react";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { getBalances, type Balances } from "@/lib/pm-amm/burner";
import { shortAddress } from "@/lib/format";
import { ArrowUpRightIcon, ChevronDownIcon } from "@/components/icons";

export default function ConnectWalletButton() {
  const { publicKey, connected, connecting, disconnect } = useWallet();
  const { setVisible } = useWalletModal();
  const { connection } = useConnection();
  const [showMenu, setShowMenu] = useState(false);
  const [balances, setBalances] = useState<Balances | null>(null);

  useEffect(() => {
    if (!connected || !publicKey) {
      setBalances(null);
      return;
    }
    let cancelled = false;
    getBalances(connection, publicKey).then((b) => {
      if (!cancelled) setBalances(b);
    });
    return () => {
      cancelled = true;
    };
  }, [connected, publicKey, connection]);

  if (!connected) {
    return (
      <button
        onClick={() => setVisible(true)}
        disabled={connecting}
        className="min-h-10 rounded-lg bg-white px-3.5 py-2 text-xs font-bold text-black transition-colors duration-150 hover:bg-zinc-200 disabled:opacity-50 active:scale-[0.98]"
      >
        {connecting ? "Connecting…" : "Connect Wallet"}
      </button>
    );
  }

  return (
    <div className="relative">
      <button
        onClick={() => setShowMenu((v) => !v)}
        aria-expanded={showMenu}
        aria-haspopup="true"
        className="flex min-h-10 items-center gap-2 rounded-lg border border-zinc-600 bg-surface px-3 py-2 text-xs transition-colors duration-150 hover:border-zinc-500 active:scale-[0.98]"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
        <span className="font-mono tabular-nums text-zinc-200">{shortAddress(publicKey!.toBase58())}</span>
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
          <p className="text-[11px] uppercase tracking-wider text-muted">Connected wallet</p>
          <p className="mt-1 break-all font-mono text-xs text-body">{publicKey!.toBase58()}</p>
          <p className="mt-2 text-sm tabular-nums text-body">
            {balances?.usdc.toLocaleString() ?? "…"} mUSDC ·{" "}
            {balances?.sol.toFixed(4) ?? "…"} SOL
          </p>
          <p className="mt-1 text-[11px] leading-snug text-muted">
            Devnet only. Trades sign in Phantom / Solflare, no faucet needed
            when this wallet already holds SOL and mUSDC.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href={`https://solscan.io/account/${publicKey!.toBase58()}?cluster=devnet`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs text-body transition-colors duration-150 hover:bg-surface-raised"
            >
              Solscan
              <ArrowUpRightIcon className="h-3.5 w-3.5" />
            </a>
            <button
              onClick={async () => {
                await disconnect();
                setShowMenu(false);
              }}
              className="min-h-11 rounded-lg border border-red-500/50 px-3 py-1.5 text-xs font-semibold text-red-300 transition-colors duration-150 hover:bg-red-500/10 active:scale-[0.98]"
            >
              Disconnect
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

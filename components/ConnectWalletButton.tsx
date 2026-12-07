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
        className="rounded-full bg-lime-400 px-3 py-1.5 text-xs font-bold text-black hover:bg-lime-300 disabled:opacity-50"
      >
        {connecting ? "Connecting…" : "Connect Wallet"}
      </button>
    );
  }

  return (
    <div className="relative">
      <button
        onClick={() => setShowMenu((v) => !v)}
        className="flex items-center gap-2 rounded-full border border-lime-400/60 bg-lime-400/10 px-3 py-1.5 text-xs hover:border-lime-400"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-lime-400" />
        <span className="font-mono text-lime-200">{shortAddress(publicKey!.toBase58())}</span>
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
          <p className="text-[11px] uppercase tracking-wider text-zinc-500">Connected wallet</p>
          <p className="mt-1 break-all font-mono text-xs text-zinc-200">{publicKey!.toBase58()}</p>
          <p className="mt-2 text-sm text-zinc-300">
            {balances?.usdc.toLocaleString() ?? "—"} mUSDC ·{" "}
            {balances?.sol.toFixed(4) ?? "—"} SOL
          </p>
          <p className="mt-1 text-[11px] leading-snug text-zinc-500">
            Devnet only. Trades sign in Phantom / Solflare — no faucet needed
            when this wallet already holds SOL and mUSDC.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a
              href={`https://solscan.io/account/${publicKey!.toBase58()}?cluster=devnet`}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg border border-zinc-600 px-3 py-1.5 text-xs text-zinc-200"
            >
              Solscan ↗
            </a>
            <button
              onClick={async () => {
                await disconnect();
                setShowMenu(false);
              }}
              className="rounded-lg border border-red-500/50 px-3 py-1.5 text-xs font-semibold text-red-300"
            >
              Disconnect
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

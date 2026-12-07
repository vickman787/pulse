"use client";
/**
 * Solana wallet-adapter providers for Pulse — DEVNET ONLY.
 *
 * Endpoint comes from lib/pm-amm/constants.ts (RPC_URL: Helius devnet RPC when
 * NEXT_PUBLIC_SOLANA_RPC_URL is set, else the public devnet RPC). The
 * connection uses the shared rpcFetch transport from lib/pm-amm/client.ts —
 * public RPC first, Helius fallback, 15s timeout — because the adapter's
 * default connection went straight to Helius with no timeout or fallback and
 * hung from the user's phone.
 * Solflare only, so the adapter bundle stays lean. autoConnect is OFF on
 * purpose: silently probing injected wallet extensions on page load clashed
 * with the user's own extensions and left a blank black page — connecting is
 * explicit now, via the Connect Wallet button. The burner-wallet flow is
 * separate and keeps working when no wallet is connected.
 */
import { useMemo, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter, SolflareWalletAdapter } from "@solana/wallet-adapter-wallets";
import { RPC_URL } from "@/lib/pm-amm/constants";
import { rpcFetch } from "@/lib/pm-amm/client";

export default function SolanaWalletProvider({ children }: { children: ReactNode }) {
  const wallets = useMemo(
    () => [new PhantomWalletAdapter(), new SolflareWalletAdapter()],
    [],
  );

  return (
    <ConnectionProvider
      endpoint={RPC_URL}
      config={{ commitment: "confirmed", fetch: rpcFetch }}
    >
      <WalletProvider wallets={wallets} autoConnect={false}>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}

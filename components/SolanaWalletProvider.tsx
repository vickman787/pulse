"use client";
/**
 * Solana wallet-adapter providers for Pulse — DEVNET ONLY.
 *
 * Endpoint comes from lib/pm-amm/constants.ts (RPC_URL: Helius devnet RPC when
 * NEXT_PUBLIC_SOLANA_RPC_URL is set, else the public devnet RPC). Phantom +
 * Solflare only, so the adapter bundle stays lean. Wallets auto-reconnect.
 * The burner-wallet flow is separate and keeps working when no wallet is
 * connected.
 */
import { useMemo, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter, SolflareWalletAdapter } from "@solana/wallet-adapter-wallets";
import { RPC_URL } from "@/lib/pm-amm/constants";

export default function SolanaWalletProvider({ children }: { children: ReactNode }) {
  const wallets = useMemo(
    () => [new PhantomWalletAdapter(), new SolflareWalletAdapter()],
    [],
  );

  return (
    <ConnectionProvider endpoint={RPC_URL}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}

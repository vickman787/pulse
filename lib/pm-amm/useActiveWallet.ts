"use client";
/**
 * Unified wallet for Pulse trading: a connected Phantom/Solflare wallet wins,
 * the auto-created burner wallet is the fallback.
 *
 *   const { publicKey, client, balances, status, source, refresh } = useActiveWallet();
 *   await buyOutcome(client, ...); // signs with the CONNECTED wallet when one
 *   is connected, otherwise with the burner keypair — same call either way.
 *
 * DEVNET ONLY. The connected wallet is never funded by the faucet: it trades
 * with whatever SOL / mUSDC it already holds. The burner flow (auto-create +
 * faucet funding) is untouched and runs exactly as before when no wallet is
 * connected. Must be rendered inside <SolanaWalletProvider>.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { AnchorProvider, type Wallet } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import { useWallet } from "@solana/wallet-adapter-react";
import type { PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import { DEVNET, getBalances, type Balances } from "./burner";
import { MUSDC_MINT, PROGRAM_ID } from "./constants";
import { useBurnerWallet, type BurnerStatus } from "./useBurnerWallet";

/** The wallet-adapter shape AnchorProvider needs (sign + publicKey). */
type AdapterWallet = {
  publicKey: PublicKey;
  signTransaction: <T extends Transaction | VersionedTransaction>(tx: T) => Promise<T>;
  signAllTransactions: <T extends Transaction | VersionedTransaction>(txs: T[]) => Promise<T[]>;
};

/** Signing client backed by a connected Phantom/Solflare wallet. */
export function createConnectedClient(connection: import("@solana/web3.js").Connection, wallet: AdapterWallet): PmAmmClient {
  const provider = new AnchorProvider(connection, wallet as Wallet, {
    commitment: "confirmed",
  });
  return PmAmmClient.fromProvider(provider, PROGRAM_ID, MUSDC_MINT);
}

export type WalletSource = "connected" | "burner";

export function useActiveWallet(opts: { storageKey?: string } = {}) {
  const burner = useBurnerWallet({ storageKey: opts.storageKey ?? "pulse-burner" });
  const {
    publicKey: adapterKey,
    signTransaction,
    signAllTransactions,
    connected,
  } = useWallet();

  // Signing client for the connected wallet (null unless actually connected
  // with signing methods available).
  const connectedClient: PmAmmClient | null = useMemo(() => {
    if (!connected || !adapterKey || !signTransaction || !signAllTransactions) return null;
    return createConnectedClient(burner.connection, {
      publicKey: adapterKey,
      signTransaction,
      signAllTransactions,
    });
  }, [connected, adapterKey, signTransaction, signAllTransactions, burner.connection]);

  // Balances for the connected wallet (read-only; never faucet-funded).
  const [connectedBalances, setConnectedBalances] = useState<Balances | null>(null);
  useEffect(() => {
    if (!connected || !adapterKey) {
      setConnectedBalances(null);
      return;
    }
    let cancelled = false;
    getBalances(burner.connection, adapterKey).then((b) => {
      if (!cancelled) setConnectedBalances(b);
    });
    return () => {
      cancelled = true;
    };
  }, [connected, adapterKey, burner.connection]);

  const refreshConnected = useCallback(async () => {
    if (connected && adapterKey) {
      setConnectedBalances(await getBalances(burner.connection, adapterKey));
    }
  }, [connected, adapterKey, burner.connection]);

  const usingConnected = connected && !!adapterKey && !!connectedClient;
  const source: WalletSource = usingConnected ? "connected" : "burner";

  // Memoize the adapter publicKey the same way useBurnerWallet memoizes the
  // burner one (a fresh PublicKey object every render would re-run effects).
  const adapterPublicKey = useMemo(() => adapterKey ?? null, [adapterKey]);

  const refresh = useCallback(async () => {
    await Promise.all([burner.refresh(), refreshConnected()]);
  }, [burner, refreshConnected]);

  /** Try funding the burner again after a refusal (no-op for connected wallets). */
  const retryFunding = burner.retryFunding;

  /** Load a test burner from an exported base58 secret (burner only, never a connected wallet). */
  const importKey = burner.importKey;

  return {
    /** The wallet that signs trades: connected wallet, else the burner. */
    publicKey: usingConnected ? adapterPublicKey : burner.publicKey,
    client: usingConnected ? connectedClient : burner.client,
    connection: burner.connection,
    balances: usingConnected ? connectedBalances : burner.balances,
    status: (usingConnected ? "ready" : burner.status) as BurnerStatus,
    error: usingConnected ? null : burner.error,
    refresh,
    retryFunding,
    importKey,
    source,
    /** The connected Phantom/Solflare address (null when none connected). */
    connectedPublicKey: adapterPublicKey,
    connected,
    /** DEVNET RPC used by both wallets. */
    rpc: DEVNET.rpc,
  };
}

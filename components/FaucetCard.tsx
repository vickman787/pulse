"use client";

/**
 * Pulse mini faucet card: 12 mUSDC + 0.05 SOL per wallet per day, dripped
 * from the Pulse builder reserve while the pm-AMM faucet is capped.
 *
 * The claim is signed by the wallet that receives it, so the server knows
 * exactly who claimed: a connected Phantom/Solflare wallet signs with the
 * adapter's signMessage, the burner signs with its local keypair. The daily
 * limit is checked onchain by the server, so the card shows the honest
 * state: claimed today (with when the next claim opens), reserve empty, or
 * ready to claim.
 */
import { useCallback, useEffect, useState } from "react";
import bs58 from "bs58";
import { useWallet } from "@solana/wallet-adapter-react";
import { useActiveWallet } from "@/lib/pm-amm/useActiveWallet";
import { loadOrCreateBurner } from "@/lib/pm-amm/burner";
import { solscanTx } from "@/lib/pm-amm/client";
import {
  FAUCET_DRIP_MUSDC,
  FAUCET_DRIP_SOL,
  faucetClaimMessage,
  utcDay,
} from "@/lib/faucet/message";
import { ArrowUpRightIcon } from "@/components/icons";

/** Sign bytes with a burner keypair using the browser's built-in WebCrypto
 * Ed25519 support (no new dependency: web3.js Keypair has no sign method
 * in this version, and tweetnacl is not installed). The 32-byte seed is
 * the first half of the 64-byte secret key. Throws an honest error when
 * the browser has no Ed25519 WebCrypto support, so the user can claim with
 * a connected wallet instead. */
async function signWithBurner(keypair: { secretKey: Uint8Array }, message: Uint8Array): Promise<Uint8Array> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error("This browser cannot sign the claim message. Connect Phantom or Solflare and claim with that wallet instead.");
  }
  const b64 = (b: Uint8Array) =>
    btoa(String.fromCharCode(...b))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  const key = await subtle.importKey(
    "jwk",
    {
      kty: "OKP",
      crv: "Ed25519",
      d: b64(keypair.secretKey.slice(0, 32)),
      x: b64(keypair.secretKey.slice(32)),
    },
    { name: "Ed25519" },
    false,
    ["sign"],
  );
  return new Uint8Array(await subtle.sign("Ed25519", key, message as BufferSource));
}

interface FaucetState {
  reserve: { sol: number; musdc: number } | null;
  claimedToday: boolean;
  nextClaimAt: string | null;
  lastClaimSignature: string | null;
}

export default function FaucetCard() {
  const { publicKey, source, refresh } = useActiveWallet({ storageKey: "pulse-burner" });
  const { signMessage } = useWallet();
  const [state, setState] = useState<FaucetState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ signature: string; confirmed: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const url = publicKey
        ? `/api/faucet?wallet=${publicKey.toBase58()}`
        : "/api/faucet";
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setLoadError(data?.error ?? "Could not read the faucet state.");
        return;
      }
      setLoadError(null);
      setState({
        reserve: data.reserve ?? null,
        claimedToday: !!data.claimedToday,
        nextClaimAt: data.nextClaimAt ?? null,
        lastClaimSignature: data.lastClaimSignature ?? null,
      });
    } catch {
      setLoadError("Could not read the faucet state.");
    }
  }, [publicKey]);

  useEffect(() => {
    load();
  }, [load]);

  const claim = async () => {
    if (!publicKey || busy) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const address = publicKey.toBase58();
      const message = faucetClaimMessage(address, utcDay());
      const messageBytes = new TextEncoder().encode(message);
      let signatureBytes: Uint8Array;
      if (source === "connected") {
        if (!signMessage) {
          throw new Error("This wallet cannot sign messages. Connect Phantom or Solflare, or use the burner wallet instead.");
        }
        signatureBytes = await signMessage(messageBytes);
      } else {
        // Burner: sign with the local keypair (same storage key the wallet hook uses).
        const keypair = loadOrCreateBurner("pulse-burner");
        if (!keypair.publicKey.equals(publicKey)) {
          throw new Error("The burner wallet is not loaded yet. Wait a moment and try again.");
        }
        signatureBytes = await signWithBurner(keypair, messageBytes);
      }
      const res = await fetch("/api/faucet", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          address,
          message,
          signature: bs58.encode(signatureBytes),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (data?.code === "already-claimed" && data?.nextClaimAt) {
          setState((s) =>
            s ? { ...s, claimedToday: true, nextClaimAt: data.nextClaimAt, lastClaimSignature: data.lastClaimSignature ?? s.lastClaimSignature } : s,
          );
        }
        throw new Error(data?.error ?? `Claim failed (${res.status}).`);
      }
      setResult({ signature: data.signature, confirmed: !!data.confirmed });
      await Promise.all([refresh(), load()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const reserve = state?.reserve;
  const claimed = state?.claimedToday ?? false;

  return (
    <section
      aria-label="Pulse faucet"
      className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-bold text-ink">Pulse faucet</h2>
        <span className="text-xs text-muted">devnet play money only</span>
      </div>
      <p className="mt-1.5 text-sm leading-relaxed text-body">
        Get{" "}
        <span className="font-mono font-bold text-ink">
          {FAUCET_DRIP_MUSDC} mUSDC + {FAUCET_DRIP_SOL} SOL
        </span>{" "}
        to trade with, once per wallet per day. The pm-AMM faucet hit its daily
        cap, so this drip comes from the Pulse builder reserve instead.
      </p>

      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <span className="text-muted">
          Reserve:{" "}
          <span className="font-mono font-bold tabular-nums text-body">
            {reserve ? `${reserve.musdc.toFixed(2)} mUSDC` : "loading…"}
          </span>
        </span>
        <span className="text-muted">
          <span className="font-mono font-bold tabular-nums text-body">
            {reserve ? `${reserve.sol.toFixed(3)} SOL` : "loading…"}
          </span>
        </span>
        <span className="text-muted">
          Rule: <span className="font-semibold text-body">one claim per wallet per day</span>
        </span>
      </div>

      {loadError && (
        <p role="alert" className="mt-3 rounded-lg bg-red-500/10 p-3 text-sm text-red-300">
          {loadError}
        </p>
      )}

      {claimed && state?.nextClaimAt && (
        <div role="status" className="mt-3 rounded-lg bg-surface-sunken p-3 text-sm text-body">
          <p className="font-bold text-ink">Already claimed today.</p>
          <p className="mt-1">
            Next claim opens {new Date(state.nextClaimAt).toLocaleString()}.{" "}
            {state.lastClaimSignature && (
              <a
                href={solscanTx(state.lastClaimSignature)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 font-semibold underline"
              >
                Last drip
                <ArrowUpRightIcon className="h-3.5 w-3.5" />
              </a>
            )}
          </p>
        </div>
      )}

      {result && (
        <div
          aria-live="polite"
          className="mt-3 rounded-lg bg-emerald-400/10 p-3 text-sm text-emerald-200"
        >
          <p className="font-bold">
            Claimed {FAUCET_DRIP_MUSDC} mUSDC + {FAUCET_DRIP_SOL} SOL.
          </p>
          <p className="mt-1">
            {result.confirmed
              ? "Confirmed on devnet."
              : "Sent, confirmation is still pending. Check the signature before claiming again."}{" "}
            <a
              href={solscanTx(result.signature)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 font-semibold underline"
            >
              View on Solscan
              <ArrowUpRightIcon className="h-3.5 w-3.5" />
            </a>
          </p>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-red-500/10 p-3 text-sm text-red-300">
          {error}
        </p>
      )}

      <button
        onClick={claim}
        disabled={!publicKey || busy || claimed}
        className="mt-4 min-h-12 w-full rounded-xl bg-white py-3 text-base font-bold text-black transition-colors duration-150 hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.98]"
      >
        {busy
          ? "Claiming on devnet…"
          : !publicKey
            ? "Waiting for wallet…"
            : claimed
              ? "Already claimed today"
              : `Claim ${FAUCET_DRIP_MUSDC} mUSDC + ${FAUCET_DRIP_SOL} SOL`}
      </button>
      <p className="mt-2 text-center text-[11px] text-muted">
        {publicKey
          ? `Claiming to ${source === "connected" ? "connected wallet" : "burner wallet"} · ${publicKey.toBase58().slice(0, 4)}…${publicKey.toBase58().slice(-4)}`
          : "Your wallet signs the claim, so the faucet knows exactly who claimed."}
      </p>
    </section>
  );
}

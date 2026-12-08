"use client";

/**
 * Create a market: pick an asset, a target price, a duration and starting
 * liquidity, then create it on pm-AMM (devnet) with the active wallet.
 *
 * The market name follows the existing convention so the price-history
 * route and the keeper can read the condition straight from it:
 *   "BTC above $47,491 in 1 hour?" / "SOL above $59.82 in 5 min?" /
 *   "ETH above $1,448.85 in 24 hours?"
 * Strike precision matches the seed script: whole dollars for BTC, cents
 * for SOL and ETH. The name must stay within 64 bytes (on-chain limit).
 *
 * Costs are shown up front: ~0.03 SOL to create plus the liquidity amount
 * in mUSDC. Only the creator (market authority) can resolve the market
 * when it expires, so the wallet that creates it is the wallet that must
 * resolve it.
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useActiveWallet } from "@/lib/pm-amm/useActiveWallet";
import { createMarket, signatureFromError, solscanTx } from "@/lib/pm-amm/client";
import FaucetCard from "@/components/FaucetCard";
import { formatUsd, shortAddress } from "@/lib/format";
import { ArrowUpRightIcon } from "@/components/icons";

type Asset = "BTC" | "SOL" | "ETH";

const ASSETS: Asset[] = ["BTC", "SOL", "ETH"];
const COINGECKO_IDS: Record<Asset, string> = {
  BTC: "bitcoin",
  SOL: "solana",
  ETH: "ethereum",
};
// Strike precision in the market name, same as scripts/seed-5min.cjs.
const DECIMALS: Record<Asset, number> = { BTC: 0, SOL: 2, ETH: 2 };

const DURATIONS = [
  { label: "5 min", secs: 300, suffix: "in 5 min?" },
  { label: "1 hour", secs: 3600, suffix: "in 1 hour?" },
  { label: "24 hours", secs: 86400, suffix: "in 24 hours?" },
] as const;

// The program enforces the duration floor against the on-chain clock at
// execution time, so a 15s buffer is added on submit (same as the seed
// script): a 5-minute market is created with durationSecs 315.
const EXECUTION_BUFFER_SECS = 15;
const MIN_LIQUIDITY = 10;

function formatStrike(asset: Asset, price: number): string {
  const dp = DECIMALS[asset];
  const rounded = Number(price.toFixed(dp));
  return rounded.toLocaleString("en-US", {
    minimumFractionDigits: dp,
    maximumFractionDigits: dp,
  });
}

function buildName(asset: Asset, target: number, durationSecs: number): string {
  const suffix = DURATIONS.find((d) => d.secs === durationSecs)?.suffix ?? `in ${durationSecs}s?`;
  return `${asset} above $${formatStrike(asset, target)} ${suffix}`;
}

export default function CreatePage() {
  const { publicKey, client, balances, status, error, source, refresh, retryFunding, importKey } = useActiveWallet({
    storageKey: "pulse-burner",
  });
  const { setVisible: openWalletModal } = useWalletModal();

  const [asset, setAsset] = useState<Asset>("BTC");
  const [target, setTarget] = useState("");
  const [targetEdited, setTargetEdited] = useState(false);
  const [durationSecs, setDurationSecs] = useState<number>(3600);
  const [liquidity, setLiquidity] = useState("50");
  const [spots, setSpots] = useState<Record<string, number> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string; sig?: string } | null>(null);
  const [created, setCreated] = useState<{ name: string; pda: string; sig: string } | null>(null);
  const [importSecret, setImportSecret] = useState("");
  const [importError, setImportError] = useState<string | null>(null);

  // Load a pre-funded test burner from its exported base58 secret (the
  // same format "Copy secret key" produces). importBurner throws on an
  // invalid key, so the failure is shown plainly and nothing crashes.
  const doImport = () => {
    const secret = importSecret.trim();
    if (!secret) {
      setImportError("Paste a burner secret key first.");
      return;
    }
    try {
      importKey(secret);
      setImportSecret("");
      setImportError(null);
      setMessage(null);
    } catch {
      setImportError("That key does not look like a valid burner secret key. Check it and try again.");
    }
  };

  // Live spot prices (CoinGecko simple/price, same source as SpotPrices):
  // the target prefills with the live price for the chosen asset.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(
          "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,solana,ethereum&vs_currencies=usd",
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const next: Record<string, number> = {};
        for (const a of ASSETS) {
          if (typeof data[COINGECKO_IDS[a]]?.usd === "number") next[a] = data[COINGECKO_IDS[a]].usd;
        }
        if (Object.keys(next).length > 0) setSpots(next);
      } catch {
        /* offline / rate-limited: the target stays editable by hand */
      }
    };
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  // Prefill the target with the live price whenever the asset changes (or
  // the first price arrives); a hand-edited target is left alone until the
  // asset changes again.
  useEffect(() => {
    if (!targetEdited && spots?.[asset] != null) {
      setTarget(formatStrike(asset, spots[asset]));
    }
  }, [asset, spots, targetEdited]);

  const targetNum = Number(target.replace(/,/g, "")) || 0;
  const liquidityNum = Number(liquidity) || 0;
  const name = targetNum > 0 ? buildName(asset, targetNum, durationSecs) : "";
  const nameBytes = name ? new TextEncoder().encode(name).length : 0;
  const walletReady = status === "ready" && !!client && !!publicKey;
  // Creating costs ~0.03 SOL in fees. A wallet that holds mUSDC but no SOL
  // (the faucet's SOL reserve has been empty) would fail on submit with a
  // cryptic chain error, so say so up front instead.
  const CREATE_FEE_SOL = 0.03;
  const solShort = walletReady && (balances?.sol ?? 0) < CREATE_FEE_SOL;

  const validationError =
    !target || targetNum <= 0
      ? "Enter a target price above 0."
      : nameBytes > 64
        ? `Market name is ${nameBytes} bytes, the on-chain limit is 64. Lower the target price or pick a shorter duration.`
        : liquidityNum < MIN_LIQUIDITY
          ? `Liquidity must be at least ${MIN_LIQUIDITY} mUSDC.`
          : !Number.isFinite(liquidityNum)
            ? "Enter a valid liquidity amount."
            : null;

  const doCreate = async () => {
    if (!client || !publicKey || validationError) return;
    setBusy(true);
    setMessage(null);
    setCreated(null);
    try {
      const res = await createMarket(client, {
        name,
        durationSecs: durationSecs + EXECUTION_BUFFER_SECS,
        depositUsdc: liquidityNum,
      });
      setCreated({ name, pda: res.marketPda, sig: res.signature });
      setMessage({
        kind: "ok",
        text: `Market created: ${name}`,
        sig: res.signature,
      });
      await refresh();
    } catch (e) {
      // A send whose outcome could not be confirmed still carries its
      // signature (UnconfirmedTransactionError), so the user can check it
      // instead of assuming the creation failed.
      setMessage({
        kind: "err",
        text: e instanceof Error ? e.message : String(e),
        sig: signatureFromError(e) ?? undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <h1 className="text-3xl font-extrabold sm:text-4xl">
        Create a market<span className="text-muted">, pick a price and a clock</span>
      </h1>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-body sm:text-base">
        A YES/NO market on pm-AMM, devnet play money (mUSDC) only. The market
        asks whether the asset&apos;s price is above your target when the clock
        hits zero, YES wins if it is, NO wins if it is not.
      </p>

      <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_380px]">
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
          {/* Asset */}
          <label className="block text-xs font-semibold uppercase tracking-wider text-muted">Asset</label>
          <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label="Asset">
            {ASSETS.map((a) => (
              <button
                key={a}
                onClick={() => {
                  setAsset(a);
                  setTargetEdited(false);
                }}
                aria-pressed={asset === a}
                className={`min-h-11 rounded-lg py-2 text-sm font-bold transition-colors duration-150 active:scale-[0.98] ${
                  asset === a ? "bg-white text-black" : "bg-surface-sunken text-body hover:bg-zinc-800"
                }`}
              >
                {a}
              </button>
            ))}
          </div>
          {spots?.[asset] != null && (
            <p className="mt-2 text-xs tabular-nums text-muted">
              Live {asset} price:{" "}
              <span className="font-mono font-bold text-body">${formatUsd(spots[asset])}</span>
            </p>
          )}

          {/* Target price */}
          <label htmlFor="create-target" className="mt-5 block text-xs font-semibold uppercase tracking-wider text-muted">
            Target price (USD)
          </label>
          <div className="relative mt-1.5">
            <span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-lg text-muted">
              $
            </span>
            <input
              id="create-target"
              inputMode="decimal"
              value={target}
              placeholder={spots ? "loading live price…" : "enter a target price"}
              onChange={(e) => {
                setTarget(e.target.value.replace(/[^0-9.,]/g, ""));
                setTargetEdited(true);
              }}
              className="w-full rounded-lg border border-line bg-surface-sunken py-2.5 pl-8 pr-3 font-mono text-lg tabular-nums text-ink outline-none transition-colors duration-150 focus:border-zinc-400"
            />
          </div>
          <p className="mt-1.5 text-xs text-muted">
            Prefilled with the live price, edit it to set your own strike. YES wins if the price is above this at expiry.
          </p>

          {/* Duration */}
          <label className="mt-5 block text-xs font-semibold uppercase tracking-wider text-muted">Duration</label>
          <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label="Duration">
            {DURATIONS.map((d) => (
              <button
                key={d.secs}
                onClick={() => setDurationSecs(d.secs)}
                aria-pressed={durationSecs === d.secs}
                className={`min-h-11 rounded-lg py-2 text-sm font-bold transition-colors duration-150 active:scale-[0.98] ${
                  durationSecs === d.secs ? "bg-white text-black" : "bg-surface-sunken text-body hover:bg-zinc-800"
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>

          {/* Liquidity */}
          <label htmlFor="create-liquidity" className="mt-5 block text-xs font-semibold uppercase tracking-wider text-muted">
            Starting liquidity (mUSDC, min {MIN_LIQUIDITY})
          </label>
          <input
            id="create-liquidity"
            inputMode="decimal"
            value={liquidity}
            onChange={(e) => setLiquidity(e.target.value.replace(/[^0-9.]/g, ""))}
            className="mt-1.5 w-full rounded-lg border border-line bg-surface-sunken px-3 py-2.5 font-mono text-lg tabular-nums text-ink outline-none transition-colors duration-150 focus:border-zinc-400"
          />

          {/* Name preview */}
          <div className="mt-5 rounded-lg bg-surface-sunken p-3 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">Market name</p>
            <p className="mt-1 font-bold text-ink">{name || "Enter a target price to preview the name."}</p>
            {name && (
              <p className="mt-1 text-xs tabular-nums text-muted">
                {nameBytes} / 64 bytes
              </p>
            )}
          </div>
        </div>

        {/* Costs + submit */}
        <div>
          <div className="rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">What it costs</h2>
            <div className="mt-2 space-y-1 text-sm">
              <div className="flex justify-between gap-3">
                <span className="text-muted">Create fee (approx)</span>
                <span className="font-mono font-bold tabular-nums text-ink">~0.03 SOL</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted">Liquidity you provide</span>
                <span className="font-mono font-bold tabular-nums text-ink">
                  {formatUsd(liquidityNum)} mUSDC
                </span>
              </div>
              {balances && (
                <div className="flex justify-between gap-3">
                  <span className="text-muted">Your balance</span>
                  <span className="font-mono tabular-nums text-body">
                    {balances.sol.toFixed(3)} SOL · {formatUsd(balances.usdc)} mUSDC
                  </span>
                </div>
              )}
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted">
              Only you, the creator, can resolve this market when it expires.
              Keep the wallet that creates it, you will need it to resolve.
            </p>

            <button
              onClick={doCreate}
              disabled={!walletReady || busy || !!validationError || solShort}
              className="mt-4 min-h-12 w-full rounded-xl bg-white py-3 text-base font-bold text-black transition-colors duration-150 hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.98]"
            >
              {busy
                ? "Creating on devnet…"
                : !walletReady
                  ? status === "error"
                    ? "Wallet could not be funded"
                    : "Waiting for wallet…"
                  : solShort
                    ? "Need ~0.03 SOL for fees"
                    : `Create market (${formatUsd(liquidityNum)} mUSDC)`}
            </button>

            {/* The burner could not be funded (e.g. the faucet hit its daily
                cap): say so plainly instead of spinning on "Waiting for
                wallet…" forever. The faucet's own reason is already plain
                language ("The faucet hit its daily cap — try again in 11 h"). */}
            {status === "error" && error && (
              <div role="alert" className="mt-3 rounded-lg bg-red-500/10 p-3 text-sm text-red-200">
                <p className="font-bold">Your wallet could not be funded.</p>
                <p className="mt-1 leading-relaxed">{error}</p>
                <p className="mt-1 leading-relaxed text-red-300/80">
                  Markets are created with devnet play money from the pm-AMM
                  faucet. Try funding again, or connect a funded wallet
                  (Phantom / Solflare) instead.
                </p>
                <button
                  onClick={() => void retryFunding()}
                  className="mt-3 min-h-11 w-full rounded-xl border border-red-400/50 py-2 text-sm font-bold text-red-100 transition-colors duration-150 hover:bg-red-400/10 active:scale-[0.98]"
                >
                  Try funding again
                </button>
              </div>
            )}

            {/* Funded with mUSDC but short on SOL for the create fee. */}
            {solShort && (
              <div role="alert" className="mt-3 rounded-lg bg-amber-400/10 p-3 text-sm text-amber-200">
                <p className="font-bold">Not enough SOL for the create fee.</p>
                <p className="mt-1 leading-relaxed">
                  Your wallet holds {(balances?.sol ?? 0).toFixed(3)} SOL, but
                  creating a market costs about 0.03 SOL in fees, and the
                  faucet is not giving out SOL right now. Connect a funded
                  wallet (Phantom / Solflare) instead, or try again later.
                </p>
              </div>
            )}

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

            {/* Load a pre-funded test burner: the faucet can be capped, so a
                wallet that already holds devnet SOL and mUSDC can be loaded
                here instead of waiting for a fresh one. Collapsed by
                default, it must not dominate the form. Devnet test wallets
                only, never a real key. */}
            <details className="mt-4 rounded-lg border border-line bg-surface-sunken p-3">
              <summary className="cursor-pointer text-sm font-semibold text-body">
                Load a test burner wallet
              </summary>
              <p className="mt-2 text-xs leading-relaxed text-muted">
                Devnet only, for test wallets only. Never paste a real key
                here. Paste the base58 secret key of a burner wallet that
                already holds devnet SOL and mUSDC, and it becomes the wallet
                this page signs with when no wallet is connected.
              </p>
              <label htmlFor="create-import-secret" className="mt-3 block text-xs font-semibold uppercase tracking-wider text-muted">
                Burner secret key (base58)
              </label>
              <input
                id="create-import-secret"
                type="text"
                autoComplete="off"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                value={importSecret}
                placeholder="Paste a base58 burner secret key"
                onChange={(e) => {
                  setImportSecret(e.target.value);
                  setImportError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") doImport();
                }}
                className="mt-1.5 w-full rounded-lg border border-line bg-surface px-3 py-2.5 font-mono text-sm text-ink outline-none transition-colors duration-150 focus:border-zinc-400"
              />
              <button
                onClick={doImport}
                disabled={!importSecret.trim()}
                className="mt-2 min-h-11 w-full rounded-xl border border-zinc-600 py-2.5 text-sm font-bold text-zinc-200 transition-colors duration-150 hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-40 active:scale-[0.98]"
              >
                Import wallet
              </button>
              {importError && (
                <p role="alert" className="mt-2 rounded-lg bg-red-500/10 p-2.5 text-sm text-red-300">
                  {importError}
                </p>
              )}
            </details>

            {validationError && (
              <p role="alert" className="mt-3 rounded-lg bg-red-500/10 p-3 text-sm text-red-300">
                {validationError}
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
          </div>

          {created && (
            <div className="mt-4 rounded-2xl border border-emerald-400/40 bg-emerald-400/10 p-4 shadow-card sm:p-5">
              <h2 className="font-bold text-emerald-200">Market is live</h2>
              <p className="mt-1 text-sm font-bold text-ink">{created.name}</p>
              <p className="mt-2 break-all font-mono text-xs text-muted">{created.pda}</p>
              <div className="mt-3 flex flex-wrap gap-3">
                <Link
                  href={`/market/${created.pda}`}
                  className="inline-flex min-h-11 items-center rounded-xl bg-white px-4 py-2 text-sm font-bold text-black transition-colors duration-150 hover:bg-zinc-200 active:scale-[0.98]"
                >
                  Open market page
                </Link>
                <a
                  href={solscanTx(created.sig)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-body transition-colors duration-150 hover:bg-surface-raised"
                >
                  View on Solscan
                  <ArrowUpRightIcon className="h-4 w-4" />
                </a>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mini faucet: the create fee needs SOL, and the pm-AMM faucet is
          capped, so a wallet short on funds can claim the daily drip here
          instead of failing on submit. */}
      <div className="mt-6">
        <FaucetCard />
      </div>
    </div>
  );
}

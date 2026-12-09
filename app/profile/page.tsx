"use client";

/**
 * Your profile: the active wallet's open positions and the markets it
 * created, all from real on-chain data via GET /api/profile.
 *
 * Positions cover manifest markets only (the route reads each manifest
 * market's YES / NO balances for this wallet); created covers every market
 * on devnet whose authority is this wallet, including browser-created ones
 * that are not in the manifest. The profile renders as soon as the wallet
 * address exists, even when funding failed (the error stays as a banner on
 * top and the balances simply show what is on-chain, 0 if unfunded); only
 * a wallet with no address at all shows "Waiting for wallet…". A wallet
 * with no positions or markets gets an honest empty state, never a fake row.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PublicKey } from "@solana/web3.js";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useActiveWallet } from "@/lib/pm-amm/useActiveWallet";
import {
  claimWinnings,
  signatureFromError,
  solscanTx,
  type MarketView,
} from "@/lib/pm-amm/client";
import { formatPct, formatTimeLeft, formatUsd, shortAddress } from "@/lib/format";
import { ArrowUpRightIcon } from "@/components/icons";
import type { ProfilePosition, ProfileResponse } from "@/app/api/profile/route";

/** One status line for a market, shared by positions and created rows. */
function statusText(m: {
  resolved: boolean;
  winner: "yes" | "no" | null;
  expired: boolean;
  secondsLeft: number;
}): string {
  if (m.resolved) return `Resolved, ${m.winner === "yes" ? "YES" : "NO"} won`;
  if (m.expired) return "Ended, awaiting keeper";
  return `Live, ends in ${formatTimeLeft(m.secondsLeft)}`;
}

export default function ProfilePage() {
  const { publicKey, client, balances, status, error, source, refresh, retryFunding } =
    useActiveWallet({ storageKey: "pulse-burner" });
  const { setVisible: openWalletModal } = useWalletModal();

  const [data, setData] = useState<ProfileResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [claimingPda, setClaimingPda] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string; sig?: string } | null>(null);
  const loadingRef = useRef(false);

  // The address exists as soon as the burner keypair is created, before
  // funding, so hasWallet is true even when the faucet refused and the
  // status is "error". Only the funding state gates the trade actions.
  const hasWallet = !!publicKey && !!client;
  const walletAddr = publicKey?.toBase58() ?? null;

  const load = useCallback(async () => {
    if (!walletAddr || loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    try {
      const res = await fetch(`/api/profile?wallet=${walletAddr}`, { cache: "no-store" });
      const body = (await res.json()) as ProfileResponse & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `profile returned ${res.status}`);
      setData(body);
      setErrorMsg(null);
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : String(e));
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [walletAddr]);

  // A new wallet starts from a clean slate, never the previous wallet's rows.
  useEffect(() => {
    setData(null);
    setErrorMsg(null);
    setMessage(null);
    if (hasWallet) void load();
  }, [walletAddr, hasWallet, load]);

  const doClaim = async (pda: string) => {
    if (!client) return;
    setClaimingPda(pda);
    setMessage(null);
    try {
      const sig = await claimWinnings(client, new PublicKey(pda));
      setMessage({ kind: "ok", text: "Winnings claimed.", sig });
      await Promise.all([refresh(), load()]);
    } catch (e) {
      setMessage({
        kind: "err",
        text: e instanceof Error ? e.message : String(e),
        sig: signatureFromError(e) ?? undefined,
      });
    } finally {
      setClaimingPda(null);
    }
  };

  return (
    <div>
      <h1 className="text-3xl font-extrabold sm:text-4xl">Your profile</h1>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-body sm:text-base">
        Your open positions and the markets you created on Solana devnet, from
        real on-chain data for the wallet signing below.
      </p>

      {/* Funding failed, but the wallet address exists, so the banner stays
          on top and the full profile renders below it. */}
      {status === "error" && error && (
        <div role="alert" className="mt-6 rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200 shadow-card sm:p-5">
          <p className="font-bold">Your wallet could not be funded.</p>
          <p className="mt-1 leading-relaxed">{error}</p>
          <p className="mt-1 leading-relaxed text-red-300/80">
            This wallet could not be funded, so it holds no play money yet.
            Your profile below shows what is on-chain for it.
          </p>
          <button
            onClick={() => void retryFunding()}
            className="mt-3 min-h-11 w-full rounded-xl border border-red-400/50 py-2 text-sm font-bold text-red-100 transition-colors duration-150 hover:bg-red-400/10 active:scale-[0.98]"
          >
            Try funding again
          </button>
          <button
            onClick={() => openWalletModal(true)}
            className="mt-2 min-h-11 w-full rounded-xl border border-zinc-600 py-2.5 text-sm font-bold text-zinc-200 transition-colors duration-150 hover:bg-white/5 active:scale-[0.98]"
          >
            Connect Wallet to trade with Phantom / Solflare instead
          </button>
        </div>
      )}

      {status !== "error" && !hasWallet && (
        <p className="mt-6 rounded-2xl border border-line bg-surface p-5 text-sm text-body shadow-card">
          Waiting for wallet…
        </p>
      )}

      {hasWallet && (
        <>
          {/* Wallet card */}
          <div className="mt-6 rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">Wallet</h2>
                <a
                  href={`https://solscan.io/account/${walletAddr}?cluster=devnet`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex items-center gap-1 font-mono text-lg font-bold tabular-nums text-ink hover:underline"
                >
                  {shortAddress(walletAddr!)}
                  <ArrowUpRightIcon className="h-4 w-4" />
                </a>
                <p className="mt-1 text-xs text-muted">
                  {source === "connected" ? "Connected wallet" : "Burner wallet"} · Solana devnet
                </p>
              </div>
              <div className="text-right">
                <p className="font-mono text-lg font-bold tabular-nums text-ink">
                  {balances ? formatUsd(balances.usdc) : "…"} mUSDC
                </p>
                <p className="font-mono text-sm tabular-nums text-body">
                  {balances ? balances.sol.toFixed(3) : "…"} SOL
                </p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                onClick={() => void load()}
                disabled={loading}
                className="min-h-11 rounded-xl border border-line bg-surface-sunken px-4 py-2 text-sm font-bold text-body transition-colors duration-150 hover:bg-zinc-800 disabled:opacity-40 active:scale-[0.98]"
              >
                {loading ? "Refreshing…" : "Refresh"}
              </button>
              {data && (
                <p className="text-xs tabular-nums text-muted">
                  updated {new Date(data.updatedAt).toLocaleTimeString()}
                </p>
              )}
            </div>
          </div>

          {message && (
            <div
              aria-live="polite"
              role={message.kind === "err" ? "alert" : undefined}
              className={`mt-4 rounded-lg p-3 text-sm ${message.kind === "ok" ? "bg-emerald-400/10 text-emerald-200" : "bg-red-500/10 text-red-300"}`}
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

          {errorMsg && data === null && (
            <div
              role="alert"
              className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200"
            >
              Couldn&apos;t load your profile from devnet: {errorMsg}{" "}
              <button onClick={() => void load()} className="min-h-11 rounded-lg px-2 font-bold underline">
                Retry
              </button>
              <span className="text-red-300/70"> (devnet RPC hiccup, wait a few seconds and retry)</span>
            </div>
          )}

          {errorMsg && data !== null && (
            <div
              aria-live="polite"
              className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200/90"
            >
              Refresh failed ({errorMsg}), showing the last good data.{" "}
              <button onClick={() => void load()} className="min-h-8 rounded-lg px-1 font-bold underline">
                Retry now
              </button>
            </div>
          )}

          {loading && data === null && !errorMsg && (
            <div className="mt-6 space-y-4" aria-label="Loading profile">
              <div className="h-[68px] animate-pulse rounded-2xl border border-line bg-surface" />
              <div className="h-[68px] animate-pulse rounded-2xl border border-line bg-surface" />
              <div className="h-[68px] animate-pulse rounded-2xl border border-line bg-surface" />
            </div>
          )}

          {data !== null && (
            <>
              {/* Open positions */}
              <section aria-label="Open positions" className="mt-6">
                <div className="flex items-baseline justify-between gap-3 border-b border-line pb-2">
                  <h2 className="text-sm font-bold text-ink">
                    Open positions{" "}
                    <span className="font-mono font-semibold tabular-nums text-muted">
                      {data.positions.length}
                    </span>
                  </h2>
                </div>
                {data.positions.length === 0 ? (
                  <div className="mt-4 rounded-2xl border border-dashed border-line bg-surface p-6 text-center shadow-card">
                    <p className="text-base font-bold">No open positions yet</p>
                    <p className="mt-1 text-sm text-muted">
                      Buy YES or NO on a market and it will show up here.
                    </p>
                    <Link
                      href="/markets"
                      className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-white px-4 py-2 text-sm font-bold text-black transition-colors duration-150 hover:bg-zinc-200 active:scale-[0.98]"
                    >
                      Browse markets
                    </Link>
                  </div>
                ) : (
                  <div className="mt-4 space-y-3">
                    {data.positions.map((p: ProfilePosition) => (
                      <div key={p.pda} className="rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <Link href={`/market/${p.pda}`} className="font-bold text-ink hover:underline">
                              {p.name}
                            </Link>
                            <p className="mt-1 text-sm">
                              {p.yes > 0 && (
                                <span className="font-mono font-bold tabular-nums text-emerald-400">
                                  YES {formatUsd(p.yes)}
                                </span>
                              )}
                              {p.yes > 0 && p.no > 0 && <span className="text-muted"> · </span>}
                              {p.no > 0 && (
                                <span className="font-mono font-bold tabular-nums text-rose-400">
                                  NO {formatUsd(p.no)}
                                </span>
                              )}
                            </p>
                            <p className="mt-1 text-xs text-muted">{statusText(p)}</p>
                            <p className="mt-1 font-mono text-xs tabular-nums text-muted">
                              YES {formatPct(p.yesPrice)} · NO {formatPct(1 - p.yesPrice)}
                            </p>
                          </div>
                          {p.resolved && p.claimableUsdc > 0 && (
                            <button
                              onClick={() => void doClaim(p.pda)}
                              disabled={claimingPda !== null}
                              className="min-h-11 shrink-0 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-black transition-colors duration-150 hover:bg-amber-300 disabled:opacity-40 active:scale-[0.98]"
                            >
                              {claimingPda === p.pda
                                ? "Claiming…"
                                : `Claim ${formatUsd(p.claimableUsdc)} mUSDC`}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Markets you created */}
              <section aria-label="Markets you created" className="mt-8">
                <div className="flex items-baseline justify-between gap-3 border-b border-line pb-2">
                  <h2 className="text-sm font-bold text-ink">
                    Markets you created{" "}
                    <span className="font-mono font-semibold tabular-nums text-muted">
                      {data.created.length}
                    </span>
                  </h2>
                </div>
                {data.created.length === 0 ? (
                  <div className="mt-4 rounded-2xl border border-dashed border-line bg-surface p-6 text-center shadow-card">
                    <p className="text-base font-bold">You have not created a market yet</p>
                    <p className="mt-1 text-sm text-muted">
                      Pick an asset, a target price and a clock, and put up the liquidity.
                    </p>
                    <Link
                      href="/create"
                      className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-white px-4 py-2 text-sm font-bold text-black transition-colors duration-150 hover:bg-zinc-200 active:scale-[0.98]"
                    >
                      Create a market
                    </Link>
                  </div>
                ) : (
                  <div className="mt-4 space-y-3">
                    {data.created.map((m: MarketView) => (
                      <div key={m.pda} className="rounded-2xl border border-line bg-surface p-4 shadow-card sm:p-5">
                        <Link href={`/market/${m.pda}`} className="font-bold text-ink hover:underline">
                          {m.name}
                        </Link>
                        <p className="mt-1 text-xs text-muted">{statusText(m)}</p>
                        <p className="mt-1 font-mono text-xs tabular-nums text-body">
                          Pool {formatUsd(m.liquidityUsdc)} mUSDC
                          {!m.resolved && !m.expired && <> · ends in {formatTimeLeft(m.secondsLeft)}</>}
                          {m.resolved && <> · {m.winner === "yes" ? "YES" : "NO"} won</>}
                        </p>
                        {m.expired && !m.resolved && (
                          <p className="mt-2 text-xs text-amber-200">
                            Resolve it from the market page
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Pulse — devnet-only constants.
 *
 * HARD RULE: this app only ever talks to Solana DEVNET with mock USDC (mUSDC).
 * Mainnet USDC (EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v) is REAL MONEY
 * and must never appear here.
 */
import { PublicKey } from "@solana/web3.js";

export const PROGRAM_ID = new PublicKey(
  "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y",
);

/** Devnet mock USDC, 6 decimals. */
export const MUSDC_MINT = new PublicKey(
  "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ",
);

/** Helius devnet RPC when NEXT_PUBLIC_SOLANA_RPC_URL is set in Vercel (never commit the key); otherwise the public devnet RPC. */
export const RPC_URL =
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL || "https://api.devnet.solana.com";

/** Plain public devnet RPC — fallback when the Helius endpoint rejects a
 * call (domain allowlist, credits, outage). Same chain, same data. */
export const PUBLIC_RPC_URL = "https://api.devnet.solana.com";

/** The builder wallet that created Pulse's own seeded markets (public address,
 * not a secret). The homepage pins markets with this authority in a "Pulse
 * markets" section so they are findable among the ~1,700 live devnet markets
 * instead of buried by sort order. */
export const BUILDER_PUBKEY = "HrgH86pbS64cJesqwubykSUrFsf8aFnKaatxSLnwZTsp";

/** Market-list poll. Each poll re-downloads all ~12,000+ markets (~8 MB), so
 * 20s is the floor: polling faster fails MORE often on mobile connections
 * instead of feeling fresher. The countdowns already tick every second
 * locally, so the page feels live between polls. */
export const POLL_MS = 20_000;

export const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";

export const CLUSTER = "devnet" as const;

/** 6-dp micro-units per 1 mUSDC. */
export const MICRO = 1_000_000;

export const toMicro = (human: number): number => Math.round(human * MICRO);
export const fromMicro = (micro: number): number => micro / MICRO;

/** Pyth Hermes price-feed ids (verified live against hermes.pyth.network, 2026-12-07). */
export const PYTH_FEEDS = {
  BTC: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0a4a415b43",
  SOL: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
  ETH: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
} as const;

export type AssetSymbol = keyof typeof PYTH_FEEDS;

export const HERMES_URL = "https://hermes.pyth.network/v2/updates/price/latest";

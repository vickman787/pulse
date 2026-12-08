/**
 * GET /api/traction — Pulse traction numbers, all from real on-chain data.
 *
 * Nothing here is invented. The numbers come from exactly two sources:
 *
 *  1. The activity feed scan (app/api/activity/route.ts, imported server
 *     side, not re-derived): its classified events over the manifest
 *     markets give bets placed (swap events), volume (sum of swap mUSDC
 *     amounts), unique wallets (distinct fee payers across all events),
 *     markets resolved (distinct market PDAs with a resolve event), plus
 *     the raw create / resolve / claim event counts for cross-checking.
 *  2. The builder wallet's on-chain transfer history: a mini-faucet drip
 *     is one transaction from the builder wallet that sends exactly
 *     0.05 SOL and exactly 12 mUSDC to the same claimant wallet. Each
 *     such transaction is one claim, distinct recipients are the
 *     claimants. Anything else the builder sent (market seeding, test
 *     burner funding, faucet claims inbound) does not match both
 *     amounts and is not counted.
 *
 *  Markets created is the seed manifest total (data/markets.json). Known
 *  gap, stated on the page: markets created from the browser by other
 *  wallets are not in the manifest and do not appear in the activity
 *  feed, so the markets-created number covers seeded markets only, and
 *  bets / volume / wallets cover manifest markets only.
 *
 * RPC discipline follows the activity route: Helius first with the site
 * Origin, public RPC fallback, bounded time, honest errors. The activity
 * scan and the faucet scan run in parallel. If the activity scan fails
 * the route returns 502 like /api/activity does. If only the faucet scan
 * fails, the activity numbers are still returned with faucet fields null
 * and a faucetError string, so one failing scan never blanks the page.
 * The result is cached in memory for 60s and concurrent requests share
 * one in-flight scan.
 */
import { promises as fs } from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { Connection, PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { activityFetch, scan as scanActivity } from "@/app/api/activity/route";
import { BUILDER_PUBKEY, MUSDC_MINT, RPC_URL } from "@/lib/pm-amm/constants";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export interface TractionResponse {
  marketsCreated: number;
  betsPlaced: number;
  volumeUsdc: number;
  uniqueWallets: number;
  faucetClaims: number | null;
  faucetClaimants: number | null;
  marketsResolved: number;
  createEvents: number;
  resolveEvents: number;
  claimEvents: number;
  eventsScanned: number;
  faucetError: string | null;
  updatedAt: string;
  source: string;
}

const CACHE_TTL_MS = 60_000;
const FAUCET_SOL_LAMPORTS = 50_000_000;
const FAUCET_MUSDC_MICRO = 12_000_000;
const FAUCET_SIG_LIMIT = 1000;
const FAUCET_BATCH_SIZE = 20;
const FAUCET_DEADLINE_MS = 45_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface CachedTraction {
  at: number;
  payload: TractionResponse;
}

let cache: CachedTraction | null = null;
let inflight: Promise<TractionResponse> | null = null;

async function loadManifestCount(): Promise<number> {
  try {
    const file = path.join(process.cwd(), "data", "markets.json");
    const raw = await fs.readFile(file, "utf8");
    const parsed = JSON.parse(raw) as unknown[];
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

/** One JSON-RPC batch of getTransaction calls, through the same
 * Helius-first transport as the activity route. Returns per-signature
 * results; entries whose item errored are listed as failed so the caller
 * can retry them individually. */
async function fetchParsedBatch(
  signatures: string[],
): Promise<{
  results: { signature: string; tx: ParsedTransactionWithMeta | null }[];
  failed: string[];
}> {
  const body = signatures.map((sig, i) => ({
    jsonrpc: "2.0",
    id: i + 1,
    method: "getTransaction",
    params: [
      sig,
      { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 },
    ],
  }));
  const res = await activityFetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`batch getTransaction HTTP ${res.status}`);
  const json = (await res.json()) as {
    id: number;
    result?: ParsedTransactionWithMeta | null;
    error?: { code?: number; message: string };
  }[];
  if (!Array.isArray(json)) throw new Error("batch getTransaction returned a non-array");
  const results: { signature: string; tx: ParsedTransactionWithMeta | null }[] = [];
  const failed: string[] = [];
  signatures.forEach((sig, i) => {
    const item = json.find((r) => r.id === i + 1);
    if (!item || item.error || !item.result) {
      failed.push(sig);
    } else {
      results.push({ signature: sig, tx: item.result });
    }
  });
  return { results, failed };
}

/**
 * Count mini-faucet drips from the builder wallet's transfer history.
 * A drip is a tx whose fee payer is the builder and in which one
 * non-builder wallet gains exactly 0.05 SOL and exactly 12 mUSDC.
 * Returns the claim count and the distinct claimant wallets.
 */
async function scanFaucet(): Promise<{ claims: number; claimants: number }> {
  const deadline = Date.now() + FAUCET_DEADLINE_MS;
  const checkDeadline = () => {
    if (Date.now() > deadline) {
      throw new Error("faucet scan exceeded 45s, devnet RPC too slow right now");
    }
  };
  const connection = new Connection(RPC_URL, {
    commitment: "confirmed",
    fetch: activityFetch,
  });
  const builder = new PublicKey(BUILDER_PUBKEY);
  const sigs = await connection.getSignaturesForAddress(builder, {
    limit: FAUCET_SIG_LIMIT,
  });
  const signatures = sigs.map((s) => s.signature);

  const parsed: { signature: string; tx: ParsedTransactionWithMeta | null }[] = [];
  for (let i = 0; i < signatures.length; i += FAUCET_BATCH_SIZE) {
    checkDeadline();
    const batch = signatures.slice(i, i + FAUCET_BATCH_SIZE);
    let failed: string[] = batch;
    try {
      const { results, failed: batchFailed } = await fetchParsedBatch(batch);
      parsed.push(...results);
      failed = batchFailed;
    } catch (e) {
      console.warn(
        `[traction] faucet parsed batch failed (${e instanceof Error ? e.message : String(e)}), falling back to individual calls`,
      );
      failed = batch;
    }
    if (failed.length > 0) {
      for (const sig of failed) {
        checkDeadline();
        try {
          const tx = await connection.getParsedTransaction(sig, {
            commitment: "confirmed",
            maxSupportedTransactionVersion: 0,
          });
          parsed.push({ signature: sig, tx });
        } catch (err) {
          console.warn(
            `[traction] faucet getParsedTransaction failed for ${sig}: ${err instanceof Error ? err.message : String(err)}`,
          );
          parsed.push({ signature: sig, tx: null });
        }
        await sleep(50);
      }
    }
  }

  const claimants = new Set<string>();
  let claims = 0;
  const musdcMint = MUSDC_MINT.toBase58();
  for (const { tx } of parsed) {
    if (!tx || tx.meta?.err) continue;
    // Fee payer is accountKeys[0]; batch results carry pubkeys as plain
    // strings, web3.js parsed txs as PublicKey objects.
    const rawPayer = tx.transaction.message.accountKeys[0]?.pubkey as unknown as
      | string
      | { toBase58: () => string }
      | undefined;
    const payer = typeof rawPayer === "string" ? rawPayer : rawPayer?.toBase58();
    if (payer !== BUILDER_PUBKEY) continue;

    const keys = tx.transaction.message.accountKeys.map((k) => {
      const p = k.pubkey as unknown as string | { toBase58: () => string };
      return typeof p === "string" ? p : p.toBase58();
    });
    const solDelta = new Map<string, number>();
    (tx.meta?.preBalances ?? []).forEach((pre, i) => {
      const post = tx.meta?.postBalances?.[i] ?? pre;
      const key = keys[i];
      if (key) solDelta.set(key, post - pre);
    });
    // mUSDC gains per token-account owner.
    const musdcDelta = new Map<string, number>();
    const applyToken = (
      list: { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string } }[] | null | undefined,
      sign: 1 | -1,
    ) => {
      for (const b of list ?? []) {
        if (b.mint !== musdcMint || !b.owner) continue;
        musdcDelta.set(b.owner, (musdcDelta.get(b.owner) ?? 0) + sign * Number(b.uiTokenAmount.amount));
      }
    };
    applyToken(tx.meta?.preTokenBalances, -1);
    applyToken(tx.meta?.postTokenBalances, 1);

    for (const [owner, musdcGain] of musdcDelta) {
      if (owner === BUILDER_PUBKEY) continue;
      if (musdcGain === FAUCET_MUSDC_MICRO && solDelta.get(owner) === FAUCET_SOL_LAMPORTS) {
        claims += 1;
        claimants.add(owner);
        break;
      }
    }
  }
  return { claims, claimants: claimants.size };
}

async function buildTraction(): Promise<TractionResponse> {
  const [feed, manifestCount, faucet] = await Promise.all([
    scanActivity(),
    loadManifestCount(),
    scanFaucet().then(
      (f) => ({ ok: true as const, ...f }),
      (e: unknown) => ({
        ok: false as const,
        error: e instanceof Error ? e.message : String(e),
      }),
    ),
  ]);

  const events = feed.events;
  const swaps = events.filter((e) => e.type === "swap");
  const volumeUsdc =
    Math.round(swaps.reduce((sum, e) => sum + (e.amountUsdc ?? 0), 0) * 1_000_000) / 1_000_000;
  const uniqueWallets = new Set(
    events.map((e) => e.trader).filter((t): t is string => t !== null),
  ).size;
  const marketsResolved = new Set(
    events.filter((e) => e.type === "resolve").map((e) => e.marketPda),
  ).size;

  return {
    marketsCreated: manifestCount,
    betsPlaced: swaps.length,
    volumeUsdc,
    uniqueWallets,
    faucetClaims: faucet.ok ? faucet.claims : null,
    faucetClaimants: faucet.ok ? faucet.claimants : null,
    marketsResolved,
    createEvents: events.filter((e) => e.type === "create").length,
    resolveEvents: events.filter((e) => e.type === "resolve").length,
    claimEvents: events.filter((e) => e.type === "claim").length,
    eventsScanned: events.length,
    faucetError: faucet.ok ? null : faucet.error,
    updatedAt: new Date().toISOString(),
    source: "On-chain activity from Pulse markets on Solana devnet",
  };
}

export async function GET() {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) {
    return NextResponse.json(cache.payload);
  }
  try {
    if (!inflight) {
      inflight = buildTraction().finally(() => {
        inflight = null;
      });
    }
    const payload = await inflight;
    cache = { at: Date.now(), payload };
    return NextResponse.json(payload);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return NextResponse.json(
      { error: `traction unavailable (devnet RPC): ${message}` },
      { status: 502 },
    );
  }
}

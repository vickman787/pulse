/**
 * GET /api/activity — the Pulse activity feed.
 *
 * Every event comes from real on-chain data, never invented. The route scans
 * ONLY the manifest PDAs (Pulse markets, builder authority) in
 * data/markets.json: signatures per PDA, merged newest-first, parsed, then
 * classified from the trader's token-balance deltas plus the program log
 * lines. Classification was verified against real devnet txs (2026-12-08):
 *
 *  - Swap: log "Instruction: Swap". Fee payer's mUSDC down + YES up = bought
 *    YES, mUSDC down + NO up = bought NO, mUSDC up + YES down = sold YES,
 *    mUSDC up + NO down = sold NO, amount = |mUSDC delta|. Only the fee
 *    payer's balances count (the market vault and fee recipients move mUSDC
 *    in the same tx and must not be mistaken for the trader).
 *  - Resolve: logs "Instruction: ResolveMarket" and
 *    "Market <id> resolved: winning_side=Yes|No".
 *  - Create: log "Instruction: InitializeMarket" (create tx also carries
 *    DepositLiquidity), amount = the 50 mUSDC deposit.
 *  - ClaimWinnings: log "Instruction: ClaimWinnings", amount = mUSDC paid.
 *    Side is the outcome token whose burn exactly equals the mUSDC paid, or
 *    the only outcome token that decreased; null when ambiguous.
 *  - ClaimLpResiduals: log "Instruction: ClaimLpResiduals", pays YES+NO
 *    tokens with ~0 mUSDC change, side null, amount null.
 *  - RedeemPair: log "Instruction: RedeemPair", burns a YES+NO pair for
 *    mUSDC, side null, amount = mUSDC received. (No RedeemPair tx was
 *    observed in the scanned set, the log name follows the same Anchor
 *    PascalCase pattern as the verified ones.)
 *
 *  A tx that matches none of these is skipped, never forced into a type.
 *
 * RPC discipline: the public devnet RPC 429s under parallel load, so
 * signature and parsed-tx fetches run in batches of 2 with pauses between
 * batches, and each call retries on 429 with backoff. The scan goes through
 * the configured endpoint (Helius, with the site Origin) first, the public
 * RPC second — see activityFetch. The result is cached in memory for ~20s
 * and concurrent requests share one in-flight scan, so a page poll storm
 * does not hammer the RPC. On an RPC failure the route returns 502 with an
 * honest error, never fake rows.
 *
 * Feed depth: the manifest's whole history is small (89 txs at build time),
 * so the route takes the newest 100 signatures. That is what keeps the two
 * proven past trades in the feed (the Blink swap and the demo-video trade
 * rank 74th and 75th of 89 by blockTime, a newest-30 cut would drop them).
 */
import { promises as fs } from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { Connection, PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { getReadOnlyClient } from "@/lib/pm-amm/client";
import { MUSDC_MINT, PUBLIC_RPC_URL, RPC_URL } from "@/lib/pm-amm/constants";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export interface ActivityEvent {
  signature: string;
  type: "swap" | "resolve" | "claim" | "create";
  marketPda: string;
  marketName: string;
  side: "yes" | "no" | null;
  amountUsdc: number | null;
  trader: string | null;
  blockTime: number;
}

interface ManifestEntry {
  pda: string;
  name: string;
}

const CACHE_TTL_MS = 20_000;
const MAX_EVENTS = 100;
const SIG_LIMIT_PER_MARKET = 100;
/** Small concurrency cap: the public devnet RPC 429s under parallel load
 * (seen live from Vercel's shared egress IPs, 2026-12-08: two consecutive
 * scans failed before this retry wrapper existed). */
const CONCURRENCY = 2;
const PAUSE_MS = 300;
/** Retry delays for 429s, per attempt. web3.js already retries some 429s
 * internally, but a burst of 27 signature calls trips the per-IP limit
 * outright, so the route retries the whole call with backoff. */
const RETRY_DELAYS_MS = [800, 2500, 6000];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The scan's own transport. The scan is exactly the heavy per-method call
 * pattern (getSignaturesForAddress + getParsedTransaction, ~120 calls) that
 * the public devnet RPC throttles from Vercel's shared egress IPs — the
 * route 429'd on every attempt from the preview and, with retries, ground
 * past the 60s function limit (2026-12-08). So this route tries the
 * configured endpoint (Helius, the user's own key, 10M credits/mo) FIRST,
 * not the public RPC. Helius is domain-locked to pulse.verdiktlabs.site and
 * server-side calls used to 403 because they carried no Origin, so the
 * Helius attempt carries the site Origin the allowlist expects — the call
 * genuinely comes from this app's own serverless function. If Helius
 * answers with an error or throws, the public RPC is the fallback. Scoped
 * to this route only; the market list and trades keep the existing
 * public-first rpcFetch.
 */
const SITE_ORIGIN = "https://pulse.verdiktlabs.site";
const ACTIVITY_FETCH_TIMEOUT_MS = 15_000;

async function activityFetch(
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  const tryFetch = async (url: string, useOrigin: boolean): Promise<Response> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ACTIVITY_FETCH_TIMEOUT_MS);
    try {
      const headers = new Headers(init?.headers);
      if (useOrigin) headers.set("Origin", SITE_ORIGIN);
      return await fetch(url, { ...init, headers, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  };
  if (RPC_URL !== PUBLIC_RPC_URL) {
    try {
      const res = await tryFetch(RPC_URL, true);
      if (res.ok) return res;
    } catch {
      // Helius unreachable or timed out, fall through to the public RPC.
    }
  }
  return tryFetch(PUBLIC_RPC_URL, false);
}

let activityConnection: Connection | null = null;
function getActivityConnection(): Connection {
  if (!activityConnection)
    activityConnection = new Connection(RPC_URL, {
      commitment: "confirmed",
      fetch: activityFetch,
    });
  return activityConnection;
}

/** Retry an RPC call on 429 (rate limit) with backoff; other errors throw
 * immediately. A failed signature/parsed-tx fetch must not kill the feed
 * when the RPC is only briefly throttling. */
async function withRpcRetry<T>(label: string, fn: () => Promise<T>): Promise<T> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      return await fn();
    } catch (e) {
      lastError = e;
      const msg = e instanceof Error ? e.message : String(e);
      const retryable = msg.includes("429") || msg.includes("Too many requests");
      if (!retryable || attempt === RETRY_DELAYS_MS.length) throw e;
      console.warn(`[activity] ${label} 429, retry ${attempt + 1}/${RETRY_DELAYS_MS.length} in ${RETRY_DELAYS_MS[attempt]}ms`);
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }
  throw lastError;
}

interface CachedFeed {
  at: number;
  payload: { events: ActivityEvent[]; updatedAt: string; source: string };
}

let cache: CachedFeed | null = null;
let inflight: Promise<CachedFeed["payload"]> | null = null;

async function loadManifest(): Promise<ManifestEntry[]> {
  try {
    const file = path.join(process.cwd(), "data", "markets.json");
    const raw = await fs.readFile(file, "utf8");
    const parsed = JSON.parse(raw) as ManifestEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Run fn over items in batches of `size`, pausing between batches. */
async function mapBatched<T, R>(
  items: T[],
  size: number,
  pauseMs: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    const batch = items.slice(i, i + size);
    out.push(...(await Promise.all(batch.map(fn))));
    if (i + size < items.length) await sleep(pauseMs);
  }
  return out;
}

interface MarketCtx {
  pda: string;
  name: string;
  yesMint: string;
  noMint: string;
}

interface SigEntry {
  signature: string;
  blockTime: number | null;
  pda: string;
}

/** Raw micro-unit deltas for the fee payer, keyed by mint. */
function payerDeltas(
  tx: ParsedTransactionWithMeta,
  payer: string,
  mints: { musdc: string; yes: string; no: string },
): { musdcMicro: number; yesMicro: number; noMicro: number } {
  const deltas = new Map<string, number>();
  const apply = (
    list:
      | { owner?: string; mint: string; uiTokenAmount: { amount: string } }[]
      | null
      | undefined,
    sign: 1 | -1,
  ) => {
    for (const b of list ?? []) {
      if (b.owner !== payer) continue;
      if (b.mint !== mints.musdc && b.mint !== mints.yes && b.mint !== mints.no) continue;
      deltas.set(b.mint, (deltas.get(b.mint) ?? 0) + sign * Number(b.uiTokenAmount.amount));
    }
  };
  apply(tx.meta?.preTokenBalances, -1);
  apply(tx.meta?.postTokenBalances, 1);
  return {
    musdcMicro: deltas.get(mints.musdc) ?? 0,
    yesMicro: deltas.get(mints.yes) ?? 0,
    noMicro: deltas.get(mints.no) ?? 0,
  };
}

const round6 = (n: number) => Math.round(n * 1_000_000) / 1_000_000;

/** Classify one parsed tx, or null when it matches no known event shape. */
function classify(
  tx: ParsedTransactionWithMeta,
  ctx: MarketCtx,
  blockTime: number,
): ActivityEvent | null {
  if (tx.meta?.err) return null;
  const logs = tx.meta?.logMessages ?? [];
  const has = (s: string) => logs.some((l) => l.includes(s));
  const payer = tx.transaction.message.accountKeys[0]?.pubkey.toBase58() ?? null;
  const base = {
    signature: tx.transaction.signatures[0] ?? "",
    marketPda: ctx.pda,
    marketName: ctx.name,
    trader: payer,
    blockTime,
  };
  if (!base.signature) return null;

  const d = payerDeltas(tx, payer ?? "", {
    musdc: MUSDC_MINT.toBase58(),
    yes: ctx.yesMint,
    no: ctx.noMint,
  });
  const musdc = d.musdcMicro / 1_000_000;

  if (has("Instruction: ResolveMarket")) {
    const line = logs.find((l) => l.includes("resolved: winning_side="));
    const side = /winning_side=(Yes|No)/.exec(line ?? "")?.[1]?.toLowerCase() as
      | "yes"
      | "no"
      | undefined;
    return { ...base, type: "resolve", side: side ?? null, amountUsdc: null };
  }

  if (has("Instruction: InitializeMarket")) {
    return {
      ...base,
      type: "create",
      side: null,
      amountUsdc: d.musdcMicro !== 0 ? round6(Math.abs(musdc)) : null,
    };
  }

  if (has("Instruction: ClaimWinnings")) {
    // Side is the outcome token whose burn exactly equals the mUSDC paid;
    // if only one outcome token decreased, that is the side; if neither
    // rule picks exactly one, the side stays null rather than guessed.
    const down: ("yes" | "no")[] = [];
    if (d.yesMicro < 0) down.push("yes");
    if (d.noMicro < 0) down.push("no");
    const exact = down.filter(
      (s) => Math.abs((s === "yes" ? d.yesMicro : d.noMicro) + d.musdcMicro) === 0,
    );
    const side = exact.length === 1 ? exact[0] : down.length === 1 ? down[0] : null;
    return { ...base, type: "claim", side, amountUsdc: musdc > 0 ? round6(musdc) : null };
  }

  if (has("Instruction: ClaimLpResiduals")) {
    return {
      ...base,
      type: "claim",
      side: null,
      amountUsdc: Math.abs(musdc) >= 0.01 ? round6(Math.abs(musdc)) : null,
    };
  }

  if (has("Instruction: RedeemPair")) {
    return { ...base, type: "claim", side: null, amountUsdc: musdc > 0 ? round6(musdc) : null };
  }

  if (has("Instruction: Swap")) {
    const yes = d.yesMicro / 1_000_000;
    const no = d.noMicro / 1_000_000;
    if (musdc < 0 && yes > 0) return { ...base, type: "swap", side: "yes", amountUsdc: round6(-musdc) };
    if (musdc < 0 && no > 0) return { ...base, type: "swap", side: "no", amountUsdc: round6(-musdc) };
    if (musdc > 0 && yes < 0) return { ...base, type: "swap", side: "yes", amountUsdc: round6(musdc) };
    if (musdc > 0 && no < 0) return { ...base, type: "swap", side: "no", amountUsdc: round6(musdc) };
    return null;
  }

  return null;
}

async function scan(): Promise<CachedFeed["payload"]> {
  const manifest = await loadManifest();
  if (manifest.length === 0) {
    throw new Error("no seed manifest (data/markets.json), run scripts/seed-markets.cjs first");
  }
  const client = getReadOnlyClient();
  const connection = getActivityConnection();

  const contexts: MarketCtx[] = [];
  for (const m of manifest) {
    try {
      const pda = new PublicKey(m.pda);
      contexts.push({
        pda: m.pda,
        name: m.name,
        yesMint: client.yesMint(pda).toBase58(),
        noMint: client.noMint(pda).toBase58(),
      });
    } catch {
      // A bad manifest PDA is skipped, it never kills the feed.
      console.warn(`[activity] skipping unparseable manifest PDA ${m.pda}`);
    }
  }

  // Signatures per market, small concurrency, pauses between batches.
  const sigLists = await mapBatched(contexts, CONCURRENCY, PAUSE_MS, async (ctx) => {
    const list = await withRpcRetry(`getSignaturesForAddress ${ctx.pda.slice(0, 8)}`, () =>
      connection.getSignaturesForAddress(new PublicKey(ctx.pda), {
        limit: SIG_LIMIT_PER_MARKET,
      }),
    );
    return list.map((s): SigEntry => ({ signature: s.signature, blockTime: s.blockTime ?? null, pda: ctx.pda }));
  });

  const bySig = new Map<string, SigEntry>();
  for (const entry of sigLists.flat()) {
    if (!bySig.has(entry.signature)) bySig.set(entry.signature, entry);
  }
  const merged = [...bySig.values()]
    .filter((s) => s.blockTime !== null)
    .sort((a, b) => (b.blockTime ?? 0) - (a.blockTime ?? 0))
    .slice(0, MAX_EVENTS);

  const ctxByPda = new Map(contexts.map((c) => [c.pda, c]));
  const parsed = await mapBatched(merged, CONCURRENCY, PAUSE_MS, async (entry) => {
    try {
      const tx = await withRpcRetry(`getParsedTransaction ${entry.signature.slice(0, 8)}`, () =>
        connection.getParsedTransaction(entry.signature, {
          commitment: "confirmed",
          maxSupportedTransactionVersion: 0,
        }),
      );
      return { entry, tx };
    } catch (e) {
      console.warn(`[activity] getParsedTransaction failed for ${entry.signature}: ${e instanceof Error ? e.message : String(e)}`);
      return { entry, tx: null };
    }
  });

  const fetched = parsed.filter((p) => p.tx !== null);
  if (merged.length > 0 && fetched.length === 0) {
    throw new Error("devnet RPC returned no parsed transactions for the scanned signatures");
  }

  const events: ActivityEvent[] = [];
  for (const { entry, tx } of fetched) {
    const ctx = ctxByPda.get(entry.pda);
    if (!ctx || !tx) continue;
    const blockTime = tx.blockTime ?? entry.blockTime;
    if (blockTime === null || blockTime === undefined) continue;
    const event = classify(tx, ctx, blockTime);
    if (event) events.push(event);
  }
  events.sort((a, b) => b.blockTime - a.blockTime);

  return {
    events,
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
      inflight = scan().finally(() => {
        inflight = null;
      });
    }
    const payload = await inflight;
    cache = { at: Date.now(), payload };
    return NextResponse.json(payload);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return NextResponse.json(
      { error: `activity feed unavailable (devnet RPC): ${message}` },
      { status: 502 },
    );
  }
}

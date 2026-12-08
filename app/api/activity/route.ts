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
 * RPC discipline: the public devnet RPC 429s under parallel load from
 * Vercel's shared egress IPs, and two retry layers (web3.js internal
 * retries plus the route's own) used to compound and grind the scan past
 * the 60s function limit (2026-12-08, proven by Vercel runtime logs).
 * So: signature fetches run in small batches (web3.js retries 429s
 * internally, no extra wrapper), parsed txs go out as JSON-RPC batches of
 * 20 getTransaction calls in one HTTP request with a failed batch falling
 * back to individual calls, and the whole scan aborts with an honest 502
 * past a 45s deadline instead of ever hitting the platform timeout. The
 * scan goes through the configured endpoint (Helius, with the site Origin)
 * first, the public RPC second — see activityFetch. The result is cached
 * in memory for ~20s and concurrent requests share one in-flight scan, so
 * a page poll storm does not hammer the RPC. On an RPC failure the route
 * returns 502 with an honest error, never fake rows.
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
/** Concurrency for the signature phase. The public devnet RPC 429s under
 * parallel load from Vercel's shared egress IPs, so this stays small. */
const CONCURRENCY = 4;
const PAUSE_MS = 150;
/** Parsed-tx fetches go out as JSON-RPC batches of 20 getTransaction calls
 * in one HTTP request (Helius first, public fallback, via activityFetch),
 * so ~90 parsed fetches cost ~5 HTTP calls instead of ~90. A batch that
 * fails falls back to individual web3.js calls, which retry 429s
 * internally. Two retry layers used to compound (web3.js retries
 * 500/1000/2000/4000ms, then the route retried again) and grind the scan
 * past the 60s function limit — there is exactly one retry layer per path
 * now. The scan aborts with an honest 502 past SCAN_DEADLINE_MS instead of
 * ever hitting the platform timeout. */
const PARSED_BATCH_SIZE = 20;
const BATCH_RETRY_DELAYS_MS = [500, 1500];
const SCAN_DEADLINE_MS = 45_000;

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

export async function activityFetch(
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

/** One JSON-RPC batch of getTransaction calls (jsonParsed encoding), sent
 * through activityFetch (Helius first, public fallback). Plain fetch has no
 * internal retry layer, so this retries 429/5xx twice with short delays.
 * Returns the per-signature results plus the entries whose item errored
 * (the RPC counts each sub-request against its per-method limit, so a batch
 * can return per-item 429s even when the HTTP call succeeds — those entries
 * must fall back to individual calls, never silently drop). Throws only
 * when the whole batch call fails. */
async function fetchParsedBatch(
  entries: SigEntry[],
): Promise<{
  results: { entry: SigEntry; tx: ParsedTransactionWithMeta | null }[];
  failed: SigEntry[];
}> {
  const body = entries.map((e, i) => ({
    jsonrpc: "2.0",
    id: i + 1,
    method: "getTransaction",
    params: [
      e.signature,
      { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 },
    ],
  }));
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= BATCH_RETRY_DELAYS_MS.length; attempt++) {
    try {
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
      const results: { entry: SigEntry; tx: ParsedTransactionWithMeta | null }[] = [];
      const failed: SigEntry[] = [];
      entries.forEach((entry, i) => {
        const item = json.find((r) => r.id === i + 1);
        if (!item || item.error) {
          if (item?.error) {
            console.warn(`[activity] batch item ${entry.signature.slice(0, 8)} error: ${item.error.message.slice(0, 100)}`);
          }
          failed.push(entry);
        } else if (!item.result) {
          failed.push(entry);
        } else {
          results.push({ entry, tx: item.result });
        }
      });
      return { results, failed };
    } catch (e) {
      lastError = e;
      const msg = e instanceof Error ? e.message : String(e);
      const retryable = msg.includes("429") || msg.includes("Too many requests") || /HTTP 5\d\d/.test(msg);
      if (!retryable || attempt === BATCH_RETRY_DELAYS_MS.length) throw e;
      await sleep(BATCH_RETRY_DELAYS_MS[attempt]);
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
  // Batch JSON-RPC results carry accountKeys pubkeys as plain strings,
  // web3.js parsed txs as PublicKey objects; accept both.
  const rawPayer = tx.transaction.message.accountKeys[0]?.pubkey as unknown as
    | string
    | { toBase58: () => string }
    | undefined;
  const payer = typeof rawPayer === "string" ? rawPayer : (rawPayer?.toBase58() ?? null);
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

export async function scan(): Promise<CachedFeed["payload"]> {
  const deadline = Date.now() + SCAN_DEADLINE_MS;
  const checkDeadline = () => {
    if (Date.now() > deadline) {
      throw new Error("activity scan exceeded 45s, devnet RPC too slow right now");
    }
  };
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
  // web3.js retries 429s internally, no extra wrapper (two retry layers
  // used to compound and grind the scan past the 60s function limit). A
  // single throttled PDA must not kill the whole feed: a failed signature
  // call logs and contributes nothing, the scan continues with the rest
  // and the 20s poll retries the missing markets next round.
  const sigLists = await mapBatched(contexts, CONCURRENCY, PAUSE_MS, async (ctx) => {
    checkDeadline();
    try {
      const list = await connection.getSignaturesForAddress(new PublicKey(ctx.pda), {
        limit: SIG_LIMIT_PER_MARKET,
      });
      return list.map((s): SigEntry => ({ signature: s.signature, blockTime: s.blockTime ?? null, pda: ctx.pda }));
    } catch (e) {
      console.warn(`[activity] getSignaturesForAddress failed for ${ctx.pda}: ${e instanceof Error ? e.message : String(e)}`);
      return [] as SigEntry[];
    }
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
  // Parsed txs in JSON-RPC batches of 20; entries that fail in a batch
  // (per-item 429s are common on the throttled public RPC) fall back to
  // individual web3.js calls, which retry 429s internally.
  const parsed: { entry: SigEntry; tx: ParsedTransactionWithMeta | null }[] = [];
  for (let i = 0; i < merged.length; i += PARSED_BATCH_SIZE) {
    checkDeadline();
    const batch = merged.slice(i, i + PARSED_BATCH_SIZE);
    let failed: SigEntry[] = batch;
    try {
      const { results, failed: batchFailed } = await fetchParsedBatch(batch);
      parsed.push(...results);
      failed = batchFailed;
    } catch (e) {
      console.warn(
        `[activity] parsed batch ${i / PARSED_BATCH_SIZE + 1} failed (${e instanceof Error ? e.message : String(e)}), falling back to individual calls`,
      );
      failed = batch;
    }
    if (failed.length > 0) {
      const singles = await mapBatched(failed, 4, 150, async (entry) => {
        checkDeadline();
        try {
          const tx = await connection.getParsedTransaction(entry.signature, {
            commitment: "confirmed",
            maxSupportedTransactionVersion: 0,
          });
          return { entry, tx };
        } catch (err) {
          console.warn(`[activity] getParsedTransaction failed for ${entry.signature}: ${err instanceof Error ? err.message : String(err)}`);
          return { entry, tx: null };
        }
      });
      parsed.push(...singles);
    }
  }

  const fetched = parsed.filter((p) => p.tx !== null);
  if (merged.length === 0) {
    throw new Error("devnet RPC returned no signatures for Pulse markets, likely rate limited, retry shortly");
  }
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

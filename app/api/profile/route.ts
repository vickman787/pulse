/**
 * GET /api/profile?wallet=<base58 address> — one wallet's Pulse profile.
 *
 * Every row comes from real on-chain data, never invented:
 *  - created: all markets on devnet whose authority is the wallet, from
 *    fetchAllMarkets() — this includes browser-created markets, which are
 *    NOT in the manifest.
 *  - positions: for each manifest market in data/markets.json, the wallet's
 *    YES / NO token balances; only markets where the wallet holds yes > 0
 *    or no > 0 are returned, joined with the MarketView for that PDA
 *    (name, price, clock, resolution, pool), with the manifest name as
 *    fallback when the view is missing.
 *
 * RPC discipline follows the activity route: the position reads run
 * through the same Helius-first transport (the configured endpoint first,
 * with the site Origin the Helius allowlist expects, public RPC second).
 * The public RPC 429s under parallel load from Vercel's shared egress
 * IPs, and the plain public-first transport falls back to a Helius call
 * with no Origin, which 403s — from the preview deployment that silently
 * dropped a real position (the demo burner's resolved 5-min BTC market)
 * and 502d whole scans. Position reads run in small batches (4 at a time,
 * 150ms pause) with one retry after a 1s pause; the whole scan aborts
 * with an honest 502 past a 45s deadline instead of ever hitting the
 * platform timeout. The result is cached in memory for 20s per wallet
 * and concurrent requests for the same wallet share one in-flight scan.
 */
import { promises as fs } from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { Connection, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { fetchAllMarkets, getReadOnlyClient, type MarketView } from "@/lib/pm-amm/client";
import { PUBLIC_RPC_URL, RPC_URL } from "@/lib/pm-amm/constants";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export interface ProfilePosition {
  pda: string;
  name: string;
  yes: number;
  no: number;
  claimableUsdc: number;
  yesPrice: number;
  endTs: number;
  secondsLeft: number;
  expired: boolean;
  resolved: boolean;
  winner: "yes" | "no" | null;
  liquidityUsdc: number;
}

export interface ProfileResponse {
  wallet: string;
  positions: ProfilePosition[];
  created: MarketView[];
  updatedAt: string;
}

interface ManifestEntry {
  pda: string;
  name: string;
  endTs?: number;
}

const CACHE_TTL_MS = 20_000;
const CONCURRENCY = 4;
const PAUSE_MS = 150;
const SCAN_DEADLINE_MS = 45_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface CachedProfile {
  at: number;
  payload: ProfileResponse;
}

const cache = new Map<string, CachedProfile>();
const inflight = new Map<string, Promise<ProfileResponse>>();

/**
 * The profile scan's own transport, copied from the activity route: the
 * scan is exactly the heavy per-method call pattern the public devnet RPC
 * throttles from Vercel's shared egress IPs, so this route tries the
 * configured endpoint (Helius, the user's own key, 10M credits/mo) FIRST,
 * not the public RPC. Helius is domain-locked to pulse.verdiktlabs.site
 * and server-side calls used to 403 because they carried no Origin, so
 * the Helius attempt carries the site Origin the allowlist expects. If
 * Helius answers with an error or throws, the public RPC is the fallback.
 */
const SITE_ORIGIN = "https://pulse.verdiktlabs.site";
const PROFILE_FETCH_TIMEOUT_MS = 15_000;

async function profileFetch(
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  const tryFetch = async (url: string, useOrigin: boolean): Promise<Response> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), PROFILE_FETCH_TIMEOUT_MS);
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

let profileConnection: Connection | null = null;
function getProfileConnection(): Connection {
  if (!profileConnection)
    profileConnection = new Connection(RPC_URL, {
      commitment: "confirmed",
      fetch: profileFetch,
    });
  return profileConnection;
}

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

/**
 * One wallet's YES / NO balances on one market, read through the
 * Helius-first connection. Claimable is computed from the MarketView
 * (1 mUSDC per winning token once resolved), the same rule
 * fetchPosition() applies — the view is already in hand from
 * fetchAllMarkets(), so no second market fetch is needed per position.
 */
async function readPosition(
  connection: Connection,
  pda: PublicKey,
  owner: PublicKey,
  view: MarketView | undefined,
): Promise<{ yes: number; no: number; claimableUsdc: number }> {
  const client = getReadOnlyClient();
  const yesAta = getAssociatedTokenAddressSync(client.yesMint(pda), owner);
  const noAta = getAssociatedTokenAddressSync(client.noMint(pda), owner);
  const parsed = await connection.getMultipleParsedAccounts([yesAta, noAta]);
  const read = (entry: (typeof parsed.value)[number]): number => {
    const data = entry?.data;
    if (data && typeof data === "object" && "parsed" in data) {
      return Number(data.parsed.info.tokenAmount.uiAmount ?? 0);
    }
    return 0;
  };
  const yes = read(parsed.value[0]);
  const no = read(parsed.value[1]);
  const claimableUsdc =
    view?.resolved && view.winner === "yes" ? yes : view?.resolved && view.winner === "no" ? no : 0;
  return { yes, no, claimableUsdc };
}

async function scan(wallet: string): Promise<ProfileResponse> {
  const deadline = Date.now() + SCAN_DEADLINE_MS;
  const checkDeadline = () => {
    if (Date.now() > deadline) {
      throw new Error("profile scan exceeded 45s, devnet RPC too slow right now");
    }
  };
  const owner = new PublicKey(wallet);
  const manifest = await loadManifest();
  const views = await fetchAllMarkets();
  checkDeadline();
  const viewByPda = new Map(views.map((v) => [v.pda, v]));
  const created = views.filter((v) => v.authority === wallet);
  const connection = getProfileConnection();

  // Positions on manifest markets only (38 reads, batched). A single
  // throttled market must not kill the whole profile: a failed position
  // read is retried once after a pause, and only a second failure logs
  // and contributes nothing.
  const nowSecs = Math.floor(Date.now() / 1000);
  const rawPositions = await mapBatched(manifest, CONCURRENCY, PAUSE_MS, async (entry) => {
    checkDeadline();
    try {
      const pda = new PublicKey(entry.pda);
      const view = viewByPda.get(entry.pda);
      let pos;
      try {
        pos = await readPosition(connection, pda, owner, view);
      } catch {
        await sleep(1000);
        checkDeadline();
        pos = await readPosition(connection, pda, owner, view);
      }
      if (pos.yes <= 0 && pos.no <= 0) return null;
      const endTs = view?.endTs ?? entry.endTs ?? nowSecs;
      const position: ProfilePosition = {
        pda: entry.pda,
        name: view?.name ?? entry.name,
        yes: pos.yes,
        no: pos.no,
        claimableUsdc: pos.claimableUsdc,
        yesPrice: view?.yesPrice ?? 0.5,
        endTs,
        secondsLeft: view?.secondsLeft ?? Math.max(0, endTs - nowSecs),
        expired: view?.expired ?? endTs <= nowSecs,
        resolved: view?.resolved ?? false,
        winner: view?.winner ?? null,
        liquidityUsdc: view?.liquidityUsdc ?? 0,
      };
      return position;
    } catch (e) {
      console.warn(
        `[profile] position read failed for ${entry.pda}: ${e instanceof Error ? e.message : String(e)}`,
      );
      return null;
    }
  });

  const positions = rawPositions.filter((p): p is ProfilePosition => p !== null);
  // Live positions first, soonest-ending first; resolved last.
  positions.sort((a, b) => {
    const aLive = !a.resolved && !a.expired ? 0 : 1;
    const bLive = !b.resolved && !b.expired ? 0 : 1;
    return aLive - bLive || a.endTs - b.endTs;
  });

  return { wallet, positions, created, updatedAt: new Date().toISOString() };
}

export async function GET(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet");
  if (!wallet) {
    return NextResponse.json({ error: "wallet query param is required" }, { status: 400 });
  }
  try {
    new PublicKey(wallet);
  } catch {
    return NextResponse.json({ error: "wallet is not a valid Solana address" }, { status: 400 });
  }

  const cached = cache.get(wallet);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return NextResponse.json(cached.payload);
  }
  try {
    let pending = inflight.get(wallet);
    if (!pending) {
      pending = scan(wallet).finally(() => {
        inflight.delete(wallet);
      });
      inflight.set(wallet, pending);
    }
    const payload = await pending;
    cache.set(wallet, { at: Date.now(), payload });
    return NextResponse.json(payload);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return NextResponse.json(
      { error: `profile unavailable (devnet RPC): ${message}` },
      { status: 502 },
    );
  }
}

/**
 * GET /api/profile?wallet=<base58 address> — one wallet's Pulse profile.
 *
 * Every row comes from real on-chain data, never invented:
 *  - created: all markets on devnet whose authority is the wallet, from
 *    fetchAllMarkets() — this includes browser-created markets, which are
 *    NOT in the manifest.
 *  - positions: for each manifest market in data/markets.json, the wallet's
 *    YES / NO token balances via fetchPosition(); only markets where the
 *    wallet holds yes > 0 or no > 0 are returned, joined with the
 *    MarketView for that PDA (name, price, clock, resolution, pool), with
 *    the manifest name as fallback when the view is missing.
 *
 * RPC discipline follows the activity route: position reads run in small
 * batches (4 at a time, 150ms pause), the whole scan aborts with an honest
 * 502 past a 45s deadline instead of ever hitting the platform timeout.
 * The result is cached in memory for 20s per wallet and concurrent
 * requests for the same wallet share one in-flight scan.
 */
import { promises as fs } from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { fetchAllMarkets, fetchPosition, type MarketView } from "@/lib/pm-amm/client";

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

  // Positions on manifest markets only (38 reads, batched). A single
  // throttled market must not kill the whole profile: a failed position
  // read is retried once after a pause (from Vercel the public RPC 429s
  // under load and the Helius fallback 403s without an Origin, so a
  // first-attempt failure is common late in the scan), and only a second
  // failure logs and contributes nothing.
  const nowSecs = Math.floor(Date.now() / 1000);
  const rawPositions = await mapBatched(manifest, CONCURRENCY, PAUSE_MS, async (entry) => {
    checkDeadline();
    try {
      const pda = new PublicKey(entry.pda);
      let pos;
      try {
        pos = await fetchPosition(pda, owner);
      } catch {
        await sleep(1000);
        checkDeadline();
        pos = await fetchPosition(pda, owner);
      }
      if (pos.yes <= 0 && pos.no <= 0) return null;
      const view = viewByPda.get(entry.pda);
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
        `[profile] fetchPosition failed for ${entry.pda}: ${e instanceof Error ? e.message : String(e)}`,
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

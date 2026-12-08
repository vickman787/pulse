/**
 * Keeper core: evaluate seeded markets that have passed their end time and
 * resolve the ones whose outcome is unambiguous.
 *
 * Rules (deliberately conservative — a wrong resolution is worse than a late
 * one):
 *  1. Chain state first: fetch the market on-chain. Skip if already resolved
 *     (idempotent — re-running the keeper never double-resolves), or if the
 *     market is not yet past endTs + GRACE_SECS.
 *  2. Condition: every seeded market is "ASSET > $TARGET by endTs".
 *     YES wins iff the spot price at resolution time is > target, else NO.
 *     A price is unambiguous by construction (a single number vs a target);
 *     the run is aborted for a market if no price source answers.
 *  3. Signing: resolveMarket is authority-only, so the keeper signs with the
 *     builder keypair from PULSE_KEEPER_KEYPAIR (base58 secret, set in the
 *     Vercel env — never committed). If it is absent the run is a dry run:
 *     it reports what it WOULD resolve and resolves nothing.
 *  4. The seed manifest (data/markets.json) is the source of each market's
 *     condition. Without it the keeper cannot know the target and resolves
 *     nothing.
 */
import { promises as fs } from "fs";
import path from "path";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import bs58 from "bs58";
import { MUSDC_MINT, PROGRAM_ID, RPC_URL, type AssetSymbol } from "../pm-amm/constants";
import { fetchMarketByPda, resolveMarket } from "../pm-amm/client";
import { fetchPrices } from "./pyth";
import { setLastRun, type KeeperMarketResult, type KeeperRun } from "./store";

export interface SeededMarket {
  marketId: number;
  pda: string;
  name: string;
  asset: AssetSymbol;
  /** YES wins iff spot price > target at resolution time. */
  target: number;
  endTs: number;
  createdAt: string;
}

/** Seconds after endTs before the keeper touches a market (final price settles). */
const GRACE_SECS = 60;

async function loadManifest(): Promise<SeededMarket[]> {
  try {
    const file = path.join(process.cwd(), "data", "markets.json");
    const raw = await fs.readFile(file, "utf8");
    const parsed = JSON.parse(raw) as SeededMarket[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function keeperClient(): PmAmmClient | null {
  const secret = process.env.PULSE_KEEPER_KEYPAIR;
  if (!secret) return null;
  const kp = Keypair.fromSecretKey(bs58.decode(secret.trim()));
  const connection = new Connection(RPC_URL, "confirmed");
  const provider = new AnchorProvider(connection, new Wallet(kp), { commitment: "confirmed" });
  return PmAmmClient.fromProvider(provider, PROGRAM_ID, MUSDC_MINT);
}

export async function runKeeper(): Promise<KeeperRun> {
  const started = Date.now();
  const signingClient = keeperClient();
  const dryRun = signingClient === null;
  const results: KeeperMarketResult[] = [];
  let error: string | undefined;

  try {
    const manifest = await loadManifest();
    if (manifest.length === 0) {
      return finish({
        started,
        dryRun,
        results,
        error: "no seed manifest (data/markets.json), run scripts/seed-markets.cjs first",
      });
    }

    const nowSecs = Math.floor(Date.now() / 1000);
    const due = manifest.filter((m) => nowSecs >= m.endTs + GRACE_SECS);
    if (due.length === 0) {
      return finish({
        started,
        dryRun,
        results,
        error: undefined,
      });
    }

    // Prices first, one call per asset (Hermes batches ids in one request).
    const prices = await fetchPrices(due.map((m) => m.asset));
    const priceByAsset = new Map(prices.map((p) => [p.asset, p]));

    for (const seed of due) {
      const pda = new PublicKey(seed.pda);
      const base: KeeperMarketResult = {
        // Seeded ids are our own randomU48 (< 2^53) so String() is exact.
        marketId: String(seed.marketId),
        pda: seed.pda,
        name: seed.name,
        action: "skipped",
        reason: "",
      };
      try {
        // 1. Chain state first — never resolve blind.
        const fetched = await fetchMarketByPda(pda);
        if (!fetched) {
          results.push({ ...base, reason: "market not found on-chain" });
          continue;
        }
        if (fetched.account.resolved) {
          results.push({
            ...base,
            reason: `already resolved (winningSide=${fetched.account.winningSide})`,
          });
          continue;
        }
        if (fetched.view.endTs > nowSecs) {
          results.push({ ...base, reason: "not expired on-chain yet" });
          continue;
        }
        // 2. Price condition.
        const price = priceByAsset.get(seed.asset);
        if (!price) {
          results.push({ ...base, action: "error", reason: `no price for ${seed.asset}` });
          continue;
        }
        const side: "yes" | "no" = price.price > seed.target ? "yes" : "no";
        const reason = `${seed.asset} $${price.price.toLocaleString()} ${side === "yes" ? ">" : "<="} $${seed.target.toLocaleString()} (${price.source})`;
        if (dryRun) {
          results.push({ ...base, action: "would-resolve", reason, side, price: price.price, priceSource: price.source });
          continue;
        }
        // 3. Resolve on-chain (authority = keeper keypair = market creator).
        // client.ts resolveMarket confirms over HTTP polling, never the
        // SDK's websocket sendAndConfirm (broken from this runtime).
        const signature = await resolveMarket(signingClient!, pda, side);
        results.push({ ...base, action: "resolved", reason, side, price: price.price, priceSource: price.source, signature });
      } catch (e) {
        results.push({
          ...base,
          action: "error",
          reason: e instanceof Error ? e.message : String(e),
        });
      }
    }
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  return finish({ started, dryRun, results, error });
}

function finish(args: {
  started: number;
  dryRun: boolean;
  results: KeeperMarketResult[];
  error?: string;
}): KeeperRun {
  const run: KeeperRun = {
    at: new Date().toISOString(),
    durationMs: Date.now() - args.started,
    dryRun: args.dryRun,
    markets: args.results,
    error: args.error,
  };
  setLastRun(run);
  return run;
}

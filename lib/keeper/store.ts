/**
 * Keeper run log.
 *
 * In-memory is the source of truth on serverless (memory is ephemeral, so a
 * cold start loses it); `data/keeper-log.json` is a best-effort durable copy
 * — the write is wrapped in try/catch because Vercel's filesystem is
 * read-only at runtime. The status route reports both.
 */
import { promises as fs } from "fs";
import path from "path";

export interface KeeperMarketResult {
  /** Decimal string: market ids are u64 and can exceed 2^53-1. */
  marketId: string;
  pda: string;
  name: string;
  action: "resolved" | "would-resolve" | "skipped" | "error";
  reason: string;
  side?: "yes" | "no";
  price?: number;
  priceSource?: string;
  signature?: string;
}

export interface KeeperRun {
  at: string;
  durationMs: number;
  dryRun: boolean;
  markets: KeeperMarketResult[];
  error?: string;
}

let lastRun: KeeperRun | null = null;

export function getLastRun(): KeeperRun | null {
  return lastRun;
}

export function setLastRun(run: KeeperRun): void {
  lastRun = run;
  // Best-effort durable log; never fail the keeper run over it.
  void (async () => {
    try {
      const file = path.join(process.cwd(), "data", "keeper-log.json");
      await fs.mkdir(path.dirname(file), { recursive: true });
      let history: KeeperRun[] = [];
      try {
        history = JSON.parse(await fs.readFile(file, "utf8")) as KeeperRun[];
        if (!Array.isArray(history)) history = [];
      } catch {
        history = [];
      }
      history.push(run);
      await fs.writeFile(file, JSON.stringify(history.slice(-50), null, 2));
    } catch {
      // Serverless fs is read-only; in-memory log is the fallback.
    }
  })();
}

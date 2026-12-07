/**
 * GET /api/keeper/status — last keeper run (in-memory; best-effort JSON log
 * at data/keeper-log.json as backup). If the keeper has never run in this
 * instance, `lastRun` is null.
 */
import { NextResponse } from "next/server";
import { getLastRun } from "@/lib/keeper/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const lastRun = getLastRun();
  return NextResponse.json({
    ok: true,
    lastRun,
    keeperConfigured: Boolean(process.env.PULSE_KEEPER_KEYPAIR),
    note: lastRun
      ? "in-memory last run (serverless memory is ephemeral; data/keeper-log.json is the best-effort durable copy)"
      : "keeper has not run yet in this instance — POST /api/keeper to run it",
  });
}

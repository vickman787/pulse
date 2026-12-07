/**
 * POST /api/keeper — run the Pyth resolution keeper.
 *
 * Vercel Cron compatible (vercel.json runs it every minute) and manually
 * triggerable. Optional shared-secret guard: if KEEPER_SECRET is set, the
 * caller must send it as `Authorization: Bearer <secret>` or `?secret=`.
 * Without the env var the endpoint is open (devnet play money only).
 */
import { NextResponse } from "next/server";
import { runKeeper } from "@/lib/keeper/run";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const secret = process.env.KEEPER_SECRET;
  if (secret) {
    const url = new URL(req.url);
    const provided =
      req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ??
      url.searchParams.get("secret");
    if (provided !== secret) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    }
  }
  try {
    const run = await runKeeper();
    return NextResponse.json({ ok: true, run });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}

// GET is a read-only alias so the cron / a browser hit can trigger it too.
export async function GET(req: Request) {
  return POST(req);
}

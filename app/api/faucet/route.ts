/**
 * Pulse mini faucet: POST /api/faucet claims the daily drip, GET reads the
 * reserve and a wallet's claim status.
 *
 * POST { address, message, signature }: the claimant signs the exact claim
 * message (lib/faucet/message.ts) with the wallet that receives the drip,
 * so the server knows exactly who claimed. The daily limit is enforced
 * onchain: the claimant's history is scanned for a drip from the builder
 * within the last 24 hours before anything is sent. No in-memory state, no
 * database, nothing to go stale on serverless.
 *
 * Honest states: already-claimed-today returns when the next claim opens,
 * an empty reserve says so plainly, and a drip that was sent but is not
 * confirmed within 60s still returns success with its signature.
 */
import { NextResponse, type NextRequest } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { BUILDER_PUBKEY } from "@/lib/pm-amm/constants";
import {
  acceptedClaimDays,
  faucetClaimMessage,
  FAUCET_DRIP_MUSDC,
  FAUCET_DRIP_SOL,
} from "@/lib/faucet/message";
import { verifyClaimSignature } from "@/lib/faucet/verify";
import {
  CLAIM_WINDOW_MS,
  dripTo,
  findRecentDrip,
  getFaucetConnection,
  getReserve,
} from "@/lib/faucet/drip";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DRIP = { sol: FAUCET_DRIP_SOL, musdc: FAUCET_DRIP_MUSDC };

function json(body: Record<string, unknown>, status = 200): NextResponse {
  return NextResponse.json(body, { status });
}

export async function GET(req: NextRequest) {
  const connection = getFaucetConnection();
  try {
    const reserve = await getReserve(connection);
    const walletParam = req.nextUrl.searchParams.get("wallet");
    if (!walletParam) {
      return json({
        ok: true,
        builder: BUILDER_PUBKEY,
        reserve,
        drip: DRIP,
        rule: "One claim per wallet per day, checked onchain.",
      });
    }
    let claimant: PublicKey;
    try {
      claimant = new PublicKey(walletParam);
    } catch {
      return json({ ok: false, error: "That wallet address is not valid." }, 400);
    }
    const recent = await findRecentDrip(connection, claimant);
    if (recent) {
      return json({
        ok: true,
        builder: BUILDER_PUBKEY,
        reserve,
        drip: DRIP,
        claimedToday: true,
        lastClaimSignature: recent.signature,
        nextClaimAt: new Date((recent.blockTime + CLAIM_WINDOW_MS / 1000) * 1000).toISOString(),
      });
    }
    return json({
      ok: true,
      builder: BUILDER_PUBKEY,
      reserve,
      drip: DRIP,
      claimedToday: false,
      nextClaimAt: null,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return json(
      { ok: false, error: `Could not read the faucet state from devnet: ${msg}` },
      502,
    );
  }
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "Send a JSON body with address, message, and signature." }, 400);
  }
  const { address, message, signature } = (body ?? {}) as Record<string, unknown>;
  if (typeof address !== "string" || typeof message !== "string" || typeof signature !== "string") {
    return json(
      { ok: false, error: "Send address, message, and signature. Sign the claim message with the wallet that receives the drip." },
      400,
    );
  }
  let claimant: PublicKey;
  try {
    claimant = new PublicKey(address);
  } catch {
    return json({ ok: false, error: "That wallet address is not valid." }, 400);
  }

  // The message must be exactly the claim message for this wallet and a
  // day the server accepts, and the signature must verify for it.
  const expected = acceptedClaimDays().map((day) => faucetClaimMessage(address, day));
  if (!expected.includes(message)) {
    return json(
      { ok: false, error: "That message is not the current faucet claim message. Refresh the page and sign the claim again." },
      400,
    );
  }
  if (!verifyClaimSignature(address, message, signature)) {
    return json({ ok: false, error: "That signature does not match the claiming wallet. Sign with the wallet that receives the drip." }, 401);
  }

  const connection = getFaucetConnection();
  try {
    const recent = await findRecentDrip(connection, claimant);
    if (recent) {
      const nextClaimAt = new Date((recent.blockTime + CLAIM_WINDOW_MS / 1000) * 1000).toISOString();
      return json(
        {
          ok: false,
          code: "already-claimed",
          error: `This wallet already claimed today. Next claim opens ${new Date(nextClaimAt).toLocaleString()}.`,
          nextClaimAt,
          lastClaimSignature: recent.signature,
        },
        409,
      );
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return json(
      { ok: false, error: `Could not check this wallet's claim history on devnet, so no drip was sent: ${msg}` },
      502,
    );
  }

  try {
    const { signature: dripSignature, confirmed } = await dripTo(connection, claimant);
    return json({
      ok: true,
      signature: dripSignature,
      confirmed,
      sol: FAUCET_DRIP_SOL,
      musdc: FAUCET_DRIP_MUSDC,
      explorer: `https://explorer.solana.com/tx/${dripSignature}?cluster=devnet`,
      ...(confirmed
        ? {}
        : {
            note: "The drip was sent but is not confirmed yet. It may still land, check the signature on the explorer before claiming again.",
          }),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const status = msg.includes("reserve is out of") ? 503 : 502;
    return json({ ok: false, error: msg }, status);
  }
}

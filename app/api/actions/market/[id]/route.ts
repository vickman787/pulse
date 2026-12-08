/**
 * GET/POST /api/actions/market/[id] — Pulse market as a Solana Action (Blink).
 *
 * Spec: https://actions.solana.com (Solana Actions v1). GET returns the
 * ActionGetResponse metadata, POST returns an unsigned VersionedTransaction
 * for the requesting wallet to sign. No signing happens server-side, no
 * secrets, devnet play money (mUSDC) only.
 *
 * [id] is a market PDA (primary) or a numeric market id (fallback), the same
 * resolution as the market detail page.
 */
import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import type { MarketAccount } from "@pm-amm/sdk";
import {
  fetchMarketById,
  fetchMarketByPda,
  type MarketView,
} from "@/lib/pm-amm/client";
import { buildSwapTransaction } from "@/lib/actions/swap-tx";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Solana devnet chain id (CAIP-2). */
const BLOCKCHAIN_ID = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";

const ACTION_HEADERS: Record<string, string> = {
  "x-action-version": "1",
  "x-blockchain-ids": BLOCKCHAIN_ID,
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Requested-With",
};

function actionJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: ACTION_HEADERS });
}

function actionError(message: string, status = 400): NextResponse {
  return actionJson({ message }, status);
}

type ResolvedMarket = { view: MarketView; account: MarketAccount; pda: PublicKey };

async function resolveMarket(id: string): Promise<ResolvedMarket | null> {
  const isNumeric = /^\d+$/.test(id);
  try {
    if (isNumeric) {
      const row = await fetchMarketById(BigInt(id));
      if (!row) return null;
      return { ...row, pda: new PublicKey(row.view.pda) };
    }
    const pda = new PublicKey(id);
    const row = await fetchMarketByPda(pda);
    if (!row) return null;
    return { ...row, pda };
  } catch {
    return null;
  }
}

export async function OPTIONS(): Promise<NextResponse> {
  return new NextResponse(null, { status: 200, headers: ACTION_HEADERS });
}

export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await ctx.params;
  const origin = new URL(req.url).origin;
  const market = await resolveMarket(id);
  if (!market) {
    return actionError("Market not found on Solana devnet.", 404);
  }
  const { view } = market;
  const icon = `${origin}/icon.svg`;
  const base = {
    type: "action",
    icon,
    title: view.name,
    description: `Buy YES or NO on ${view.name}. Solana devnet only, play money (mUSDC), auto-resolved by a Pyth keeper.`,
    label: "Trade on Pulse",
  };
  if (view.resolved) {
    return actionJson({
      ...base,
      disabled: true,
      error: {
        message: `This market is resolved, ${view.winner ? view.winner.toUpperCase() : "no winner"} won, trading is closed.`,
      },
    });
  }
  if (view.expired) {
    return actionJson({
      ...base,
      disabled: true,
      error: {
        message: "This market has ended and is awaiting the keeper, trading is closed.",
      },
    });
  }
  return actionJson({
    ...base,
    links: {
      actions: [
        {
          label: "Buy YES",
          href: `${origin}/api/actions/market/${view.pda}?side=yes&amount=5`,
          parameters: [
            { name: "amount", label: "Amount (mUSDC)", required: false },
          ],
        },
        {
          label: "Buy NO",
          href: `${origin}/api/actions/market/${view.pda}?side=no&amount=5`,
          parameters: [
            { name: "amount", label: "Amount (mUSDC)", required: false },
          ],
        },
      ],
    },
  });
}

export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await ctx.params;
  const url = new URL(req.url);

  let body: { account?: unknown; data?: { amount?: unknown }; amount?: unknown } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return actionError("Request body must be JSON with an account field.", 400);
  }

  // account must be a valid base58 pubkey.
  let payer: PublicKey;
  try {
    if (typeof body.account !== "string" || body.account.length === 0) {
      throw new Error("missing account");
    }
    payer = new PublicKey(body.account);
  } catch {
    return actionError("account must be a valid Solana wallet address.", 400);
  }

  // side and amount come from the URL query (dial.to appends parameters as
  // query params), with body.data as fallback. Amount defaults to 5 mUSDC.
  const sideRaw = url.searchParams.get("side") ?? "";
  if (sideRaw !== "yes" && sideRaw !== "no") {
    return actionError("side must be yes or no.", 400);
  }
  const side = sideRaw as "yes" | "no";
  const amountRaw =
    url.searchParams.get("amount") ??
    (typeof body.data?.amount !== "undefined" ? String(body.data.amount) : undefined) ??
    (typeof body.amount !== "undefined" ? String(body.amount) : undefined);
  const amount = amountRaw === undefined ? 5 : Number(amountRaw);
  if (!Number.isFinite(amount) || amount < 1 || amount > 100) {
    return actionError("amount must be a number from 1 to 100 mUSDC.", 400);
  }

  const market = await resolveMarket(id);
  if (!market) {
    return actionError("Market not found on Solana devnet.", 404);
  }
  if (market.view.resolved) {
    return actionError("This market is resolved, trading is closed.", 400);
  }
  if (market.view.expired) {
    return actionError("This market has ended and is awaiting the keeper, trading is closed.", 400);
  }

  try {
    const { transaction, quotedOut } = await buildSwapTransaction({
      marketPda: market.pda,
      account: market.account,
      payer,
      side,
      amountUsdc: amount,
    });
    return actionJson({
      transaction,
      message: `Buy ${side.toUpperCase()} on ${market.view.name} with ${amount} mUSDC, about ${quotedOut.toFixed(4)} ${side.toUpperCase()} tokens quoted, Solana devnet only, play money.`,
    });
  } catch (e) {
    return actionError(
      `Could not build the swap transaction: ${e instanceof Error ? e.message : String(e)}`,
      500,
    );
  }
}

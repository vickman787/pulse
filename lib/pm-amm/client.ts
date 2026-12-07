/**
 * Pulse data layer — read-only reads + trading calls against pm-AMM (devnet).
 *
 * Units (per @pm-amm/sdk): `send.*` takes HUMAN mUSDC, EXCEPT `send.swap` and
 * `send.redeemPair`, which take RAW 6-dp micro-units. `ix.*` always takes raw.
 * Quotes are NEVER hand-rolled: `quoteSwap`/`minOutput` from the copied
 * helpers (lib/pm-amm/pm-amm-helpers.ts) rescale reserves to `now`, or the
 * swap fails with SlippageExceeded (6007).
 *
 * Live verifier status (2026-12-07): the parallel devnet trade verification
 * had not returned when this was written, so every trading function below is
 * wired exactly per llms.txt / hackathon.md and flagged TODO(verify-live)
 * where the verifier's confirmation is still pending. Nothing here is faked
 * with mock data: if the chain has no markets, the list is empty.
 */
import { Connection, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddress } from "@solana/spl-token";
import { PmAmmClient, type MarketAccount, type SwapDirection } from "@pm-amm/sdk";
import { i80f48ToNumber, poolValue } from "@pm-amm/sdk/math";
import { MUSDC_MINT, PROGRAM_ID, PUBLIC_RPC_URL, RPC_URL, toMicro } from "./constants";
import { marketState, minOutput, quoteSwap } from "./pm-amm-helpers";

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

let readOnlyClient: PmAmmClient | null = null;
let readOnlyConnection: Connection | null = null;

/** fetch() for the Solana Connection: public devnet RPC first, the configured
 * endpoint (Helius when NEXT_PUBLIC_SOLANA_RPC_URL is set) as fallback. The
 * public RPC is primary because it is what the app ran on when it was first
 * built and the markets loaded fine — Helius turned out slow/flaky from the
 * user's phone, and a rejected or hung Helius call used to blank the whole
 * market list. Each attempt is also time-boxed: a hung call (the ~8 MB
 * market list on a slow mobile connection) must fail fast and fail over
 * instead of spinning on skeletons forever. Only the transport changes; the
 * endpoint never leaves devnet. */
const RPC_TIMEOUT_MS = 15_000;

async function fetchWithTimeout(
  url: string | URL | Request,
  init: RequestInit | undefined,
  ms: number,
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function rpcFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  // `input` is the configured endpoint (Helius when set) — it is the
  // fallback now, not the primary. The public RPC goes first.
  const fallbackUrl = input.toString() !== PUBLIC_RPC_URL ? input.toString() : null;
  try {
    const res = await fetchWithTimeout(PUBLIC_RPC_URL, init, RPC_TIMEOUT_MS);
    if (res.ok) return res;
    // Public RPC answered with an error status — try the configured endpoint.
    if (fallbackUrl) return await fetchWithTimeout(fallbackUrl, init, RPC_TIMEOUT_MS);
    return res;
  } catch (e) {
    // Network/CORS failure or timeout on the public RPC — try the configured
    // endpoint; if that throws too, the failure surfaces exactly as before.
    if (fallbackUrl) return await fetchWithTimeout(fallbackUrl, init, RPC_TIMEOUT_MS);
    throw e;
  }
}

export function getConnection(): Connection {
  if (!readOnlyConnection)
    readOnlyConnection = new Connection(RPC_URL, { commitment: "confirmed", fetch: rpcFetch });
  return readOnlyConnection;
}

/** Read-only client: no keypair, no signing. Safe to use anywhere. */
export function getReadOnlyClient(): PmAmmClient {
  if (!readOnlyClient) {
    readOnlyClient = PmAmmClient.readOnly(getConnection(), PROGRAM_ID, MUSDC_MINT);
  }
  return readOnlyClient;
}

// ---------------------------------------------------------------------------
// Market views (plain, serialisable — safe to pass from server to client)
// ---------------------------------------------------------------------------

export interface MarketView {
  /** Market id as a decimal string. marketId is a u64 on-chain: 1,181 of the
   * 12,099 devnet markets (Dec 7) have ids > 2^53-1 (max seen
   * 18388394758509701894), so BN.toNumber() throws "Number can only safely
   * store up to 53 bits" and used to kill the whole homepage list. A string
   * id is exact for every market; routing uses the PDA, not the id. */
  id: string;
  pda: string;
  name: string;
  authority: string;
  /** Current YES price in [0, 1] (1 / 0 once resolved). */
  yesPrice: number;
  endTs: number;
  secondsLeft: number;
  expired: boolean;
  resolved: boolean;
  winner: "yes" | "no" | null;
  /** Pool value in mUSDC (liquidity). There is no on-chain "volume" field. */
  liquidityUsdc: number;
  initialPriceBps: number;
}

/** BN / bigint / number -> exact decimal string. Never throws. */
function bnToString(v: unknown): string {
  if (typeof v === "number") return String(v);
  if (typeof v === "bigint") return v.toString();
  return (v as { toString: () => string }).toString();
}

/** BN / bigint / number -> JS number, but only when it fits in 2^53-1.
 * Throws a descriptive error (instead of BN's bare 53-bit message) when the
 * value is too large — callers decide whether to skip or surface it. */
function bnToSafeNumber(field: string, v: unknown): number {
  if (typeof v === "number") return v;
  const big = typeof v === "bigint" ? v : BigInt(bnToString(v));
  if (big > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error(`${field} ${big.toString()} exceeds 2^53-1`);
  }
  return Number(big);
}

export function toMarketView(pda: PublicKey, m: MarketAccount): MarketView {
  const s = marketState(m);
  // marketId is a u64 BN at runtime. The previous fix used toNumber() on the
  // assumption ids are random u48 — wrong: ~10% of devnet markets have ids
  // above 2^53-1, and one such market threw inside fetchAllMarkets and
  // aborted the entire homepage list. The id is now a string (exact).
  // endTs is a timestamp (~1.7e9), far below 2^53 — verified 0 overflowing
  // across all 12,099 devnet markets on Dec 7 — but still goes through the
  // guarded conversion so a bad market fails loudly, per-market, not silently.
  return {
    id: bnToString(m.marketId),
    pda: pda.toBase58(),
    name: Buffer.from(m.name).toString("utf8").replace(/\0/g, "").trim(),
    authority: m.authority.toBase58(),
    yesPrice: s.price,
    endTs: bnToSafeNumber("endTs", m.endTs),
    secondsLeft: s.secondsLeft,
    expired: s.expired,
    resolved: m.resolved,
    winner: s.winner,
    liquidityUsdc: poolValue(s.price, s.lEff) / 1_000_000,
    initialPriceBps: m.initialPriceBps,
  };
}

/** All markets on devnet (443 = current Market account size; skips old layouts).
 * One bad market must never kill the list again: each conversion is wrapped,
 * the bad market is skipped (and logged with its PDA), and the rest are
 * returned. Previously a single marketId > 2^53-1 threw inside .map() and
 * the homepage showed only the red "Number can only safely store up to
 * 53 bits" banner. */
export async function fetchAllMarkets(): Promise<MarketView[]> {
  const client = getReadOnlyClient();
  const rows = await client.fetchAllMarkets(443);
  const views: MarketView[] = [];
  let skipped = 0;
  for (const { publicKey, account } of rows) {
    try {
      views.push(toMarketView(publicKey, account));
    } catch (e) {
      skipped += 1;
      console.warn(
        `[pulse] skipping unparseable market ${publicKey.toBase58()}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }
  if (skipped > 0) console.warn(`[pulse] fetchAllMarkets skipped ${skipped}/${rows.length} markets`);
  views.sort((a, b) => {
    // Live markets first, soonest-ending first; resolved/expired last.
    const aLive = !a.resolved && !a.expired ? 0 : 1;
    const bLive = !b.resolved && !b.expired ? 0 : 1;
    return aLive - bLive || a.endTs - b.endTs;
  });
  return views;
}

/** One market by its id (the id returned by createMarket, not the PDA).
 * Accepts bigint/string so ids above 2^53-1 survive the round trip exactly;
 * the PDA derivation (u64 seed) takes number | bigint. */
export async function fetchMarketById(
  id: number | bigint | string,
): Promise<{ view: MarketView; account: MarketAccount } | null> {
  const client = getReadOnlyClient();
  const pda = client.marketPda(typeof id === "string" ? BigInt(id) : id);
  const account = await client.fetchMarket(pda);
  if (!account) return null;
  return { view: toMarketView(pda, account), account };
}

export async function fetchMarketByPda(
  pda: PublicKey,
): Promise<{ view: MarketView; account: MarketAccount } | null> {
  const client = getReadOnlyClient();
  const account = await client.fetchMarket(pda);
  if (!account) return null;
  return { view: toMarketView(pda, account), account };
}

// ---------------------------------------------------------------------------
// Positions (YES / NO token balances for one wallet on one market)
// ---------------------------------------------------------------------------

export interface Position {
  yes: number;
  no: number;
  /** What the position is worth if claimed now (mUSDC, only after resolution). */
  claimableUsdc: number;
}

export async function fetchPosition(
  marketPda: PublicKey,
  owner: PublicKey,
): Promise<Position> {
  const client = getReadOnlyClient();
  const connection = getConnection();
  const yesMint = client.yesMint(marketPda);
  const noMint = client.noMint(marketPda);
  const [yesAta, noAta] = await Promise.all([
    getAssociatedTokenAddress(yesMint, owner),
    getAssociatedTokenAddress(noMint, owner),
  ]);
  // One batched RPC call (public devnet RPC rate-limits).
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
  const account = await client.fetchMarket(marketPda);
  let claimableUsdc = 0;
  if (account?.resolved) {
    // 1 mUSDC per winning token.
    claimableUsdc = account.winningSide === 1 ? yes : account.winningSide === 2 ? no : 0;
  }
  return { yes, no, claimableUsdc };
}

// ---------------------------------------------------------------------------
// Trading — every function takes a SIGNING client (e.g. the burner client
// from useBurnerWallet). TODO(verify-live): confirm end-to-end against the
// parallel devnet verifier's result once it lands.
// ---------------------------------------------------------------------------

export interface TradeResult {
  signature: string;
  /** Tokens / mUSDC the user received (raw quote, before chain confirmation). */
  quotedOut: number;
}

/**
 * Buy YES or NO with `amountUsdc` mUSDC. Quotes via the copied helper
 * (fee-aware, accrual-corrected), 1% slippage.
 */
export async function buyOutcome(
  signingClient: PmAmmClient,
  market: MarketAccount,
  marketPda: PublicKey,
  side: "yes" | "no",
  amountUsdc: number,
): Promise<TradeResult> {
  const direction: SwapDirection = side === "yes" ? "usdcToYes" : "usdcToNo";
  const amountInMicro = toMicro(amountUsdc);
  const quote = quoteSwap(market, direction, amountInMicro);
  const signature = await signingClient.send.swap(
    marketPda,
    direction,
    amountInMicro,
    minOutput(quote),
  );
  return { signature, quotedOut: quote.out / 1_000_000 };
}

/**
 * Sell YES or NO tokens back for mUSDC. `amountTokens` is in whole tokens.
 * TODO(verify-live): sell path (yesToUsdc / noToUsdc) not yet exercised on
 * devnet by the verifier; quote + send follow the same documented pattern
 * as the buy path.
 */
export async function sellOutcome(
  signingClient: PmAmmClient,
  market: MarketAccount,
  marketPda: PublicKey,
  side: "yes" | "no",
  amountTokens: number,
): Promise<TradeResult> {
  const direction: SwapDirection = side === "yes" ? "yesToUsdc" : "noToUsdc";
  const amountInMicro = toMicro(amountTokens);
  const quote = quoteSwap(market, direction, amountInMicro);
  const signature = await signingClient.send.swap(
    marketPda,
    direction,
    amountInMicro,
    minOutput(quote),
  );
  return { signature, quotedOut: quote.out / 1_000_000 };
}

/** Claim winnings on a resolved market (1 mUSDC per winning token). */
export async function claimWinnings(
  signingClient: PmAmmClient,
  marketPda: PublicKey,
): Promise<string> {
  return signingClient.send.claimWinnings(marketPda);
}

/** Resolve a market. Only the market authority (creator) can call this. */
export async function resolveMarket(
  signingClient: PmAmmClient,
  marketPda: PublicKey,
  side: "yes" | "no",
): Promise<string> {
  return signingClient.send.resolveMarket(marketPda, side);
}

export interface CreateMarketInput {
  name: string;
  durationSecs: number;
  initialPriceBps?: number;
  depositUsdc?: number;
}

/** Create a market (builder wallet, ~0.04 SOL; not from a player burner). */
export async function createMarket(
  signingClient: PmAmmClient,
  input: CreateMarketInput,
): Promise<{ marketId: number; marketPda: string; signature: string }> {
  return signingClient.send.createMarket({
    name: input.name,
    durationSecs: input.durationSecs,
    initialPriceBps: input.initialPriceBps ?? 5000,
    depositUsdc: input.depositUsdc ?? 50,
  });
}

/** Solscan link for a devnet signature. */
export const solscanTx = (sig: string): string =>
  `https://solscan.io/tx/${sig}?cluster=devnet`;

export { i80f48ToNumber };

/**
 * Pulse data layer — read-only reads + trading calls against pm-AMM (devnet).
 *
 * Units (per @pm-amm/sdk): `send.*` takes HUMAN mUSDC, EXCEPT `send.swap` and
 * `send.redeemPair`, which take RAW 6-dp micro-units. `ix.*` always takes raw.
 * Quotes are NEVER hand-rolled: `quoteSwap`/`minOutput` from the copied
 * helpers (lib/pm-amm/pm-amm-helpers.ts) rescale reserves to `now`, or the
 * swap fails with SlippageExceeded (6007).
 *
 * Sending is HTTP-only (sendIxsHttp below), never the SDK's `send.*`
 * wrappers: those call Anchor's sendAndConfirm, which confirms over a
 * websocket subscription, and the websocket to the devnet RPC is broken
 * from the browsers and VMs this app runs in — the transaction lands and
 * finalizes, but the caller gets "Transaction was not confirmed in 30
 * seconds" and the UI reports a failure that never happened (seen live
 * 2026-12-08 on /create). The instruction layout is copied exactly from
 * the SDK's send.* (same compute budget, same ATA pre-instructions, same
 * ix.* builders); only the send + confirm step differs: the wallet signs,
 * sendRawTransaction sends over HTTP, and getTransaction polling confirms
 * finalization. Nothing here is faked with mock data: if the chain has no
 * markets, the list is empty.
 *
 * Live status: the full cycle (faucet → create → buy → sell → resolve →
 * claim) is proven on devnet, Dec 7–8, see verify/PROOF.md.
 */
import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  Transaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  getAssociatedTokenAddress,
  getAssociatedTokenAddressSync,
  getMint,
} from "@solana/spl-token";
import {
  CU,
  PmAmmClient,
  PROTOCOL_DAO,
  randomU48,
  type MarketAccount,
  type SwapDirection,
} from "@pm-amm/sdk";
import { i80f48ToNumber, poolValue, toRaw } from "@pm-amm/sdk/math";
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
// HTTP-only sending — the replacement for the SDK's `send.*` wrappers.
// ---------------------------------------------------------------------------

/** Thrown when a sent transaction's onchain outcome could not be confirmed
 * within the poll budget. The transaction may still have landed, so the
 * signature travels with the error and the UI links it instead of claiming
 * the transaction failed. */
export class UnconfirmedTransactionError extends Error {
  readonly signature: string;
  constructor(signature: string) {
    super(
      "Transaction was sent but could not be confirmed after 60 seconds. It may still have landed, check it on Solscan before retrying.",
    );
    this.name = "UnconfirmedTransactionError";
    this.signature = signature;
  }
}

/** Pull a signature out of an error for the UI's Solscan link: web3.js
 * timeout errors carry it as `.signature`, and the message usually contains
 * it ("Check signature <sig> using the Solana Explorer"). Returns null when
 * the error has no signature (e.g. the transaction was never sent). */
export function signatureFromError(e: unknown): string | null {
  if (typeof e !== "object" || e === null) return null;
  const sig = (e as { signature?: unknown }).signature;
  if (typeof sig === "string" && sig.length >= 80) return sig;
  const msg = (e as { message?: unknown }).message;
  if (typeof msg === "string") {
    const m = msg.match(/[1-9A-HJ-NP-Za-km-z]{87,88}/);
    if (m) return m[0];
  }
  return null;
}

const CONFIRM_POLL_MS = 2_000;
const CONFIRM_TIMEOUT_MS = 60_000;

/**
 * Confirm a sent signature by polling getTransaction over HTTP until the
 * transaction is finalized. A transaction found with meta.err throws a real
 * failure; one never found in 60s throws UnconfirmedTransactionError (with
 * the signature), never a bare "not confirmed" that reads as a failure.
 * Transient RPC failures (429, timeout) are retried inside the budget.
 */
async function confirmSignatureHttp(connection: Connection, signature: string): Promise<void> {
  const deadline = Date.now() + CONFIRM_TIMEOUT_MS;
  for (;;) {
    try {
      const tx = await connection.getTransaction(signature, {
        commitment: "finalized",
        maxSupportedTransactionVersion: 0,
      });
      if (tx) {
        if (tx.meta?.err) {
          throw new Error(`Transaction failed onchain: ${JSON.stringify(tx.meta.err)}`);
        }
        return;
      }
    } catch (e) {
      // A genuine onchain failure must surface, not be retried away.
      if (e instanceof Error && e.message.startsWith("Transaction failed onchain")) throw e;
      // Transient RPC failure: keep polling until the deadline.
    }
    if (Date.now() >= deadline) throw new UnconfirmedTransactionError(signature);
    await new Promise((r) => setTimeout(r, CONFIRM_POLL_MS));
  }
}

/**
 * Send instructions and confirm over HTTP only: the wallet signs, the
 * transaction goes out with sendRawTransaction, and confirmSignatureHttp
 * polls getTransaction until finalization. No websocket subscription is
 * opened anywhere, so the broken devnet websocket cannot turn a landed
 * transaction into a false failure. The signing client's connection is the
 * same rpcFetch transport (public RPC first, Helius fallback) the market
 * list uses.
 */
async function sendIxsHttp(
  signingClient: PmAmmClient,
  ixs: TransactionInstruction[],
): Promise<string> {
  const provider = signingClient.requireProvider();
  const connection = signingClient.connection;
  const tx = new Transaction().add(...ixs);
  tx.feePayer = signingClient.walletPubkey();
  tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
  const signed = await provider.wallet.signTransaction(tx);
  const signature = await connection.sendRawTransaction(signed.serialize());
  await confirmSignatureHttp(connection, signature);
  return signature;
}

/** Create-ATA instruction for an account that does not exist yet, else null.
 * Same shape as the SDK's internal ensureAtaIx. */
async function ensureAtaIx(
  connection: Connection,
  payer: PublicKey,
  owner: PublicKey,
  mint: PublicKey,
  allowOwnerOffCurve = false,
): Promise<TransactionInstruction | null> {
  const ata = getAssociatedTokenAddressSync(mint, owner, allowOwnerOffCurve);
  const info = await connection.getAccountInfo(ata);
  return info ? null : createAssociatedTokenAccountInstruction(payer, ata, owner, mint);
}

/** Missing-ATA creates for the signer's own accounts, in mint order. */
async function ataPreIxs(
  signingClient: PmAmmClient,
  mints: PublicKey[],
): Promise<TransactionInstruction[]> {
  const owner = signingClient.walletPubkey();
  const out: TransactionInstruction[] = [];
  for (const mint of mints) {
    const ix = await ensureAtaIx(signingClient.connection, owner, owner, mint);
    if (ix) out.push(ix);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Trading — every function takes a SIGNING client (e.g. the burner client
// from useBurnerWallet). All sends go through sendIxsHttp (HTTP-only
// confirmation); the instruction layout is copied exactly from the SDK's
// send.* so the onchain behaviour is identical.
// ---------------------------------------------------------------------------

export interface TradeResult {
  signature: string;
  /** Tokens / mUSDC the user received (raw quote, before chain confirmation). */
  quotedOut: number;
}

/**
 * Swap instruction assembly, copied exactly from the SDK's send.swap: the
 * signer's YES, NO and collateral ATAs first (created if missing), then the
 * protocol DAO's collateral ATA, then the market creator's collateral ATA
 * when the creator is not the signer, then the swap itself. Sent and
 * confirmed over HTTP only (sendIxsHttp).
 */
async function sendSwapHttp(
  signingClient: PmAmmClient,
  market: MarketAccount,
  marketPda: PublicKey,
  direction: SwapDirection,
  amountInMicro: number,
  minOutputMicro: number,
): Promise<string> {
  const signer = signingClient.walletPubkey();
  const authority = market.authority;
  const collateralMint = market.collateralMint;
  const pre = await ataPreIxs(signingClient, [
    signingClient.yesMint(marketPda),
    signingClient.noMint(marketPda),
    collateralMint,
  ]);
  const daoAta = await ensureAtaIx(signingClient.connection, signer, PROTOCOL_DAO, collateralMint, true);
  if (daoAta) pre.push(daoAta);
  if (!authority.equals(signer)) {
    const creatorAta = await ensureAtaIx(signingClient.connection, signer, authority, collateralMint, true);
    if (creatorAta) pre.push(creatorAta);
  }
  const ix = await signingClient.ix.swap({
    signer,
    market: marketPda,
    direction,
    amountIn: amountInMicro,
    minOutput: minOutputMicro,
    creatorAuthority: authority,
    collateralMint,
  });
  return sendIxsHttp(signingClient, [
    ComputeBudgetProgram.setComputeUnitLimit({ units: CU.HEAVY }),
    ...pre,
    ix,
  ]);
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
  const signature = await sendSwapHttp(
    signingClient,
    market,
    marketPda,
    direction,
    amountInMicro,
    minOutput(quote),
  );
  return { signature, quotedOut: quote.out / 1_000_000 };
}

/**
 * Sell YES or NO tokens back for mUSDC. `amountTokens` is in whole tokens.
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
  const signature = await sendSwapHttp(
    signingClient,
    market,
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
  const signer = signingClient.walletPubkey();
  const account = await signingClient.fetchMarket(marketPda);
  if (!account) throw new Error("claimWinnings: market not found");
  const collateralMint = account.collateralMint;
  const pre = await ataPreIxs(signingClient, [
    signingClient.yesMint(marketPda),
    signingClient.noMint(marketPda),
    collateralMint,
  ]);
  const ix = await signingClient.ix.claimWinnings({ signer, market: marketPda, collateralMint });
  return sendIxsHttp(signingClient, [
    ComputeBudgetProgram.setComputeUnitLimit({ units: CU.HEAVY }),
    ...pre,
    ix,
  ]);
}

/** Resolve a market. Only the market authority (creator) can call this. */
export async function resolveMarket(
  signingClient: PmAmmClient,
  marketPda: PublicKey,
  side: "yes" | "no",
): Promise<string> {
  const signer = signingClient.walletPubkey();
  const ix = await signingClient.ix.resolveMarket({ signer, market: marketPda, side });
  return sendIxsHttp(signingClient, [
    ComputeBudgetProgram.setComputeUnitLimit({ units: CU.DEFAULT }),
    ix,
  ]);
}

export interface CreateMarketInput {
  name: string;
  durationSecs: number;
  initialPriceBps?: number;
  depositUsdc?: number;
}

/**
 * Create a market (~0.03 SOL in fees plus the liquidity deposit).
 * Instruction layout copied exactly from the SDK's send.createMarket:
 * compute budget, initializeMarket, then the collateral ATA create (if
 * missing) and depositLiquidity. Sent and confirmed over HTTP only
 * (sendIxsHttp), so a landed creation is reported as a success.
 */
export async function createMarket(
  signingClient: PmAmmClient,
  input: CreateMarketInput,
): Promise<{ marketId: number; marketPda: string; signature: string }> {
  const authority = signingClient.walletPubkey();
  const marketId = randomU48();
  const market = signingClient.marketPda(marketId);
  const endTs = Math.floor(Date.now() / 1e3) + input.durationSecs;
  const collateralMint = signingClient.collateralMint;
  const depositUsdc = input.depositUsdc ?? 50;
  const ixs: TransactionInstruction[] = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: CU.HEAVY }),
  ];
  ixs.push(
    await signingClient.ix.initializeMarket({
      authority,
      marketId,
      endTs,
      name: input.name,
      initialPriceBps: input.initialPriceBps ?? 5000,
      collateralMint,
    }),
  );
  if (depositUsdc > 0) {
    const decimals = (await getMint(signingClient.connection, collateralMint)).decimals;
    ixs.push(...(await ataPreIxs(signingClient, [collateralMint])));
    ixs.push(
      await signingClient.ix.depositLiquidity({
        signer: authority,
        market,
        amount: toRaw(depositUsdc, decimals),
        collateralMint,
      }),
    );
  }
  const signature = await sendIxsHttp(signingClient, ixs);
  return { marketId, marketPda: market.toBase58(), signature };
}

/** Solscan link for a devnet signature. */
export const solscanTx = (sig: string): string =>
  `https://solscan.io/tx/${sig}?cluster=devnet`;

export { i80f48ToNumber };

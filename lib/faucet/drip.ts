/**
 * Pulse mini faucet: the server-side drip.
 *
 * The drip is one transaction signed by the builder wallet: 0.05 SOL plus
 * 12 mUSDC (6 decimals) to the claimant, creating the claimant's mUSDC
 * associated token account in the same transaction when it does not exist
 * yet. Sends go through sendRawTransaction + getTransaction HTTP polling
 * only, never websocket confirmation (broken from this runtime, see
 * lib/pm-amm/client.ts).
 *
 * The daily limit is durable because it lives onchain, not in memory
 * (serverless is stateless): before dripping, the claimant's recent history
 * is scanned for a drip from the builder within the last 24 hours, and a
 * second claim is refused. A drip transaction is a single transaction from
 * the builder containing a 0.05 SOL transfer and a 12 mUSDC SPL transfer to
 * the claimant.
 *
 * The per-IP cap is intentionally NOT enforced here: there is no durable
 * store for it, and phones on one mobile network share IPs, so an IP rule
 * would block legitimate users. The per-address onchain limit, the small
 * amounts, and the finite reserve are the controls.
 *
 * Server-only: uses the builder keypair from PULSE_KEEPER_KEYPAIR (base58,
 * already set in Vercel for production + preview, same key lib/keeper/run.ts
 * uses). Never log the key.
 */
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import bs58 from "bs58";
import { BUILDER_PUBKEY, MUSDC_MINT, RPC_URL } from "../pm-amm/constants";
import { rpcFetch } from "../pm-amm/client";
import { FAUCET_DRIP_MUSDC, FAUCET_DRIP_SOL } from "./message";

export const DRIP_MUSDC_RAW = FAUCET_DRIP_MUSDC * 1_000_000;
export const DRIP_SOL_LAMPORTS = Math.round(FAUCET_DRIP_SOL * LAMPORTS_PER_SOL);
export const CLAIM_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Rent for one associated token account, plus a fee buffer. */
const ATA_RENT_LAMPORTS = 2_039_280;
const FEE_BUFFER_LAMPORTS = 10_000;

const BUILDER = new PublicKey(BUILDER_PUBKEY);

export function getFaucetConnection(): Connection {
  return new Connection(RPC_URL, { commitment: "confirmed", fetch: rpcFetch });
}

function builderKeypair(): Keypair {
  const secret = process.env.PULSE_KEEPER_KEYPAIR;
  if (!secret) throw new Error("Faucet is not configured (PULSE_KEEPER_KEYPAIR is missing).");
  const kp = Keypair.fromSecretKey(bs58.decode(secret.trim()));
  if (!kp.publicKey.equals(BUILDER)) {
    throw new Error("Faucet is misconfigured (keeper key is not the builder wallet).");
  }
  return kp;
}

export interface Reserve {
  sol: number;
  musdc: number;
}

export async function getReserve(connection: Connection): Promise<Reserve> {
  const ata = getAssociatedTokenAddressSync(MUSDC_MINT, BUILDER);
  const [lamports, token] = await Promise.all([
    connection.getBalance(BUILDER),
    connection.getTokenAccountBalance(ata).catch(() => null),
  ]);
  return {
    sol: lamports / LAMPORTS_PER_SOL,
    musdc: token ? Number(token.value.uiAmount ?? 0) : 0,
  };
}

export interface RecentDrip {
  signature: string;
  /** Unix seconds the drip landed. */
  blockTime: number;
}

/**
 * Scan the claimant's history for a drip from the builder in the last 24h.
 * Signatures come back newest first, so the scan stops at the first one
 * older than the window. Throws when the history cannot be read: the faucet
 * must not drip blind when it cannot prove the wallet has not claimed.
 */
export async function findRecentDrip(
  connection: Connection,
  claimant: PublicKey,
): Promise<RecentDrip | null> {
  const cutoffSecs = Math.floor(Date.now() / 1000) - CLAIM_WINDOW_MS / 1000;
  const sigs = await connection.getSignaturesForAddress(claimant, { limit: 100 });
  let examined = 0;
  for (const entry of sigs) {
    if (entry.err) continue;
    if (!entry.blockTime || entry.blockTime < cutoffSecs) break;
    if (examined >= 60) break;
    examined += 1;
    const tx = await connection.getParsedTransaction(entry.signature, {
      commitment: "finalized",
      maxSupportedTransactionVersion: 0,
    });
    if (!tx || tx.meta?.err) continue;
    if (isDripTransaction(tx, claimant)) {
      return { signature: entry.signature, blockTime: entry.blockTime };
    }
  }
  return null;
}

/** A drip transaction: fee payer is the builder, and it carries both a
 * 0.05 SOL system transfer and a 12 mUSDC SPL transfer to the claimant. */
function isDripTransaction(
  tx: Awaited<ReturnType<Connection["getParsedTransaction"]>>,
  claimant: PublicKey,
): boolean {
  if (!tx) return false;
  const claimantStr = claimant.toBase58();
  const builderStr = BUILDER.toBase58();
  let solOk = false;
  let usdcOk = false;
  const instructions = tx.transaction.message.instructions;
  for (const ix of instructions) {
    if (typeof ix !== "object" || ix === null || !("parsed" in ix)) continue;
    const parsed = ix.parsed as { type?: string; info?: Record<string, unknown> };
    const info = parsed.info ?? {};
    if (ix.program === "system" && parsed.type === "transfer") {
      if (
        info.source === builderStr &&
        info.destination === claimantStr &&
        info.lamports === DRIP_SOL_LAMPORTS
      ) {
        solOk = true;
      }
    }
    if (ix.program === "spl-token" && (parsed.type === "transfer" || parsed.type === "transferChecked")) {
      const amount =
        parsed.type === "transfer"
          ? info.amount
          : (info.tokenAmount as { amount?: string } | undefined)?.amount;
      if (
        info.authority === builderStr &&
        info.destination === getAssociatedTokenAddressSync(MUSDC_MINT, claimant).toBase58() &&
        amount === String(DRIP_MUSDC_RAW)
      ) {
        usdcOk = true;
      }
    }
  }
  return solOk && usdcOk;
}

const CONFIRM_POLL_MS = 2_000;
const CONFIRM_TIMEOUT_MS = 60_000;

/** Poll getTransaction until finalized. Returns false (not a throw) when the
 * budget runs out: the transaction may still have landed, so the caller
 * reports success with the signature instead of a failure. */
async function confirmSignatureHttp(connection: Connection, signature: string): Promise<boolean> {
  const deadline = Date.now() + CONFIRM_TIMEOUT_MS;
  for (;;) {
    try {
      const tx = await connection.getTransaction(signature, {
        commitment: "finalized",
        maxSupportedTransactionVersion: 0,
      });
      if (tx) {
        if (tx.meta?.err) throw new Error(`Transaction failed onchain: ${JSON.stringify(tx.meta.err)}`);
        return true;
      }
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("Transaction failed onchain")) throw e;
    }
    if (Date.now() >= deadline) return false;
    await new Promise((r) => setTimeout(r, CONFIRM_POLL_MS));
  }
}

export interface DripResult {
  signature: string;
  confirmed: boolean;
}

/**
 * Drip 12 mUSDC + 0.05 SOL to the claimant. Refuses with an honest error
 * when the reserve cannot cover the drip (SOL must cover 0.05 SOL plus ATA
 * rent when the claimant has no mUSDC account yet, plus fees).
 */
export async function dripTo(connection: Connection, claimant: PublicKey): Promise<DripResult> {
  const builder = builderKeypair();
  const claimantAta = getAssociatedTokenAddressSync(MUSDC_MINT, claimant);
  const builderAta = getAssociatedTokenAddressSync(MUSDC_MINT, BUILDER);
  const [reserve, ataInfo] = await Promise.all([
    getReserve(connection),
    connection.getAccountInfo(claimantAta),
  ]);
  const needsAta = ataInfo === null;
  const solNeeded =
    DRIP_SOL_LAMPORTS + (needsAta ? ATA_RENT_LAMPORTS : 0) + FEE_BUFFER_LAMPORTS;
  if (reserve.musdc < FAUCET_DRIP_MUSDC) {
    throw new Error(
      `The faucet reserve is out of mUSDC (${reserve.musdc.toFixed(2)} mUSDC left, a drip needs ${FAUCET_DRIP_MUSDC}). Try again after the reserve is topped up.`,
    );
  }
  if (reserve.sol * LAMPORTS_PER_SOL < solNeeded) {
    throw new Error(
      `The faucet reserve is out of SOL (${reserve.sol.toFixed(3)} SOL left, a drip needs ${FAUCET_DRIP_SOL} SOL plus fees). Try again after the reserve is topped up.`,
    );
  }

  const ixs = [];
  if (needsAta) {
    ixs.push(
      createAssociatedTokenAccountInstruction(builder.publicKey, claimantAta, claimant, MUSDC_MINT),
    );
  }
  ixs.push(
    SystemProgram.transfer({
      fromPubkey: builder.publicKey,
      toPubkey: claimant,
      lamports: DRIP_SOL_LAMPORTS,
    }),
    createTransferInstruction(builderAta, claimantAta, builder.publicKey, DRIP_MUSDC_RAW),
  );
  const tx = new Transaction().add(...ixs);
  tx.feePayer = builder.publicKey;
  tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
  tx.sign(builder);
  const signature = await connection.sendRawTransaction(tx.serialize());
  const confirmed = await confirmSignatureHttp(connection, signature);
  return { signature, confirmed };
}

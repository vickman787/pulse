/**
 * lib/actions/swap-tx.ts — unsigned swap-transaction builder for Pulse Blinks.
 *
 * Replicates the SDK's `send.swap` instruction layout EXACTLY, minus the
 * signing/send step (a Blink returns an unsigned transaction for the user's
 * wallet to sign):
 *   1. ComputeBudget setComputeUnitLimit 1,400,000 (CU.HEAVY)
 *   2. createAssociatedTokenAccountInstruction for each missing account, in
 *      this order: the user's YES ATA, NO ATA, mUSDC ATA (payer = user),
 *      then the DAO mUSDC ATA (allowOwnerOffCurve), then the creator mUSDC
 *      ATA (allowOwnerOffCurve) when creator != signer
 *   3. client.ix.swap with raw 6-dp micro-units
 *
 * Quotes come ONLY from quoteSwap/minOutput in lib/pm-amm/pm-amm-helpers.ts
 * (same 1% slippage as TradePanel). No signing happens here, no secrets.
 *
 * Server-side RPC is the PUBLIC devnet RPC directly: the Helius key is
 * domain-locked and 403s server-side calls.
 */
import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  getAssociatedTokenAddress,
} from "@solana/spl-token";
import { CU, PROTOCOL_DAO, type MarketAccount, type SwapDirection } from "@pm-amm/sdk";
import { getReadOnlyClient } from "@/lib/pm-amm/client";
import { MUSDC_MINT, PUBLIC_RPC_URL, toMicro } from "@/lib/pm-amm/constants";
import { minOutput, quoteSwap } from "@/lib/pm-amm/pm-amm-helpers";

export interface BuildSwapTxInput {
  marketPda: PublicKey;
  account: MarketAccount;
  payer: PublicKey;
  side: "yes" | "no";
  /** Human mUSDC (1 to 100). */
  amountUsdc: number;
}

export interface BuildSwapTxResult {
  /** Base64-serialised unsigned VersionedTransaction. */
  transaction: string;
  /** Tokens the user is quoted to receive (whole tokens). */
  quotedOut: number;
  /** minOutput used, raw 6-dp micro-units. */
  minOutputMicro: number;
}

export async function buildSwapTransaction(
  input: BuildSwapTxInput,
): Promise<BuildSwapTxResult> {
  const { marketPda, account, payer, side, amountUsdc } = input;
  const direction: SwapDirection = side === "yes" ? "usdcToYes" : "usdcToNo";
  const amountInMicro = toMicro(amountUsdc);
  const quote = quoteSwap(account, direction, amountInMicro);
  const minOut = minOutput(quote);

  const client = getReadOnlyClient();
  const connection = new Connection(PUBLIC_RPC_URL, { commitment: "confirmed" });
  const collateralMint = account.collateralMint ?? MUSDC_MINT;
  const creator = account.authority;

  // Missing ATAs first, in the SDK's send.swap order: user YES, user NO,
  // user mUSDC, DAO mUSDC (allowOwnerOffCurve), creator mUSDC
  // (allowOwnerOffCurve) when creator != signer. Existence is checked with
  // getAccountInfo first, exactly like the SDK's ensureAtaIx.
  const ataIxs = [];
  const userMints: { mint: PublicKey; owner: PublicKey; allowOffCurve: boolean }[] = [
    { mint: client.yesMint(marketPda), owner: payer, allowOffCurve: false },
    { mint: client.noMint(marketPda), owner: payer, allowOffCurve: false },
    { mint: collateralMint, owner: payer, allowOffCurve: false },
    { mint: collateralMint, owner: PROTOCOL_DAO, allowOffCurve: true },
  ];
  if (!creator.equals(payer)) {
    userMints.push({ mint: collateralMint, owner: creator, allowOffCurve: true });
  }
  for (const { mint, owner, allowOffCurve } of userMints) {
    const ata = await getAssociatedTokenAddress(mint, owner, allowOffCurve);
    const info = await connection.getAccountInfo(ata);
    if (!info) {
      ataIxs.push(createAssociatedTokenAccountInstruction(payer, ata, owner, mint));
    }
  }

  const swapIx = await client.ix.swap({
    signer: payer,
    market: marketPda,
    direction,
    amountIn: amountInMicro,
    minOutput: minOut,
    creatorAuthority: creator,
    collateralMint,
  });

  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const message = new TransactionMessage({
    payerKey: payer,
    recentBlockhash: blockhash,
    instructions: [
      ComputeBudgetProgram.setComputeUnitLimit({ units: CU.HEAVY }),
      ...ataIxs,
      swapIx,
    ],
  }).compileToV0Message();
  const tx = new VersionedTransaction(message);
  // Unsigned: serialize() includes the (empty) signature slots as-is, no
  // verification is performed on serialize for versioned transactions.
  const serialized = tx.serialize();
  return {
    transaction: Buffer.from(serialized).toString("base64"),
    quotedOut: quote.out / 1_000_000,
    minOutputMicro: minOut,
  };
}

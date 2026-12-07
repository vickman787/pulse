/**
 * Seed Pulse markets on Solana DEVNET.
 *
 *   node scripts/seed-markets.cjs            # seed all 8 markets
 *   node scripts/seed-markets.cjs --force     # seed even if data/markets.json exists
 *
 * Live devnet trade was verified 2026-12-07 ~19:35 WAT (createMarket +
 * swap usdcToYes both finalized; see verify/PROOF.md), so seeding is GO.
 * It spends real devnet SOL + mUSDC from the builder keypair.
 *
 * NOTE: sends via sendRawTransaction + HTTP polling, NOT the SDK's send.*
 * wrappers — this VM's websocket to the public devnet RPC is broken
 * (TLS EPROTO), so websocket-based confirmation throws "not confirmed"
 * even when the tx lands finalized.
 *
 * Builder keypair: verify-seed/builder-keypair.json (generated on first run
 * if missing; DEVNET ONLY, gitignored — never commit it, never fund it with
 * real assets). Fund it first:
 *
 *   curl -X POST https://pm-amm-devnet.vercel.app/api/faucet \
 *     -H 'content-type: application/json' \
 *     -d '{"wallet":"<BUILDER_PUBKEY>"}'        # 1,000 mUSDC + SOL, 1/hour
 *   solana airdrop 1 <BUILDER_PUBKEY> --url devnet   # extra SOL if needed
 *
 * Needs ~0.25 SOL (8 markets x ~0.028, measured 2026-12-07) + 400 mUSDC (8 x 50 liquidity).
 *
 * Markets (targets set from live prices on 2026-12-07 ~07:15 WAT:
 * BTC $47,949 · SOL $61.55 · ETH $1,487.19 — CoinGecko):
 *   3x "above $X by Fri Dec 11" (BTC/SOL/ETH), 3x 24h, 2x 5–15 min demos.
 * Each: 50 mUSDC liquidity, initialPriceBps 5000 (50/50).
 *
 * Writes data/markets.json — the keeper's manifest (marketId, target, asset,
 * endTs). COMMIT that file: the deployed keeper reads it to know what to
 * resolve. The keypair file must NEVER be committed.
 *
 * Node CJS on purpose: @anchor-lang/core is CJS — do not convert to .mjs
 * (bare ESM import of it fails on the named BN import).
 */
const fs = require("fs");
const path = require("path");
const { Connection, Keypair, PublicKey, Transaction, ComputeBudgetProgram } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { PmAmmClient, randomU48, CU } = require("@pm-amm/sdk");

const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const MUSDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const RPC_URL =
  process.env.SOLANA_RPC_URL ||
  process.env.NEXT_PUBLIC_SOLANA_RPC_URL ||
  "https://api.devnet.solana.com";
const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";

const ROOT = path.join(__dirname, "..");
const KEYPAIR_FILE = path.join(ROOT, "verify-seed", "builder-keypair.json");
const MANIFEST_FILE = path.join(ROOT, "data", "markets.json");

// Fri Dec 11 2026, 23:59 WAT = 22:59 UTC.
const FRIDAY_END = Math.floor(Date.parse("2026-12-11T22:59:00Z") / 1000);

const MARKETS = [
  { name: "BTC above $50,000 by Fri Dec 11?", asset: "BTC", target: 50000, endTs: FRIDAY_END },
  { name: "SOL above $65 by Fri Dec 11?", asset: "SOL", target: 65, endTs: FRIDAY_END },
  { name: "ETH above $1,600 by Fri Dec 11?", asset: "ETH", target: 1600, endTs: FRIDAY_END },
  { name: "BTC above $49,000 in 24h?", asset: "BTC", target: 49000, durationSecs: 86400 },
  { name: "SOL above $64 in 24h?", asset: "SOL", target: 64, durationSecs: 86400 },
  { name: "ETH above $1,550 in 24h?", asset: "ETH", target: 1550, durationSecs: 86400 },
  { name: "DEMO: BTC above $48,000 in 10 min?", asset: "BTC", target: 48000, durationSecs: 600 },
  { name: "DEMO: SOL above $62 in 15 min?", asset: "SOL", target: 62, durationSecs: 900 },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// HTTP-poll confirmation: this VM's websocket to the public devnet RPC is
// broken (TLS EPROTO), so the SDK's send.* wrappers (websocket-based confirm)
// throw "not confirmed in 30s" even when the tx lands finalized. Send with
// sendRawTransaction (pure HTTP) and poll getTransaction instead.
async function confirmTx(conn, sig, label) {
  for (let i = 0; i < 10; i++) {
    try {
      const tx = await conn.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
      if (tx) {
        if (tx.meta && tx.meta.err) throw new Error(`${label} tx FAILED onchain: ${JSON.stringify(tx.meta.err)}`);
        console.log(`   verified ${label}: slot ${tx.slot}, err=null`);
        return tx;
      }
    } catch (e) {
      if (e.message.includes("FAILED onchain")) throw e;
      console.log(`   getTransaction ${label} attempt ${i + 1} failed (${e.message.split("\n")[0]}), retrying…`);
    }
    await sleep(4000);
  }
  throw new Error(`${label} tx ${sig} not found after retries`);
}

function loadOrCreateKeypair() {
  if (fs.existsSync(KEYPAIR_FILE)) {
    const secret = Uint8Array.from(JSON.parse(fs.readFileSync(KEYPAIR_FILE, "utf8")));
    return { kp: Keypair.fromSecretKey(secret), created: false };
  }
  const kp = Keypair.generate();
  fs.mkdirSync(path.dirname(KEYPAIR_FILE), { recursive: true });
  fs.writeFileSync(KEYPAIR_FILE, JSON.stringify(Array.from(kp.secretKey)));
  return { kp, created: true };
}

async function main() {
  const force = process.argv.includes("--force");
  if (fs.existsSync(MANIFEST_FILE) && !force) {
    console.log("data/markets.json already exists — markets were seeded already.");
    console.log("Re-run with --force to seed a second batch (new market ids).");
    process.exit(0);
  }

  const { kp, created } = loadOrCreateKeypair();
  console.log(`Builder wallet: ${kp.publicKey.toBase58()}${created ? " (NEW — just generated)" : ""}`);
  if (created) {
    console.log(`Keypair saved to verify-seed/builder-keypair.json (gitignored, devnet only).`);
    console.log(`Fund it, then re-run this script:`);
    console.log(`  curl -X POST ${FAUCET_URL} -H 'content-type: application/json' -d '{"wallet":"${kp.publicKey.toBase58()}"}'`);
    process.exit(0);
  }

  const connection = new Connection(RPC_URL, "confirmed");
  const provider = new AnchorProvider(connection, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, MUSDC_MINT);

  // Balance pre-flight: 8 markets need ~0.25 SOL (measured ~0.028/market) + 400 mUSDC.
  // NOTE: getAssociatedTokenAddress is ASYNC (returns a Promise) — use the
  // Sync variant, or the balance read silently resolves to 0 via the catch.
  const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
  const ata = getAssociatedTokenAddressSync(MUSDC_MINT, kp.publicKey);
  const [lamports, usdc] = await Promise.all([
    connection.getBalance(kp.publicKey),
    connection.getTokenAccountBalance(ata).then((b) => Number(b.value.uiAmount ?? 0)).catch(() => 0),
  ]);
  console.log(`Balances: ${(lamports / 1e9).toFixed(3)} SOL, ${usdc} mUSDC`);
  if (lamports / 1e9 < 0.25 || usdc < 400) {
    console.log("INSUFFICIENT FUNDS — need >= 0.25 SOL and >= 400 mUSDC.");
    console.log(`  curl -X POST ${FAUCET_URL} -H 'content-type: application/json' -d '{"wallet":"${kp.publicKey.toBase58()}"}'`);
    console.log(`  solana airdrop 1 ${kp.publicKey.toBase58()} --url devnet`);
    process.exit(1);
  }

  const nowSecs = Math.floor(Date.now() / 1000);
  const manifest = fs.existsSync(MANIFEST_FILE) && force
    ? JSON.parse(fs.readFileSync(MANIFEST_FILE, "utf8"))
    : [];

  for (const m of MARKETS) {
    const durationSecs = m.durationSecs ?? m.endTs - nowSecs;
    if (durationSecs < 300) {
      console.log(`SKIP (already past end): ${m.name}`);
      continue;
    }
    // Same steps as client.send.createMarket, but sent via sendRawTransaction
    // + HTTP polling (see confirmTx above) — the SDK's sendIxs confirms via
    // websocket, which is broken from this VM.
    const marketId = randomU48();
    const marketPda = client.marketPda(marketId);
    const endTs = nowSecs + durationSecs;
    // CU.HEAVY (1.4M) — the SDK's budget for the combined initialize +
    // deposit tx. 400k (CU.DEFAULT) is NOT enough: InitializeMarket alone
    // takes ~117k and DepositLiquidity needs ~283k more.
    const ixs = [ComputeBudgetProgram.setComputeUnitLimit({ units: CU.HEAVY })];
    ixs.push(
      await client.ix.initializeMarket({
        authority: kp.publicKey,
        marketId,
        endTs,
        name: m.name,
        initialPriceBps: 5000,
      }),
    );
    ixs.push(
      await client.ix.depositLiquidity({
        signer: kp.publicKey,
        market: marketPda,
        amount: 50_000_000, // 50 mUSDC, raw micro-units (6 decimals)
      }),
    );
    const tx = new Transaction().add(...ixs);
    tx.feePayer = kp.publicKey;
    tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
    tx.sign(kp);
    const signature = await connection.sendRawTransaction(tx.serialize());
    await confirmTx(connection, signature, m.name);
    manifest.push({
      marketId: String(marketId),
      pda: marketPda.toBase58(),
      name: m.name,
      asset: m.asset,
      target: m.target,
      endTs,
      createdAt: new Date().toISOString(),
      signature,
    });
    console.log(`OK #${marketId} ${m.name} -> ${marketPda.toBase58()} (${signature.slice(0, 12)}...)`);
    console.log(`   https://explorer.solana.com/tx/${signature}?cluster=devnet`);
    await new Promise((r) => setTimeout(r, 1500)); // don't hammer the public RPC
  }

  fs.mkdirSync(path.dirname(MANIFEST_FILE), { recursive: true });
  fs.writeFileSync(MANIFEST_FILE, JSON.stringify(manifest, null, 2));
  console.log(`\nWrote ${manifest.length} markets to data/markets.json — commit this file (keeper reads it).`);
  console.log("Then set PULSE_KEEPER_KEYPAIR (base58 builder secret) in the Vercel env so the keeper can resolve.");
}

main().catch((e) => {
  console.error("SEED FAILED:", e);
  process.exit(1);
});

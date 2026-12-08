/**
 * Seed the three 5-minute "Up or Down" markets (BTC, SOL, ETH) on Solana DEVNET.
 *
 *   node scripts/seed-5min.cjs
 *
 * Exactly three markets, one per asset. The strike is the live price at
 * creation (CoinGecko simple/price, same source the keeper falls back to),
 * so each market is an "ASSET above $STRIKE in 5 min?" market: YES wins iff
 * the price is above the strike when the clock hits zero — that IS "Up".
 * The strike is recorded in data/markets.json, which is also what the
 * keeper and the price-history route read first (manifest-first by PDA),
 * so the chart draws the target line from the manifest, not from parsing.
 *
 * Duration is 300s plus a 15s execution buffer (see EXECUTION_BUFFER_SECS
 * below): the program rejects an end_ts that is exactly 300s out at
 * execution time, so the buffer is what makes a 5-minute market creatable
 * at all. Each market: 50 mUSDC liquidity, initialPriceBps 5000 (50/50). Costs ~0.09 SOL + 150 mUSDC from the
 * builder keypair. Refuses to run while a live 5-minute batch already
 * exists, so a double-run cannot create a second batch by accident.
 *
 * Same send discipline as seed-markets.cjs: sendRawTransaction + HTTP
 * polling, NOT the SDK's send.* wrappers — this VM's websocket to the
 * public devnet RPC is broken (TLS EPROTO).
 *
 * Builder keypair: verify-seed/builder-keypair.json (DEVNET ONLY,
 * gitignored — never commit it). After seeding, the markets live for 5
 * minutes; resolve them with `node verify/resolve-demos.cjs` (it resolves
 * every due market in the manifest, then claims LP residuals + winnings).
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

const ROOT = path.join(__dirname, "..");
const KEYPAIR_FILE = path.join(ROOT, "verify-seed", "builder-keypair.json");
const MANIFEST_FILE = path.join(ROOT, "data", "markets.json");

const DURATION_SECS = 300; // pm-AMM minimum ("5 min ≤ d ≤ 30 days" per the IDL)
// The program enforces that floor against the ON-CHAIN clock at execution
// time (end_ts - now >= 300), so an end_ts computed as local-now + 300
// lands a few seconds short by the time the tx simulates (local/chain clock
// skew + send latency) and fails with InvalidDuration (seen live 2026-12-08:
// exactly 300 rejected). The 15s buffer covers that gap; the market still
// reads as a 5-minute market (countdown starts at ~05:15) and the manifest
// records the real end_ts.
const EXECUTION_BUFFER_SECS = 15;
const LIQUIDITY_USDC = 50;
const ASSETS = ["BTC", "SOL", "ETH"];
const COINGECKO_IDS = { BTC: "bitcoin", SOL: "solana", ETH: "ethereum" };
// Display precision for the strike in the market name: whole dollars for
// BTC, cents for SOL and ETH (a 5-minute SOL move is measured in cents).
const DECIMALS = { BTC: 0, SOL: 2, ETH: 2 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

function formatStrike(asset, price) {
  const dp = DECIMALS[asset];
  const rounded = Number(price.toFixed(dp));
  return {
    strike: rounded,
    text: rounded.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp }),
  };
}

async function main() {
  const manifest = fs.existsSync(MANIFEST_FILE) ? JSON.parse(fs.readFileSync(MANIFEST_FILE, "utf8")) : [];
  const nowSecs = Math.floor(Date.now() / 1000);
  const liveBatch = manifest.filter((m) => /in 5 min\?/i.test(m.name) && m.endTs > nowSecs);
  if (liveBatch.length > 0) {
    console.log(`A live 5-minute batch already exists (${liveBatch.length} market(s), ends ${new Date(liveBatch[0].endTs * 1000).toISOString()}).`);
    console.log("Wait for it to expire (or resolve it) before seeding another batch.");
    process.exit(0);
  }

  const secret = Uint8Array.from(JSON.parse(fs.readFileSync(KEYPAIR_FILE, "utf8")));
  const kp = Keypair.fromSecretKey(secret);
  console.log(`Builder wallet: ${kp.publicKey.toBase58()}`);

  const connection = new Connection(RPC_URL, "confirmed");
  const provider = new AnchorProvider(connection, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, MUSDC_MINT);

  const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
  const ata = getAssociatedTokenAddressSync(MUSDC_MINT, kp.publicKey);
  const [lamports, usdc] = await Promise.all([
    connection.getBalance(kp.publicKey),
    connection.getTokenAccountBalance(ata).then((b) => Number(b.value.uiAmount ?? 0)).catch(() => 0),
  ]);
  console.log(`Balances: ${(lamports / 1e9).toFixed(3)} SOL, ${usdc} mUSDC`);
  if (lamports / 1e9 < 0.12 || usdc < 150) {
    console.log("INSUFFICIENT FUNDS — need >= 0.12 SOL and >= 150 mUSDC for 3 markets.");
    process.exit(1);
  }

  // Live prices first: the strike is the price at creation, so fetch once,
  // then create all three markets back to back (strikes stay honest to
  // within a few seconds of each other).
  const res = await fetch(
    "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,solana,ethereum&vs_currencies=usd",
  );
  if (!res.ok) throw new Error(`CoinGecko simple/price ${res.status}`);
  const prices = await res.json();
  const priceOf = { BTC: prices.bitcoin.usd, SOL: prices.solana.usd, ETH: prices.ethereum.usd };
  console.log(`Live prices (CoinGecko): BTC $${priceOf.BTC}, SOL $${priceOf.SOL}, ETH $${priceOf.ETH}`);

  const createdAt = new Date().toISOString();
  for (const asset of ASSETS) {
    const { strike, text } = formatStrike(asset, priceOf[asset]);
    const name = `${asset} above $${text} in 5 min?`;
    if (Buffer.byteLength(name, "utf8") > 64) throw new Error(`name too long (${name.length} bytes): ${name}`);
    const marketId = randomU48();
    const marketPda = client.marketPda(marketId);
    const endTs = Math.floor(Date.now() / 1000) + DURATION_SECS + EXECUTION_BUFFER_SECS;
    const ixs = [ComputeBudgetProgram.setComputeUnitLimit({ units: CU.HEAVY })];
    ixs.push(
      await client.ix.initializeMarket({
        authority: kp.publicKey,
        marketId,
        endTs,
        name,
        initialPriceBps: 5000,
      }),
    );
    ixs.push(
      await client.ix.depositLiquidity({
        signer: kp.publicKey,
        market: marketPda,
        amount: LIQUIDITY_USDC * 1_000_000,
      }),
    );
    const tx = new Transaction().add(...ixs);
    tx.feePayer = kp.publicKey;
    tx.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
    tx.sign(kp);
    const signature = await connection.sendRawTransaction(tx.serialize());
    await confirmTx(connection, signature, name);
    manifest.push({
      marketId: String(marketId),
      pda: marketPda.toBase58(),
      name,
      asset,
      target: strike,
      endTs,
      createdAt,
      signature,
    });
    console.log(`OK #${marketId} ${name} -> ${marketPda.toBase58()} (${signature.slice(0, 12)}...)`);
    console.log(`   https://explorer.solana.com/tx/${signature}?cluster=devnet`);
    await sleep(1500);
  }

  fs.mkdirSync(path.dirname(MANIFEST_FILE), { recursive: true });
  fs.writeFileSync(MANIFEST_FILE, JSON.stringify(manifest, null, 2));
  console.log(`\nWrote ${manifest.length} markets to data/markets.json (3 new 5-minute markets).`);
  console.log("They expire in 5 minutes; resolve with: node verify/resolve-demos.cjs");
}

main().catch((e) => {
  console.error("SEED-5MIN FAILED:", e);
  process.exit(1);
});

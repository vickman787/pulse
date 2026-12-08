/**
 * Create ONE test market for the /create page (devnet), through the SAME
 * underlying instruction path the page uses (ix.initializeMarket +
 * ix.depositLiquidity in one tx with CU.HEAVY, sendRawTransaction + HTTP
 * polling — this VM's websocket to the public devnet RPC is broken).
 *
 *   node scripts/create-test-market.cjs
 *
 * 1-hour duration, asset BTC, 50 mUSDC liquidity, strike = live BTC price
 * at creation (CoinGecko simple/price, same source the keeper falls back
 * to). Name: "BTC above $X in 1 hour?" — the exact convention
 * app/create/page.tsx builds, so the chart resolves the target from the
 * name regex when the market is not in the manifest.
 *
 * Builder keypair: verify-seed/builder-keypair.json (DEVNET ONLY,
 * gitignored — never commit it). Appends the market to data/markets.json
 * (same entry shape as scripts/seed-5min.cjs). The market stays live for
 * an hour for the coordinator's browser check.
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

const DURATION_SECS = 3600; // 1 hour
const EXECUTION_BUFFER_SECS = 15; // same buffer as scripts/seed-5min.cjs
const LIQUIDITY_USDC = 50;
const ASSET = "BTC";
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
  if (lamports / 1e9 < 0.06 || usdc < LIQUIDITY_USDC) {
    console.log("INSUFFICIENT FUNDS — need >= 0.06 SOL and >= 50 mUSDC for 1 market.");
    process.exit(1);
  }

  const res = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd");
  if (!res.ok) throw new Error(`CoinGecko simple/price ${res.status}`);
  const prices = await res.json();
  const { strike, text } = formatStrike(ASSET, prices.bitcoin.usd);
  const name = `${ASSET} above $${text} in 1 hour?`;
  if (Buffer.byteLength(name, "utf8") > 64) throw new Error(`name too long (${name.length} bytes): ${name}`);
  console.log(`Live BTC price (CoinGecko): $${prices.bitcoin.usd} -> strike $${text}`);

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

  const manifest = fs.existsSync(MANIFEST_FILE) ? JSON.parse(fs.readFileSync(MANIFEST_FILE, "utf8")) : [];
  manifest.push({
    marketId: String(marketId),
    pda: marketPda.toBase58(),
    name,
    asset: ASSET,
    target: strike,
    endTs,
    createdAt: new Date().toISOString(),
    signature,
  });
  fs.mkdirSync(path.dirname(MANIFEST_FILE), { recursive: true });
  fs.writeFileSync(MANIFEST_FILE, JSON.stringify(manifest, null, 2));

  console.log(`OK #${marketId} ${name} -> ${marketPda.toBase58()}`);
  console.log(`   sig: ${signature}`);
  console.log(`   https://explorer.solana.com/tx/${signature}?cluster=devnet`);
  console.log(`   detail: /market/${marketPda.toBase58()} (ends ${new Date(endTs * 1000).toISOString()})`);
}

main().catch((e) => {
  console.error("CREATE-TEST-MARKET FAILED:", e);
  process.exit(1);
});

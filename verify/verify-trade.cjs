// Pulse verify: faucet (if needed) -> createMarket (50 mUSDC) -> buy YES (5 mUSDC).
// Captures every tx signature, verifies each onchain, writes PROOF.md.
// Same flow as the official quickstart, but signature-aware.
// Run: node verify-trade.cjs
const fs = require("fs");
const { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");
const { i80f48ToNumber, priceFromReserves, estimateSwapOutput } = require("@pm-amm/sdk/math");

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const APP = "https://pm-amm-devnet.vercel.app";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const WALLET_FILE = "./devnet-wallet.json";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const EXPLORER = (sig) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;

function loadWallet() {
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"))));
}

async function usdcBalance(conn, owner) {
  const ata = getAssociatedTokenAddressSync(USDC_MINT, owner);
  try {
    return Number((await conn.getTokenAccountBalance(ata)).value.uiAmount);
  } catch {
    return 0;
  }
}

async function ensureUsdc(conn, owner) {
  if ((await usdcBalance(conn, owner)) >= 50) return { skipped: true };
  console.log("claiming 1,000 mUSDC from the faucet…");
  const res = await fetch(`${APP}/api/faucet`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: owner.toBase58() }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`faucet ${res.status}: ${body.error} (retry-after ${res.headers.get("retry-after")}s)`);
  await conn.confirmTransaction(body.signature, "confirmed");
  console.log(`faucet ok: mint sig ${body.signature} | sol drip: ${body.sol}`);
  return { skipped: false, signature: body.signature, sol: body.sol };
}

async function ensureSol(conn, pubkey) {
  const bal = await conn.getBalance(pubkey);
  if (bal >= 0.05 * LAMPORTS_PER_SOL) return bal;
  console.log("requesting a devnet SOL airdrop…");
  const sig = await conn.requestAirdrop(pubkey, 1 * LAMPORTS_PER_SOL);
  await conn.confirmTransaction(sig, "confirmed");
  return conn.getBalance(pubkey);
}

function marketState(m) {
  const now = Math.floor(Date.now() / 1000);
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const x = i80f48ToNumber(m.reserveYes) * (lEff / lLast);
  const y = i80f48ToNumber(m.reserveNo) * (lEff / lLast);
  return { x, y, lEff, price: priceFromReserves(x, y, lEff) };
}

async function confirmTx(conn, sig, label) {
  for (let i = 0; i < 8; i++) {
    try {
      const tx = await conn.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
      if (tx) {
        if (tx.meta && tx.meta.err) throw new Error(`${label} tx FAILED onchain: ${JSON.stringify(tx.meta.err)}`);
        console.log(`verified ${label}: slot ${tx.slot}, err=null`);
        return tx;
      }
    } catch (e) {
      if (e.message.includes("FAILED onchain")) throw e;
      console.log(`getTransaction ${label} attempt ${i + 1} failed (${e.message.split("\n")[0]}), retrying…`);
    }
    await sleep(5000);
  }
  throw new Error(`${label} tx ${sig} not found after retries`);
}

async function main() {
  const conn = new Connection(RPC, "confirmed");
  const kp = loadWallet();
  const wallet = kp.publicKey.toBase58();
  console.log(`wallet  ${wallet}`);

  const faucet = await ensureUsdc(conn, kp.publicKey);
  const sol = await ensureSol(conn, kp.publicKey);
  console.log(`balance ${(sol / LAMPORTS_PER_SOL).toFixed(3)} SOL · ${await usdcBalance(conn, kp.publicKey)} mUSDC`);

  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);

  const name = `Pulse verify ${new Date().toISOString().slice(0, 16)}`;
  const { marketId, marketPda, signature: createSig } = await client.send.createMarket({
    name,
    durationSecs: 3600,
    initialPriceBps: 5000,
    depositUsdc: 50,
  });
  console.log(`market  ${marketPda} (id ${marketId})`);
  console.log(`create tx ${createSig}`);
  await confirmTx(conn, createSig, "createMarket");

  const market = new PublicKey(marketPda);
  let m = await client.fetchMarket(market);
  const before = marketState(m);
  console.log(`YES     ${(before.price * 100).toFixed(2)}%`);

  const amountIn = 5_000_000; // 5 mUSDC, raw micro-units
  const { output } = estimateSwapOutput(before.x, before.y, before.lEff, amountIn * 0.98, "yes");
  const minOut = Math.floor(output * 0.99);
  const swapSig = await client.send.swap(market, "usdcToYes", amountIn, minOut);
  console.log(`swap tx ${swapSig}`);
  await confirmTx(conn, swapSig, "swap usdcToYes");

  await sleep(1000);
  m = await client.fetchMarket(market);
  const yes = await conn.getTokenAccountBalance(
    getAssociatedTokenAddressSync(client.yesMint(market), kp.publicKey),
  );
  const afterPrice = (marketState(m).price * 100).toFixed(2);
  console.log(`bought  ${yes.value.uiAmountString} YES for 5 mUSDC → YES now ${afterPrice}%`);
  console.log(`open it: ${APP}/market/${marketId}`);

  const proof = [
    "# Pulse — pm-AMM devnet verify (PROOF)",
    "",
    "Devnet-only burner wallet. **Never reuse on mainnet.**",
    "",
    `- Wallet pubkey: \`${wallet}\``,
    `- Program ID: \`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y\` (devnet)`,
    `- mUSDC mint: \`3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ\` (6 decimals)`,
    `- Market name: \`${name}\``,
    `- Market PDA: \`${marketPda}\``,
    `- Market ID: \`${marketId}\` — ${APP}/market/${marketId}`,
    `- YES bought: ${yes.value.uiAmountString} for 5 mUSDC → YES price now ${afterPrice}% (was ${(before.price * 100).toFixed(2)}%)`,
    `- Faucet: ${faucet.skipped ? "skipped (balance already ≥ 50 mUSDC)" : `claimed 1000 mUSDC, mint tx \`${faucet.signature}\` — ${EXPLORER(faucet.signature)}, SOL drip ${faucet.sol}`}`,
    "",
    "## Transactions (all confirmed on devnet, err=null)",
    "",
    `| Step | Signature | Explorer |`,
    `|---|---|---|`,
    `| createMarket (50 mUSDC liquidity) | \`${createSig}\` | ${EXPLORER(createSig)} |`,
    `| swap usdcToYes (5 mUSDC) | \`${swapSig}\` | ${EXPLORER(swapSig)} |`,
    "",
    `Verified: ${new Date().toISOString()} (wallet SOL ${(sol / LAMPORTS_PER_SOL).toFixed(3)}, mUSDC ${await usdcBalance(conn, kp.publicKey)} after trade)`,
    "",
  ].join("\n");
  fs.writeFileSync("PROOF.md", proof);
  console.log("\nPROOF.md written.");
  console.log("VERIFY_TRADE_OK");
}

main().catch((e) => {
  console.error("VERIFY_TRADE_FAIL:", e.message);
  process.exit(1);
});

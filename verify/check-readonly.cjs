// Read-only check: program exists on devnet, SDK loads, existing markets readable.
// No funds needed. Run: node check-readonly.cjs
const { Connection, PublicKey } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { Keypair } = require("@solana/web3.js");
const fs = require("fs");
const { PmAmmClient } = require("@pm-amm/sdk");

const RPC = "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");

(async () => {
  const conn = new Connection(RPC, "confirmed");
  const prog = await conn.getAccountInfo(PROGRAM_ID);
  console.log("program account:", prog ? `exists, ${prog.data.length} bytes, executable=${prog.executable}, owner=${prog.owner.toBase58()}` : "MISSING");

  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync("./devnet-wallet.json", "utf8"))));
  console.log("wallet:", kp.publicKey.toBase58());
  console.log("SOL balance:", (await conn.getBalance(kp.publicKey)) / 1e9);

  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);
  const markets = await client.fetchAllMarkets(443);
  console.log("fetchAllMarkets(443) returned:", markets.length, "markets");
  const now = Math.floor(Date.now() / 1000);
  const live = markets.filter((m) => m.account.endTs.toNumber() > now && m.account.winningSide === 0);
  console.log("live (unexpired, unresolved):", live.length);
  for (const m of live.slice(0, 5)) {
    const name = Buffer.from(m.account.name).toString("utf8").replace(/\0/g, "");
    console.log(`  - ${m.publicKey.toBase58()} | ${name} | ends in ${Math.round((m.account.endTs.toNumber() - now) / 60)} min`);
  }
  console.log("READONLY_CHECK_OK");
})().catch((e) => { console.error("READONLY_CHECK_FAIL:", e.message); process.exit(1); });

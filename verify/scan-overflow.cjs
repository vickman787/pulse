/* Scan all pm-AMM devnet markets for BN values that exceed 2^53-1
 * (BN.toNumber() throws "Number can only safely store up to 53 bits").
 * Scratch probe — run from ~/workspace/pulse/verify (has @pm-amm/sdk).
 */
const { Connection, PublicKey } = require("@solana/web3.js");
const { PmAmmClient } = require("@pm-amm/sdk");

const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

async function main() {
  const client = PmAmmClient.readOnly(
    new Connection("https://api.devnet.solana.com", "confirmed"),
    PROGRAM_ID,
    USDC_MINT,
  );
  const rows = await client.fetchAllMarkets(443);
  console.log(`fetched ${rows.length} markets`);
  const bad = { marketId: [], endTs: [], lastAccrualTs: [], startTs: [] };
  let maxMarketId = 0n;
  let maxMarketIdPda = "";
  for (const { publicKey, account: m } of rows) {
    for (const field of ["marketId", "endTs", "lastAccrualTs", "startTs"]) {
      const v = m[field];
      if (v === undefined || v === null) continue;
      let big;
      try {
        big = BigInt(v.toString());
      } catch {
        continue;
      }
      if (field === "marketId" && big > maxMarketId) {
        maxMarketId = big;
        maxMarketIdPda = publicKey.toBase58();
      }
      if (big > MAX_SAFE) {
        bad[field].push({ pda: publicKey.toBase58(), value: v.toString(), name: Buffer.from(m.name).toString("utf8").replace(/\0/g, "").trim() });
      }
      // also confirm toNumber() actually throws for these
      if (big > MAX_SAFE) {
        try {
          v.toNumber();
          bad[field][bad[field].length - 1].toNumberThrew = false;
        } catch (e) {
          bad[field][bad[field].length - 1].toNumberThrew = true;
          bad[field][bad[field].length - 1].toNumberError = e.message;
        }
      }
    }
  }
  console.log(`max marketId: ${maxMarketId} (2^53-1 = ${MAX_SAFE}) at ${maxMarketIdPda}`);
  for (const [field, list] of Object.entries(bad)) {
    console.log(`${field}: ${list.length} overflowing`);
    for (const item of list.slice(0, 5)) console.log("  ", JSON.stringify(item));
  }
}

main().catch((e) => {
  console.error("SCAN FAILED:", e);
  process.exit(1);
});

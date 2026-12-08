// Pulse keeper, local run: resolve expired seeded markets + claim LP residuals.
// Same reason as seed-markets.cjs / swap-verify.cjs: the SDK's send.* wrappers
// confirm via websocket, which is broken from this VM (TLS EPROTO) — so build
// the instructions with client.ix.*, send with sendRawTransaction (pure HTTP),
// and poll getTransaction (HTTP) until finalized.
// Prices come from CoinGecko (the keeper's Hermes path returns 401 from here;
// the keeper's own pyth.ts falls back to CoinGecko the same way).
// Run: node resolve-demos.cjs   (uses the BUILDER keypair — market authority)
const fs = require("fs");
const path = require("path");
const { Connection, Keypair, PublicKey, Transaction, ComputeBudgetProgram } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { PmAmmClient, CU } = require("@pm-amm/sdk");
const { getAssociatedTokenAddressSync, createAssociatedTokenAccountInstruction } = require("@solana/spl-token");

const RPC = process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const KEYPAIR_FILE = path.join(__dirname, "..", "verify-seed", "builder-keypair.json");
const MANIFEST_FILE = path.join(__dirname, "..", "data", "markets.json");
const GRACE_SECS = 60;
const EXPLORER = (sig) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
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

async function sendIx(conn, kp, ix, label) {
  const tx = new Transaction().add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: CU.HEAVY }),
    ix,
  );
  tx.feePayer = kp.publicKey;
  tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  tx.sign(kp);
  const sig = await conn.sendRawTransaction(tx.serialize());
  console.log(`   ${label} tx ${sig}`);
  await confirmTx(conn, sig, label);
  return sig;
}

async function main() {
  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(KEYPAIR_FILE, "utf8"))));
  const conn = new Connection(RPC, "confirmed");
  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);
  const ata = getAssociatedTokenAddressSync(USDC_MINT, kp.publicKey);
  const balBefore = Number((await conn.getTokenAccountBalance(ata).catch(() => ({ value: { uiAmount: 0 } }))).value.uiAmount ?? 0);
  console.log(`builder ${kp.publicKey.toBase58()} · mUSDC before: ${balBefore}`);

  const manifest = JSON.parse(fs.readFileSync(MANIFEST_FILE, "utf8"));
  const nowSecs = Math.floor(Date.now() / 1000);
  const due = manifest.filter((m) => nowSecs >= m.endTs + GRACE_SECS);
  console.log(`due markets: ${due.length} of ${manifest.length}`);
  if (due.length === 0) return;

  const res = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,solana,ethereum&vs_currencies=usd");
  const prices = await res.json();
  const priceOf = { BTC: prices.bitcoin.usd, SOL: prices.solana.usd, ETH: prices.ethereum.usd };
  console.log(`prices (CoinGecko): BTC $${priceOf.BTC}, SOL $${priceOf.SOL}, ETH $${priceOf.ETH}`);

  const lines = [];
  for (const m of due) {
    const pda = new PublicKey(m.pda);
    const fetched = await client.fetchMarket(pda);
    if (!fetched) { console.log(`SKIP ${m.name}: not found on-chain`); continue; }
    // Only the market authority can resolve. User-created markets (e.g.
    // the D1sj test market, authority = test burner) are not the builder's
    // to resolve — skip them instead of aborting the whole run on the
    // authority error.
    if (!fetched.authority.equals(kp.publicKey)) {
      console.log(`SKIP ${m.name}: authority is ${fetched.authority.toBase58()}, not the builder wallet`);
      continue;
    }
    // Resolve if needed, but ALWAYS attempt the LP claim afterwards — even
    // for markets resolved by an earlier run (the claim is a separate step).
    let resolveSig = "";
    let side = "";
    if (fetched.resolved) {
      console.log(`${m.name}: already resolved (winningSide=${fetched.winningSide}) — going straight to the LP claim`);
    } else {
      const price = priceOf[m.asset];
      side = price > m.target ? "yes" : "no";
      console.log(`${m.name}: ${m.asset} $${price} ${side === "yes" ? ">" : "<="} $${m.target} → ${side.toUpperCase()} wins`);
      const resolveIx = await client.ix.resolveMarket({ signer: kp.publicKey, market: pda, side });
      resolveSig = await sendIx(conn, kp, resolveIx, `resolve ${m.name}`);
      const after = await client.fetchMarket(pda);
      console.log(`   resolved on-chain: ${after.resolved}, winningSide=${after.winningSide}`);
    }
    let claimSig = "";
    try {
      // The claim pays out in YES/NO tokens, so the builder's YES + NO token
      // accounts must exist first (same AccountNotInitialized trap as the
      // swap: the program expects user_yes / user_no initialized).
      const preIxs = [];
      for (const mint of [client.yesMint(pda), client.noMint(pda)]) {
        const ata = getAssociatedTokenAddressSync(mint, kp.publicKey);
        if (!(await conn.getAccountInfo(ata))) {
          preIxs.push(
            createAssociatedTokenAccountInstruction(kp.publicKey, ata, kp.publicKey, mint),
          );
        }
      }
      const claimIx = await client.ix.claimLpResiduals({ signer: kp.publicKey, market: pda });
      const tx = new Transaction().add(
        ComputeBudgetProgram.setComputeUnitLimit({ units: CU.HEAVY }),
        ...preIxs,
        claimIx,
      );
      tx.feePayer = kp.publicKey;
      tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
      tx.sign(kp);
      claimSig = await conn.sendRawTransaction(tx.serialize());
      console.log(`   claim LP residuals ${m.name} tx ${claimSig}`);
      await confirmTx(conn, claimSig, `claim LP residuals ${m.name}`);
    } catch (e) {
      console.log(`   LP claim failed (may be nothing to claim): ${e.message.split("\n")[0]}`);
    }
    if (resolveSig) lines.push(`| resolve ${m.name} (${side.toUpperCase()} won, ${m.asset} $${priceOf[m.asset]} vs $${m.target}) | \`${resolveSig}\` | ${EXPLORER(resolveSig)} |`);
    if (claimSig) lines.push(`| claim LP residuals ${m.name} | \`${claimSig}\` | ${EXPLORER(claimSig)} |`);

    // Winnings: after the LP claim the builder holds ~50 YES + ~50 NO for the
    // market. NO won both demos, so claimWinnings (no amount = claim all)
    // redeems the 50 NO for ~50 mUSDC. The YES tokens are worthless.
    let winSig = "";
    try {
      const winIx = await client.ix.claimWinnings({ signer: kp.publicKey, market: pda });
      winSig = await sendIx(conn, kp, winIx, `claim winnings ${m.name}`);
    } catch (e) {
      console.log(`   winnings claim failed: ${e.message.split("\n")[0]}`);
    }
    if (winSig) {
      // The label must match the actual winner: BTC batch 4 was YES, and
      // the old hardcoded "(NO won)" mislabelled it in PROOF.md.
      const winSide = side ? side.toUpperCase() : fetched.winningSide === 1 ? "YES" : "NO";
      lines.push(`| claim winnings ${m.name} (${winSide} won) | \`${winSig}\` | ${EXPLORER(winSig)} |`);
    }
  }

  const balAfter = Number((await conn.getTokenAccountBalance(ata).catch(() => ({ value: { uiAmount: 0 } }))).value.uiAmount ?? 0);
  console.log(`mUSDC after: ${balAfter} (delta ${balAfter - balBefore})`);
  if (lines.length) {
    fs.appendFileSync(path.join(__dirname, "PROOF.md"), [
      "",
      `## Resolve + claim (keeper local run, ${new Date().toISOString().slice(0, 16)} UTC)`,
      "",
      "| Step | Signature | Explorer |",
      "|---|---|---|",
      ...lines,
      "",
      `Builder mUSDC: ${balBefore} → ${balAfter}.`,
      "",
    ].join("\n"));
    console.log("PROOF.md updated");
  }
}

main().catch((e) => {
  console.error(`\nRESOLVE_FAIL: ${e.message}`);
  process.exit(1);
});

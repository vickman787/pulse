# Pulse — pm-AMM devnet verify (PROOF)

**Status (2026-12-07 07:12 WAT): LIVE TRADE NOT YET DONE — faucet globally capped.**
A background retry loop is polling the faucet every 10 min and will run the
trade automatically when the cap clears. This file is overwritten with the full
proof (tx hashes + explorer links) by `verify-trade.cjs` on success.

Devnet-only burner wallet. **Never reuse on mainnet.**

- Wallet pubkey: `K7AaEzGP7B3UPM8P2v1RNVP1W1vZJQtT99uTTtEkWKp`
  (keypair in `./devnet-wallet.json` — devnet test-only burner, keep in `verify/`)
- Program ID: `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` (devnet)
- mUSDC mint: `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` (6 decimals)
- RPC: `https://api.devnet.solana.com`

## What is verified already (read-only, no funds needed)

- Program account exists on devnet, executable, BPFLoaderUpgradeable
  (`node check-readonly.cjs` → `READONLY_CHECK_OK`)
- SDK loads; `client.fetchAllMarkets(443)` returned **11,778 markets,
  1,402 live** (unexpired, unresolved) — the program is live and readable.
- Wallet balances: **0 SOL, 0 mUSDC** (nothing funded yet).

## Blocker: faucet global daily cap (429)

- `POST https://pm-amm-devnet.vercel.app/api/faucet` → 429
  `{"error":"The faucet hit its daily cap — try again in 12 h"}`,
  `Retry-After: 42994` (measured 2026-12-07 06:10 UTC).
- Confirmed global, not per-wallet: a second fresh wallet
  (`DzQyGWQpEUtQrsmNAt9gVEBWDyNXaxRoTEqQvbZeMkEi`) got the same 429.
- Faucet source (`app/src/app/api/faucet/route.ts` in sparkfun-labs/pm-amm)
  confirms limits: 1/wallet/hour, 5/IP/day, **500/day global** (rolling 24h).
  The message "The faucet hit its daily cap" is the global scope.
- **Expected clear: ~18:07 UTC / ~19:07 WAT today (Dec 7)** — well before the
  Dec 8 22:00 WAT deadline.
- Public devnet SOL airdrop is also closed: `requestAirdrop` → 410
  "The RPC faucet is closed on this cluster. Request test SOL at
  https://faucet.solana.com". The pm-AMM faucet's SOL drip (same claim, if
  enabled) is therefore the SOL source; if it drips 0, the wallet will need
  0.05 devnet SOL from https://faucet.solana.com (browser/captcha) before
  `verify-trade.cjs` can run.

## Retry automation (running)

- `retry-faucet.sh` (background, pid 8170 as of 07:12 WAT) polls the faucet
  every 10 min (max 90 attempts ≈ 15h), logs to `retry.log`, and on the first
  `{"ok":true}` runs `node verify-trade.cjs`, which:
  1. creates a market (`Pulse verify <ISO time>`, 3600s, 50% YES, 50 mUSDC),
  2. buys YES with 5 mUSDC (raw 5,000,000 micro-units, fee-aware quote),
  3. verifies both txs onchain via `getTransaction` (err=null),
  4. overwrites this file with wallet, market PDA, market name, both tx
     hashes and explorer links.
- If the loop dies, re-run it: `cd ~/workspace/pulse/verify && nohup bash retry-faucet.sh > retry.log 2>&1 &`
  or, after ~19:10 WAT Dec 7, just run `node verify-trade.cjs` directly.
- If `verify-trade.cjs` fails on SOL after the faucet succeeds, the mUSDC will
  already be funded — get SOL via https://faucet.solana.com and re-run it
  (it skips the faucet when balance ≥ 50 mUSDC).

## Transactions

| Step | Signature | Explorer |
|---|---|---|
| faucet claim (1000 mUSDC) | _pending — cap clears ~19:07 WAT Dec 7_ | — |
| createMarket (50 mUSDC liquidity) | _pending_ | — |
| swap usdcToYes (5 mUSDC) | _pending_ | — |

## Files in this directory

- `index.cjs`, `package.json` — official quickstart, verbatim from
  https://predict-pm-amm.dev/quickstart/ (ran once; exited at faucet 429)
- `verify-trade.cjs` — signature-aware version of the quickstart flow
- `check-readonly.cjs` — program/market read-only check (passed)
- `retry-faucet.sh`, `retry.log` — faucet polling loop + log
- `pm-amm-helpers.ts`, `burner.ts`, `useBurnerWallet.ts` — fetched verbatim
  from https://predict-pm-amm.dev, **unedited**, for the app agent to copy
- `devnet-wallet.json` — devnet-only burner keypair (never mainnet)
- `node_modules/`, `package-lock.json` — installed deps (@pm-amm/sdk etc.)

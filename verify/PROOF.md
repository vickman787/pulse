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
| faucet claim (1000 mUSDC) | `4DXV18qA2KEZieY5dZ34Sgx733Cp6brF835ss2ZLot4wMEMWpbVdRUG6X24GUSe6nWkTdJ67kgbu81LUwWE7mevu` (builder wallet) | https://explorer.solana.com/tx/4DXV18qA2KEZieY5dZ34Sgx733Cp6brF835ss2ZLot4wMEMWpbVdRUG6X24GUSe6nWkTdJ67kgbu81LUwWE7mevu?cluster=devnet |
| createMarket (50 mUSDC liquidity) | `39nBCmvSKNdsFqtwdErHbHjZ41pQoH9WZp3NhyuEUrQsTwPZ3LQXLtXDY9QRANzvnh3tELtwgjjuvwaVqCCo9dUK` (market EqM7JXQrn7Sj815EHC3K3qPUZERHAErr1j3XberPb1Vo) | https://explorer.solana.com/tx/39nBCmvSKNdsFqtwdErHbHjZ41pQoH9WZp3NhyuEUrQsTwPZ3LQXLtXDY9QRANzvnh3tELtwgjjuvwaVqCCo9dUK?cluster=devnet |
| swap usdcToYes (5 mUSDC) | `4ZyR5PDaJT2TfYv6j7H83djCuEA2w6KHG2iiJwBQb2e3ziFGuKbyLnHQCScPWMc7oM3N1ktbEo9hKby3sdsgg2qw` (9.504849 YES received) | https://explorer.solana.com/tx/4ZyR5PDaJT2TfYv6j7H83djCuEA2w6KHG2iiJwBQb2e3ziFGuKbyLnHQCScPWMc7oM3N1ktbEo9hKby3sdsgg2qw?cluster=devnet |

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

## Live trade (verify run 2, 2026-12-07 ~19:35 WAT)

| Step | Signature | Explorer |
|---|---|---|
| faucet claim, builder wallet HrgH86… (1000 mUSDC + 0.2 SOL) | `4DXV18qA2KEZieY5dZ34Sgx733Cp6brF835ss2ZLot4wMEMWpbVdRUG6X24GUSe6nWkTdJ67kgbu81LUwWE7mevu` | https://explorer.solana.com/tx/4DXV18qA2KEZieY5dZ34Sgx733Cp6brF835ss2ZLot4wMEMWpbVdRUG6X24GUSe6nWkTdJ67kgbu81LUwWE7mevu?cluster=devnet |
| faucet claim, verifier wallet K7AaEz… (1000 mUSDC + 0.2 SOL) | `VUDDEvkPHSvhgAh7c366UgL8f2tZtTupEM2E9v7ha9ubEoTgpG9NTtxNnG4pGt6j7Z1JCL4jQF8j1CQcU8BbcoX` | https://explorer.solana.com/tx/VUDDEvkPHSvhgAh7c366UgL8f2tZtTupEM2E9v7ha9ubEoTgpG9NTtxNnG4pGt6j7Z1JCL4jQF8j1CQcU8BbcoX?cluster=devnet |
| createMarket (Pulse verify 2026-12-07T18:36, 50 mUSDC liquidity) | `39nBCmvSKNdsFqtwdErHbHjZ41pQoH9WZp3NhyuEUrQsTwPZ3LQXLtXDY9QRANzvnh3tELtwgjjuvwaVqCCo9dUK` | https://explorer.solana.com/tx/39nBCmvSKNdsFqtwdErHbHjZ41pQoH9WZp3NhyuEUrQsTwPZ3LQXLtXDY9QRANzvnh3tELtwgjjuvwaVqCCo9dUK?cluster=devnet |
| swap usdcToYes (5 mUSDC → ~9.50 YES) | `4ZyR5PDaJT2TfYv6j7H83djCuEA2w6KHG2iiJwBQb2e3ziFGuKbyLnHQCScPWMc7oM3N1ktbEo9hKby3sdsgg2qw` | https://explorer.solana.com/tx/4ZyR5PDaJT2TfYv6j7H83djCuEA2w6KHG2iiJwBQb2e3ziFGuKbyLnHQCScPWMc7oM3N1ktbEo9hKby3sdsgg2qw?cluster=devnet |

Market PDA: `EqM7JXQrn7Sj815EHC3K3qPUZERHAErr1j3XberPb1Vo` (marketId 230209102368340).
Note: the SDK's send.* wrappers confirm via websocket, which is broken
from this VM (TLS EPROTO) — both txs landed finalized onchain, but the
script had to send via sendRawTransaction + HTTP polling to see it.

## Resolve + claim (keeper local run, 2026-12-07T19:08 UTC)

| Step | Signature | Explorer |
|---|---|---|
| resolve DEMO: BTC above $48,000 in 10 min? (NO won, BTC $47523 vs $48000) | `kHJHCJHEpsraspLGY5T5U3u2FQ1gMM1Wk8XSRqir6KhNQPsReyCmaK14FJE6BgegoC37MH1e5qy4pKHEexeJ3tQ` | https://explorer.solana.com/tx/kHJHCJHEpsraspLGY5T5U3u2FQ1gMM1Wk8XSRqir6KhNQPsReyCmaK14FJE6BgegoC37MH1e5qy4pKHEexeJ3tQ?cluster=devnet |
| resolve DEMO: SOL above $62 in 15 min? (NO won, SOL $59.72 vs $62) | `5Tka4hRaM5rxkAwQH9nFqjaBoAuatsTh3KBFxXr4fCvrDzKMXVd3DStPLszX251tLrZ3raawabUPJGdZ3RJ4WXGE` | https://explorer.solana.com/tx/5Tka4hRaM5rxkAwQH9nFqjaBoAuatsTh3KBFxXr4fCvrDzKMXVd3DStPLszX251tLrZ3raawabUPJGdZ3RJ4WXGE?cluster=devnet |

Builder mUSDC: 600 → 600.

## Resolve + claim (keeper local run, 2026-12-07T19:09 UTC)

| Step | Signature | Explorer |
|---|---|---|
| claim LP residuals DEMO: BTC above $48,000 in 10 min? | `4R5sc8q5p1hheJJMPqoQqcj6MGf2FG9iXhMqNFkaxZ7nSpdTkRaThKVHWTdozakMeUn2gcEp4D9bqTKGUnQSwkX9` | https://explorer.solana.com/tx/4R5sc8q5p1hheJJMPqoQqcj6MGf2FG9iXhMqNFkaxZ7nSpdTkRaThKVHWTdozakMeUn2gcEp4D9bqTKGUnQSwkX9?cluster=devnet |
| claim LP residuals DEMO: SOL above $62 in 15 min? | `6Eg38wnebRp6RztEc7Sdn7CmRvJ7fGqs4J3KYy1uJJvokBXQpTuBRDs5RnMNhW7QhNkk231KWhgpQHwLpSqEUs5` | https://explorer.solana.com/tx/6Eg38wnebRp6RztEc7Sdn7CmRvJ7fGqs4J3KYy1uJJvokBXQpTuBRDs5RnMNhW7QhNkk231KWhgpQHwLpSqEUs5?cluster=devnet |

Builder mUSDC: 600 → 600.

## Resolve + claim (keeper local run, 2026-12-07T19:10 UTC)

| Step | Signature | Explorer |
|---|---|---|
| claim winnings DEMO: BTC above $48,000 in 10 min? (NO won) | `5J3vJrTwENLeWhdnMKNFJzQ9KxjsdQCHiQCSRHx9c569GLWNs2nzJQGAdsQ2VV111v5S3GbueruxvABt1mZmpNm3` | https://explorer.solana.com/tx/5J3vJrTwENLeWhdnMKNFJzQ9KxjsdQCHiQCSRHx9c569GLWNs2nzJQGAdsQ2VV111v5S3GbueruxvABt1mZmpNm3?cluster=devnet |
| claim winnings DEMO: SOL above $62 in 15 min? (NO won) | `3j4ekWu7MEzisFMVkc1A9fFix6Gbb2n1D7WGmpNEQiWnA1f42VLTJeBMryhPiPJ4Kten1Tvg3uMXxAVwpE3bGLT2` | https://explorer.solana.com/tx/3j4ekWu7MEzisFMVkc1A9fFix6Gbb2n1D7WGmpNEQiWnA1f42VLTJeBMryhPiPJ4Kten1Tvg3uMXxAVwpE3bGLT2?cluster=devnet |

Builder mUSDC: 600 → 700.

## Sell-back (verify run 3, 2026-12-07T19:22 UTC)

| sell 9.504849 YES → 4.704171 mUSDC (quote ~4.656823) | `2BG6FtPasGFc7gnyW9mVPyVrqbLBdTe7EHvt2ginDKWnfGzyvtVTytN9JqKvA7Z4uaHxXxuFWEJ1zteyonfdUcjc` | https://explorer.solana.com/tx/2BG6FtPasGFc7gnyW9mVPyVrqbLBdTe7EHvt2ginDKWnfGzyvtVTytN9JqKvA7Z4uaHxXxuFWEJ1zteyonfdUcjc?cluster=devnet |

Verifier mUSDC: 945.05 → 949.754171. Sell path (yesToUsdc) proven live.

## Resolve + claim (keeper local run, 2026-12-08T04:56 UTC)

| Step | Signature | Explorer |
|---|---|---|
| resolve BTC above $47,150 in 5 min? (YES won, BTC $47230 vs $47150) | `hHur7QwgBKkc7ph5sWJJT4yMfMSAunhibNAtvJdt3BUsaE194mPFfWMDabmUC523nn3ty87DHVXJqootGakCSn8` | https://explorer.solana.com/tx/hHur7QwgBKkc7ph5sWJJT4yMfMSAunhibNAtvJdt3BUsaE194mPFfWMDabmUC523nn3ty87DHVXJqootGakCSn8?cluster=devnet |
| claim LP residuals BTC above $47,150 in 5 min? | `duMPfjuDtaY2eMEWopSHyz8dzBqGgsLxCN3JqENVFG1J89rNYEz96LYfJyGzB8kgskXBiBMirV2xWt5XbZHRMgX` | https://explorer.solana.com/tx/duMPfjuDtaY2eMEWopSHyz8dzBqGgsLxCN3JqENVFG1J89rNYEz96LYfJyGzB8kgskXBiBMirV2xWt5XbZHRMgX?cluster=devnet |
| claim winnings BTC above $47,150 in 5 min? (YES won) | `5XfpYxMZjci3qBtTnTAXDwNyCPjhGiDzopWnfAHkpJewNhsfw2rujTEXeehefW9i3CcKBjtnKQsGJGptiEdwuEsY` | https://explorer.solana.com/tx/5XfpYxMZjci3qBtTnTAXDwNyCPjhGiDzopWnfAHkpJewNhsfw2rujTEXeehefW9i3CcKBjtnKQsGJGptiEdwuEsY?cluster=devnet |
| resolve SOL above $59.52 in 5 min? (NO won, SOL $59.52 vs $59.52) | `3oxNvD8AFuKZyY4XKPbDqmBcX5QqCXnGsfZNa7Yvr226j4HYLNpNeMnR2RBHRe8NCfWW5U1piappnn5SgnzB4Jvp` | https://explorer.solana.com/tx/3oxNvD8AFuKZyY4XKPbDqmBcX5QqCXnGsfZNa7Yvr226j4HYLNpNeMnR2RBHRe8NCfWW5U1piappnn5SgnzB4Jvp?cluster=devnet |
| claim LP residuals SOL above $59.52 in 5 min? | `2WWrX63uayn5DXY8ZCogUGjMW5zY2zAw8xEUv9eFPg5hahWmNf9uqhrN4cxiJvip8Bh9v52kNjeJcHSYUgWP2PTY` | https://explorer.solana.com/tx/2WWrX63uayn5DXY8ZCogUGjMW5zY2zAw8xEUv9eFPg5hahWmNf9uqhrN4cxiJvip8Bh9v52kNjeJcHSYUgWP2PTY?cluster=devnet |
| claim winnings SOL above $59.52 in 5 min? (NO won) | `3ZRjYxKsPmKFkdvSkLWxuef5GukBDyuh6Dfrt9f7KDsZ7WVtmxZUG5vveq1XywFnFJBBxzHmUQhHgYFiK6DuXmKF` | https://explorer.solana.com/tx/3ZRjYxKsPmKFkdvSkLWxuef5GukBDyuh6Dfrt9f7KDsZ7WVtmxZUG5vveq1XywFnFJBBxzHmUQhHgYFiK6DuXmKF?cluster=devnet |
| resolve ETH above $1,441.77 in 5 min? (YES won, ETH $1443.46 vs $1441.77) | `4dRN7rGn3cfZZFvafjMAFFqwGWzuhJVGYjRdfrDcPEWLMNZr22nLU6r2yaR31dGMBRMVQkHSa8Ev2KzBx7QEpNRa` | https://explorer.solana.com/tx/4dRN7rGn3cfZZFvafjMAFFqwGWzuhJVGYjRdfrDcPEWLMNZr22nLU6r2yaR31dGMBRMVQkHSa8Ev2KzBx7QEpNRa?cluster=devnet |
| claim LP residuals ETH above $1,441.77 in 5 min? | `LAXYuEJa8XNgqYEvnivnqPEYa5dZ84Qn1CUDkf8JaTwjecm9gwDjASmm2grtkdU5Htw9k7h3pqzAdZLLz62KmPQ` | https://explorer.solana.com/tx/LAXYuEJa8XNgqYEvnivnqPEYa5dZ84Qn1CUDkf8JaTwjecm9gwDjASmm2grtkdU5Htw9k7h3pqzAdZLLz62KmPQ?cluster=devnet |
| claim winnings ETH above $1,441.77 in 5 min? (YES won) | `3VmPaGtp7uGaRFiWGxWQMxBfQkNtBvZaZag6cztoAtwzdMgGW5wSG8PKgQzqhyXrgrWtbVtCYDNJwdcmXsG7iCSe` | https://explorer.solana.com/tx/3VmPaGtp7uGaRFiWGxWQMxBfQkNtBvZaZag6cztoAtwzdMgGW5wSG8PKgQzqhyXrgrWtbVtCYDNJwdcmXsG7iCSe?cluster=devnet |

Builder mUSDC: 550.1 → 700.099998.

## Resolve + claim (keeper local run, 2026-12-08T05:10 UTC)

| Step | Signature | Explorer |
|---|---|---|
| resolve BTC above $47,294 in 5 min? (NO won, BTC $47209 vs $47294) | `2CHvZspNgkpBk7NaWnmzRKyvjUhhrmjq9z69edJ8JP6dv9FTuuGUp4k7PwdNJCwgqM69vbGcW3ypohmDUFPQ4M3W` | https://explorer.solana.com/tx/2CHvZspNgkpBk7NaWnmzRKyvjUhhrmjq9z69edJ8JP6dv9FTuuGUp4k7PwdNJCwgqM69vbGcW3ypohmDUFPQ4M3W?cluster=devnet |
| claim LP residuals BTC above $47,294 in 5 min? | `YyGYiK3ZTkN7skhUvH2yUg7G6nfEJrZGo5SxQxRJtVVxTPSFZCoL7daLgzkUuHWR8GBYAbFA47wgFcdBsytza4P` | https://explorer.solana.com/tx/YyGYiK3ZTkN7skhUvH2yUg7G6nfEJrZGo5SxQxRJtVVxTPSFZCoL7daLgzkUuHWR8GBYAbFA47wgFcdBsytza4P?cluster=devnet |
| claim winnings BTC above $47,294 in 5 min? (NO won) | `2N6fVxuFdf5nHnA3BcGdQLnQEcs7oMvZ9aM92o3dTjifpDnMD7Zz7RuB7ckPocH8eD4SsfG4kNHD6mdt3tteaBj2` | https://explorer.solana.com/tx/2N6fVxuFdf5nHnA3BcGdQLnQEcs7oMvZ9aM92o3dTjifpDnMD7Zz7RuB7ckPocH8eD4SsfG4kNHD6mdt3tteaBj2?cluster=devnet |
| resolve SOL above $59.67 in 5 min? (NO won, SOL $59.58 vs $59.67) | `2vmp4nHqAHeLPFrPUh2u5B2vC151w4Ej8xyov1Rk4B5c2hVTA6dUaUGqQ89p33uzGvVBPYUNb11Sin2P7rEebErU` | https://explorer.solana.com/tx/2vmp4nHqAHeLPFrPUh2u5B2vC151w4Ej8xyov1Rk4B5c2hVTA6dUaUGqQ89p33uzGvVBPYUNb11Sin2P7rEebErU?cluster=devnet |
| claim LP residuals SOL above $59.67 in 5 min? | `2TJ9tpaxAzUNy5ZHKdSAq7ia4xJTqk5KC2xKxXvqkbHC8guTgq5iGrhnRtaVp3nPtKJHpPEduLbuQVAswFh5uB4P` | https://explorer.solana.com/tx/2TJ9tpaxAzUNy5ZHKdSAq7ia4xJTqk5KC2xKxXvqkbHC8guTgq5iGrhnRtaVp3nPtKJHpPEduLbuQVAswFh5uB4P?cluster=devnet |
| claim winnings SOL above $59.67 in 5 min? (NO won) | `2TkQAcSYKoApnDmmdeTnqSCQfQ5SWGPKKD9xpusenDPKBZuKvUTwtN5BBRaZVmXgtB7g81WLbNhPaQAjkf1L2Rhz` | https://explorer.solana.com/tx/2TkQAcSYKoApnDmmdeTnqSCQfQ5SWGPKKD9xpusenDPKBZuKvUTwtN5BBRaZVmXgtB7g81WLbNhPaQAjkf1L2Rhz?cluster=devnet |
| resolve ETH above $1,444.47 in 5 min? (NO won, ETH $1443.31 vs $1444.47) | `7JmqZ7PLKm5kGtLLfi8mqmuDJxtYQC5P6aueVwwiCzaCtrSr56B8SDDRhGpkTt3otxM2xciozCjoxqx9BQo7fzM` | https://explorer.solana.com/tx/7JmqZ7PLKm5kGtLLfi8mqmuDJxtYQC5P6aueVwwiCzaCtrSr56B8SDDRhGpkTt3otxM2xciozCjoxqx9BQo7fzM?cluster=devnet |
| claim LP residuals ETH above $1,444.47 in 5 min? | `5kaYPXHy4TzUcMZbEzmBnWmvgXc8RvhG8fbrMQcqEAmtJc8rWKGVNpHHLyVf8tTtRF7Ajgc1bEJDrCXqmds7vB4B` | https://explorer.solana.com/tx/5kaYPXHy4TzUcMZbEzmBnWmvgXc8RvhG8fbrMQcqEAmtJc8rWKGVNpHHLyVf8tTtRF7Ajgc1bEJDrCXqmds7vB4B?cluster=devnet |
| claim winnings ETH above $1,444.47 in 5 min? (NO won) | `3jf6Vc3kMWPDtby7tq1a42KWDPjvqcTck3KMzDmcwzpFkTw7hiPHow5sxaQpFrBs537ZXkViSYqw4fTea8PoPYiM` | https://explorer.solana.com/tx/3jf6Vc3kMWPDtby7tq1a42KWDPjvqcTck3KMzDmcwzpFkTw7hiPHow5sxaQpFrBs537ZXkViSYqw4fTea8PoPYiM?cluster=devnet |

Builder mUSDC: 550.099998 → 700.099998.

## Resolve + claim (keeper local run, 2026-12-08T05:18 UTC)

| Step | Signature | Explorer |
|---|---|---|
| resolve BTC above $47,228 in 5 min? (YES won, BTC $47342 vs $47228) | `5i9SGzKqePqjz8jSmLhfoNMNQqLucoKsZn6KUuo69pvpWRdFwCCdA6Hjm7MqGyz7n1Zg1DXtj2cAkiv5ivuGBPdE` | https://explorer.solana.com/tx/5i9SGzKqePqjz8jSmLhfoNMNQqLucoKsZn6KUuo69pvpWRdFwCCdA6Hjm7MqGyz7n1Zg1DXtj2cAkiv5ivuGBPdE?cluster=devnet |
| claim LP residuals BTC above $47,228 in 5 min? | `2NFUmMX6yHpQ3kk5W7bUmX7UDB2xJVHbgUdqx3W8yh196XxKksCZsBuEHSz1KGjqe5i9Vdqf9L8hDpPJeAvy9oz4` | https://explorer.solana.com/tx/2NFUmMX6yHpQ3kk5W7bUmX7UDB2xJVHbgUdqx3W8yh196XxKksCZsBuEHSz1KGjqe5i9Vdqf9L8hDpPJeAvy9oz4?cluster=devnet |
| claim winnings BTC above $47,228 in 5 min? (YES won) | `4HzERp8Uwem3tavdb97C79JaeRt63UPhEZ2jaAr8aFp13tjFdLUN25RQV2SrZnqszwaKGvuLSkja8ovvVpZpEHEU` | https://explorer.solana.com/tx/4HzERp8Uwem3tavdb97C79JaeRt63UPhEZ2jaAr8aFp13tjFdLUN25RQV2SrZnqszwaKGvuLSkja8ovvVpZpEHEU?cluster=devnet |
| resolve SOL above $59.64 in 5 min? (YES won, SOL $59.8 vs $59.64) | `2cyYyUGwjZ9fejQAPF4t3UscBsgqhHyuYgahiv756XsumZCeth4rpas3715xaUW6sZNy2v5Tj13hQ3bpNp7e2wE8` | https://explorer.solana.com/tx/2cyYyUGwjZ9fejQAPF4t3UscBsgqhHyuYgahiv756XsumZCeth4rpas3715xaUW6sZNy2v5Tj13hQ3bpNp7e2wE8?cluster=devnet |
| claim LP residuals SOL above $59.64 in 5 min? | `26UmeACCbYALvDE94CrE4iKddoNnSj1sv5mp7ckigZZecxRRyWaA3twcYDkTZPnssxsiM8unCetpAcpKdLopS6mB` | https://explorer.solana.com/tx/26UmeACCbYALvDE94CrE4iKddoNnSj1sv5mp7ckigZZecxRRyWaA3twcYDkTZPnssxsiM8unCetpAcpKdLopS6mB?cluster=devnet |
| claim winnings SOL above $59.64 in 5 min? (YES won) | `3RCFgGRrq9nckdWiVjs9Usv6EQ8UKw5qxguBRa5xYHkwMgCcPACXwxmvURg8z8QVF1VmbTTSDci3q2g6tfKpf6F5` | https://explorer.solana.com/tx/3RCFgGRrq9nckdWiVjs9Usv6EQ8UKw5qxguBRa5xYHkwMgCcPACXwxmvURg8z8QVF1VmbTTSDci3q2g6tfKpf6F5?cluster=devnet |
| resolve ETH above $1,443.24 in 5 min? (YES won, ETH $1447.74 vs $1443.24) | `38xaqck7iMppGjJWBEGY2cA1BwyCswYGkrST8znqQijwmDXWMKw3LesSeXUxtyCkspQbhmNng3vL4HzNStbzqbas` | https://explorer.solana.com/tx/38xaqck7iMppGjJWBEGY2cA1BwyCswYGkrST8znqQijwmDXWMKw3LesSeXUxtyCkspQbhmNng3vL4HzNStbzqbas?cluster=devnet |
| claim LP residuals ETH above $1,443.24 in 5 min? | `2TAeWgYKEyxLZk3vd4Kyh8BKgcBRnrqXEi5NDbnwh3iiE74Xdx7FxshhBYzgEioQFysFwX9pUSUf3zsaw3NxydhX` | https://explorer.solana.com/tx/2TAeWgYKEyxLZk3vd4Kyh8BKgcBRnrqXEi5NDbnwh3iiE74Xdx7FxshhBYzgEioQFysFwX9pUSUf3zsaw3NxydhX?cluster=devnet |
| claim winnings ETH above $1,443.24 in 5 min? (YES won) | `2EZjTDzqtg7F4WAMhomBdWQcNynHQUy5Wg1zP1ghCB1N84VeCykdvt4wquzvdBt5vWGyj1rTT81SB4VNWEaaRPfj` | https://explorer.solana.com/tx/2EZjTDzqtg7F4WAMhomBdWQcNynHQUy5Wg1zP1ghCB1N84VeCykdvt4wquzvdBt5vWGyj1rTT81SB4VNWEaaRPfj?cluster=devnet |

Builder mUSDC: 550.099998 → 700.099995.

## Resolve + claim (keeper local run, 2026-12-08T05:27 UTC)

| Step | Signature | Explorer |
|---|---|---|
| resolve BTC above $47,342 in 5 min? (YES won, BTC $47353 vs $47342) | `5RcHMPzNB5396YRE7CZFeGbtUefHyx4UjnJDZTckDxmJPGmjWecoRbgQ4RSrfCePypLg8491huAGQd6e4pWEL5BH` | https://explorer.solana.com/tx/5RcHMPzNB5396YRE7CZFeGbtUefHyx4UjnJDZTckDxmJPGmjWecoRbgQ4RSrfCePypLg8491huAGQd6e4pWEL5BH?cluster=devnet |
| claim LP residuals BTC above $47,342 in 5 min? | `62MPm4cSjYjzGSWPQyeXeuCrd4rzqPCEehhKTHXHpgGo36jbdX39JkZfu8W8nQSFzchVbmvSZa8keQm3gAwXB8cs` | https://explorer.solana.com/tx/62MPm4cSjYjzGSWPQyeXeuCrd4rzqPCEehhKTHXHpgGo36jbdX39JkZfu8W8nQSFzchVbmvSZa8keQm3gAwXB8cs?cluster=devnet |
| claim winnings BTC above $47,342 in 5 min? (YES won) | `2QPSw1k5dL4as52m94An9EATtqcBwdxjrnnvdP7iN1JtRYZZM1UZSDyZ5vkbDRNjrygSATvjkj3NUKtCeKmrLvqn` | https://explorer.solana.com/tx/2QPSw1k5dL4as52m94An9EATtqcBwdxjrnnvdP7iN1JtRYZZM1UZSDyZ5vkbDRNjrygSATvjkj3NUKtCeKmrLvqn?cluster=devnet |
| resolve SOL above $59.78 in 5 min? (NO won, SOL $59.66 vs $59.78) | `3JzQ75pCd4DJZvcxEWY4aeX6yxVPPvnTe3Ni2QPGzCx54jwGaut3brVxEgwndU4WhWubY5omwmXw36FKWSFa8GQG` | https://explorer.solana.com/tx/3JzQ75pCd4DJZvcxEWY4aeX6yxVPPvnTe3Ni2QPGzCx54jwGaut3brVxEgwndU4WhWubY5omwmXw36FKWSFa8GQG?cluster=devnet |
| claim LP residuals SOL above $59.78 in 5 min? | `5v4TNVHuWfufZRxwxroQvnih7fDSofJnBVofi57sRbT5cJAxyJDK1eG2e8xfdB9GcdN6cK1Cz7WaELBH4FnHFJL3` | https://explorer.solana.com/tx/5v4TNVHuWfufZRxwxroQvnih7fDSofJnBVofi57sRbT5cJAxyJDK1eG2e8xfdB9GcdN6cK1Cz7WaELBH4FnHFJL3?cluster=devnet |
| claim winnings SOL above $59.78 in 5 min? (NO won) | `tXw45kspPEiYJtTSp8npnKJCii91dTzvjYZMrf5xkByQLVYJ4wWETd6mzyr3Bn21GBpzW55dGzijEAxugJ1b1BE` | https://explorer.solana.com/tx/tXw45kspPEiYJtTSp8npnKJCii91dTzvjYZMrf5xkByQLVYJ4wWETd6mzyr3Bn21GBpzW55dGzijEAxugJ1b1BE?cluster=devnet |
| resolve ETH above $1,447.47 in 5 min? (NO won, ETH $1446.98 vs $1447.47) | `2JXfsVZ8Ub2KmVAPLLBgyD4g913bLbFSiAXHfg6jzjoLY6bXMwQjziPhjNJsR5buXcdAAd2LvVnSMWFiQt1FdL82` | https://explorer.solana.com/tx/2JXfsVZ8Ub2KmVAPLLBgyD4g913bLbFSiAXHfg6jzjoLY6bXMwQjziPhjNJsR5buXcdAAd2LvVnSMWFiQt1FdL82?cluster=devnet |
| claim LP residuals ETH above $1,447.47 in 5 min? | `5Dk6fM4RKN5hDrsuGY9BCRSekeR4eZLAKehtxSnz4KEcGi7K5jKw2e2cP6A1MTj9nB5eKcAR8N4jARuCSFAAJHXY` | https://explorer.solana.com/tx/5Dk6fM4RKN5hDrsuGY9BCRSekeR4eZLAKehtxSnz4KEcGi7K5jKw2e2cP6A1MTj9nB5eKcAR8N4jARuCSFAAJHXY?cluster=devnet |
| claim winnings ETH above $1,447.47 in 5 min? (NO won) | `4m2na78Xk8qXRjnSepiwq8YuEjtYAG2umsRzruo4yj4cAXgK2yhF1MnYt6na6dAuyGsjjPhC1iyMgWXGo8LYQX3y` | https://explorer.solana.com/tx/4m2na78Xk8qXRjnSepiwq8YuEjtYAG2umsRzruo4yj4cAXgK2yhF1MnYt6na6dAuyGsjjPhC1iyMgWXGo8LYQX3y?cluster=devnet |

Builder mUSDC: 550.099995 → 700.099994.

## Resolve + claim (keeper local run, 2026-12-08T05:55 UTC)

| Step | Signature | Explorer |
|---|---|---|
| resolve BTC above $47,339 in 5 min? (YES won, BTC $47659 vs $47339) | `5xGVsqZvPrzLerLZYMiXqAC69HUzit4CNMFAsjUbyaURrxqrU5wgn9pqb2AiEhNKzCTv41wdXsM9ozS7jNCQG3ye` | https://explorer.solana.com/tx/5xGVsqZvPrzLerLZYMiXqAC69HUzit4CNMFAsjUbyaURrxqrU5wgn9pqb2AiEhNKzCTv41wdXsM9ozS7jNCQG3ye?cluster=devnet |
| claim LP residuals BTC above $47,339 in 5 min? | `7b2Yfpp448gguSwnjUE1ojAtL4odJC59avFNA3DUr84k5mWWmsoRsNmaExEzH46cwtpt3SQ3HkB6LmckszgrafQ` | https://explorer.solana.com/tx/7b2Yfpp448gguSwnjUE1ojAtL4odJC59avFNA3DUr84k5mWWmsoRsNmaExEzH46cwtpt3SQ3HkB6LmckszgrafQ?cluster=devnet |
| claim winnings BTC above $47,339 in 5 min? (YES won) | `2MKdaxXP4CezuQd2ySN5Jd5KbJ6nCXyCcSAGrKB6KnwgpXT7kFdxjMuUQPMZTEQ9pAkPyCAdg5sKptRAUfaja59z` | https://explorer.solana.com/tx/2MKdaxXP4CezuQd2ySN5Jd5KbJ6nCXyCcSAGrKB6KnwgpXT7kFdxjMuUQPMZTEQ9pAkPyCAdg5sKptRAUfaja59z?cluster=devnet |
| resolve SOL above $59.79 in 5 min? (YES won, SOL $60 vs $59.79) | `4FSFvzR5J7pUMJcG2xwdKWZS1CtnCjL4CJumSG8EUKGkXMEN5cvkT9wNz4cS7PXvKoZnE89Edfq9FKe2r1EtFbrZ` | https://explorer.solana.com/tx/4FSFvzR5J7pUMJcG2xwdKWZS1CtnCjL4CJumSG8EUKGkXMEN5cvkT9wNz4cS7PXvKoZnE89Edfq9FKe2r1EtFbrZ?cluster=devnet |
| claim LP residuals SOL above $59.79 in 5 min? | `5k9MgiY5yZhyZnwHmKRGrfNZEuJmK6MKmYSfF8aJk1FbvCCvsdvmo7ZVLXWihUNNgnCv9MHyp3raxTkSMkVP97nb` | https://explorer.solana.com/tx/5k9MgiY5yZhyZnwHmKRGrfNZEuJmK6MKmYSfF8aJk1FbvCCvsdvmo7ZVLXWihUNNgnCv9MHyp3raxTkSMkVP97nb?cluster=devnet |
| claim winnings SOL above $59.79 in 5 min? (YES won) | `2QpEVa6GLGuiuYet2hkZzAHpBTU12LMvGyQ8JqyJXabLk4HDpqnZSv4PcTrACgLJuiSX75ZFHynhPhXue6THbAoF` | https://explorer.solana.com/tx/2QpEVa6GLGuiuYet2hkZzAHpBTU12LMvGyQ8JqyJXabLk4HDpqnZSv4PcTrACgLJuiSX75ZFHynhPhXue6THbAoF?cluster=devnet |
| resolve ETH above $1,446.05 in 5 min? (YES won, ETH $1452.22 vs $1446.05) | `3qDqVw1n5jbSshCBEPJuhLE7y7jjdpDJjMD4TMykUhNoDCX9qw1i2S4q2WP5LtwMHaSihF83V75kqav4GgwYv5hr` | https://explorer.solana.com/tx/3qDqVw1n5jbSshCBEPJuhLE7y7jjdpDJjMD4TMykUhNoDCX9qw1i2S4q2WP5LtwMHaSihF83V75kqav4GgwYv5hr?cluster=devnet |
| claim LP residuals ETH above $1,446.05 in 5 min? | `3hwcvmjWJK4Gp89Bji2mScj4RYS8MkcKQ7J3hMhkLgga5RoDhPWeL8JeAkRjTrYFXCsp8EhVdnfKWAFYsG9zUKXp` | https://explorer.solana.com/tx/3hwcvmjWJK4Gp89Bji2mScj4RYS8MkcKQ7J3hMhkLgga5RoDhPWeL8JeAkRjTrYFXCsp8EhVdnfKWAFYsG9zUKXp?cluster=devnet |
| claim winnings ETH above $1,446.05 in 5 min? (YES won) | `3NSyLKdWtGRae6dHq2JAVmjWosBCY8AiswFT26GemTL8kXcwKpZTYSxWC4qznUraBqT9p77KPXb2rUx1JoYeqGWg` | https://explorer.solana.com/tx/3NSyLKdWtGRae6dHq2JAVmjWosBCY8AiswFT26GemTL8kXcwKpZTYSxWC4qznUraBqT9p77KPXb2rUx1JoYeqGWg?cluster=devnet |

Builder mUSDC: 550.099994 → 700.099991.

## Resolve + claim (keeper local run, 2026-12-08T06:30 UTC)

| Step | Signature | Explorer |
|---|---|---|
| resolve BTC above $47,491 in 5 min? (YES won, BTC $47585 vs $47491) | `4ZKqNv8rCE1rW65zgUx63p8hosHBWbnQKpnnEdY2vRNDhAjeemTCX6o8paB2mdcRQjPBUCTJpZ6f2nF3NDe2JW3k` | https://explorer.solana.com/tx/4ZKqNv8rCE1rW65zgUx63p8hosHBWbnQKpnnEdY2vRNDhAjeemTCX6o8paB2mdcRQjPBUCTJpZ6f2nF3NDe2JW3k?cluster=devnet |
| claim LP residuals BTC above $47,491 in 5 min? | `2Fo9yz1EkdVgN4vweDK8qzwMFW3o6o3cirMQfBpJJXygLCF5sZ3nwz6TCyJKLEzXJNesCYSMjgys2ywvByRaaDzq` | https://explorer.solana.com/tx/2Fo9yz1EkdVgN4vweDK8qzwMFW3o6o3cirMQfBpJJXygLCF5sZ3nwz6TCyJKLEzXJNesCYSMjgys2ywvByRaaDzq?cluster=devnet |
| claim winnings BTC above $47,491 in 5 min? (YES won) | `nb4ZxY9za7DYLqMqFCSbcaYE9XjTJ6xsfoC2EZeUWriC2RVY6PUH5kPqE1tYT6QZSZXDHCqrXrW2sQkmbp9AJ4o` | https://explorer.solana.com/tx/nb4ZxY9za7DYLqMqFCSbcaYE9XjTJ6xsfoC2EZeUWriC2RVY6PUH5kPqE1tYT6QZSZXDHCqrXrW2sQkmbp9AJ4o?cluster=devnet |
| resolve SOL above $59.82 in 5 min? (YES won, SOL $59.96 vs $59.82) | `FrervT8uSgzyQs7xvVEUjnBELfQCLzWuX8Si7dCa7ifFNjqY3yyx2PxF7wf2LBBrg6t1po1a6ExsTqEDi8ZqH3t` | https://explorer.solana.com/tx/FrervT8uSgzyQs7xvVEUjnBELfQCLzWuX8Si7dCa7ifFNjqY3yyx2PxF7wf2LBBrg6t1po1a6ExsTqEDi8ZqH3t?cluster=devnet |
| claim LP residuals SOL above $59.82 in 5 min? | `3M5ipVQjseBr5xCcgZgRVVoDGTSp3zMDrJn2Rksyk8pH7y8MVZPaqKHkeinS4v3Ezpjij89ki4yDzxy7eRZ3s4rM` | https://explorer.solana.com/tx/3M5ipVQjseBr5xCcgZgRVVoDGTSp3zMDrJn2Rksyk8pH7y8MVZPaqKHkeinS4v3Ezpjij89ki4yDzxy7eRZ3s4rM?cluster=devnet |
| claim winnings SOL above $59.82 in 5 min? (YES won) | `3FWeWpZWwvZzX2Bi6rDbf71DWq319tLJBAG11LQeUmKwK1yaA9fXMPN4XNBfh7fhgHwjPdwjTjBeDhdZYXdfjTXX` | https://explorer.solana.com/tx/3FWeWpZWwvZzX2Bi6rDbf71DWq319tLJBAG11LQeUmKwK1yaA9fXMPN4XNBfh7fhgHwjPdwjTjBeDhdZYXdfjTXX?cluster=devnet |
| resolve ETH above $1,448.85 in 5 min? (YES won, ETH $1452.42 vs $1448.85) | `2Kxg6wwRmk6ViPrSE7MX4RGon8m6QP6jfB5dSEFvfNjkBJ4W5jh3aqiyafE3svfxaiEQThHA9S7CET1H8yzHf2DP` | https://explorer.solana.com/tx/2Kxg6wwRmk6ViPrSE7MX4RGon8m6QP6jfB5dSEFvfNjkBJ4W5jh3aqiyafE3svfxaiEQThHA9S7CET1H8yzHf2DP?cluster=devnet |
| claim LP residuals ETH above $1,448.85 in 5 min? | `5LFM3dHwXs7doAUkTEPyS4WZHWwHak1LDbcgGhsaRMqUuVkox3Gzv1hKBC1NbhqA7UjPE99TjYvFLa12vPeuNPrk` | https://explorer.solana.com/tx/5LFM3dHwXs7doAUkTEPyS4WZHWwHak1LDbcgGhsaRMqUuVkox3Gzv1hKBC1NbhqA7UjPE99TjYvFLa12vPeuNPrk?cluster=devnet |
| claim winnings ETH above $1,448.85 in 5 min? (YES won) | `3ahCwPWRoLDM5rvK8uwgq9QrkchGiPiVvcXmfj2PmnRh6Mw3VuGx9V6dvTS6W7J8TX7hcnRbHvjrNdXF2Bj1Dt48` | https://explorer.solana.com/tx/3ahCwPWRoLDM5rvK8uwgq9QrkchGiPiVvcXmfj2PmnRh6Mw3VuGx9V6dvTS6W7J8TX7hcnRbHvjrNdXF2Bj1Dt48?cluster=devnet |

Builder mUSDC: 550.099991 → 700.099988.

## Create page test market (2026-12-08T06:33 UTC)

One real 1-hour market created through the same instruction path the /create page uses (ix.initializeMarket + ix.depositLiquidity, CU.HEAVY, sendRawTransaction + HTTP polling), via scripts/create-test-market.cjs. BTC, strike = live CoinGecko price at creation, 50 mUSDC liquidity. Stays live for the coordinator's browser check (ends 2026-12-08T07:34 UTC / 08:34 WAT).

| Step | Signature | Explorer |
|---|---|---|
| create BTC above $47,608 in 1 hour? (PDA F6v6ReYLcjkiFmRGZZGeToJEjZ1enxE7XR6rKxS1b19c) | `LmLSor6XxWc854P9AwAHEk7CMovKqEUE4aAn5bwA34UfCwTeKingvvxvgG4gSnz6VNnayyRyBRixwA82tLe2GQS` | https://explorer.solana.com/tx/LmLSor6XxWc854P9AwAHEk7CMovKqEUE4aAn5bwA34UfCwTeKingvvxvgG4gSnz6VNnayyRyBRixwA82tLe2GQS?cluster=devnet |

Builder mUSDC: 700.099988 → 650.099988 (50 mUSDC liquidity locked in the new market).

## HTTP-only send path, live test (2026-12-08T08:22 UTC)

The /create page showed a false "Transaction was not confirmed in 30 seconds" error for a creation that had landed and finalized, because the SDK's send.* confirms over a websocket that is broken from the browsers and VMs this app runs in. The fix (lib/pm-amm/client.ts) keeps the SDK's exact instruction layout and replaces only the send + confirm step: the wallet signs, sendRawTransaction sends over HTTP, getTransaction polling confirms finalization. Tested live with the builder wallet through the new code path itself (compiled client.ts, same functions the page calls): one 5-min market created + 5 mUSDC YES bought, both finalized in ~7 seconds total. The market expires 2026-12-08T08:27:51Z / 09:27:51 WAT; resolve + claim after expiry via the local keeper run.

| Step | Signature | Explorer |
|---|---|---|
| create BTC above $47,559 in 5 min? (PDA 9PSHz2X6JhENDKUiGTAyKZ3w4Lcdm2HZTV5DJzG68e5w) | `4D5zUXS6d4NqhL89dGnHRHQ3Z58BKb7i3sq83vidH7Q7RH9QMxFYnhhCvq2h5RLCdfgxzyc7YevABu1z3JRyYEMN` | https://explorer.solana.com/tx/4D5zUXS6d4NqhL89dGnHRHQ3Z58BKb7i3sq83vidH7Q7RH9QMxFYnhhCvq2h5RLCdfgxzyc7YevABu1z3JRyYEMN?cluster=devnet |
| buy 5 mUSDC YES on the same market (quoted ~9.511694 YES, balance 9.51082 YES) | `41fAcYvhwJ7pcApeiC5hqQHgg3PQWuFqvwBPogbUmouPmSTV9Z2X4BXJjXEnQEHmsWWhZUhNj5qeDZjFr2W6Etp1` | https://explorer.solana.com/tx/41fAcYvhwJ7pcApeiC5hqQHgg3PQWuFqvwBPogbUmouPmSTV9Z2X4BXJjXEnQEHmsWWhZUhNj5qeDZjFr2W6Etp1?cluster=devnet |

Create slot 530761008, buy slot 530761020, both err=null. Builder mUSDC: 550.099988 → 495.149988 (50 liquidity locked + 5 bought YES, minus 0.05 creator share of the swap fee).

## Resolve + claim (keeper local run, 2026-12-08T08:29 UTC)

| Step | Signature | Explorer |
|---|---|---|
| resolve BTC above $47,608 in 1 hour? (NO won, BTC $47453 vs $47608) | `3CtXYuuK8j7fyVGnfLd673tdnZCQGZ9PNyXrKYpffPLfMPQ2XAvxYFt1iUfeDsqNTF6VnyG1E2WUx83qChVYfAq3` | https://explorer.solana.com/tx/3CtXYuuK8j7fyVGnfLd673tdnZCQGZ9PNyXrKYpffPLfMPQ2XAvxYFt1iUfeDsqNTF6VnyG1E2WUx83qChVYfAq3?cluster=devnet |
| claim LP residuals BTC above $47,608 in 1 hour? | `KgR8tgLQA5QWUR2mKsM2QMfhKmqytYr7opymsnS1GePccwfsMaJi4w7CLfR3ujLRd49i8c9pe6PdSKrxvdStu57` | https://explorer.solana.com/tx/KgR8tgLQA5QWUR2mKsM2QMfhKmqytYr7opymsnS1GePccwfsMaJi4w7CLfR3ujLRd49i8c9pe6PdSKrxvdStu57?cluster=devnet |
| claim winnings BTC above $47,608 in 1 hour? (NO won) | `9CEibNjkQADNUN96MZx5cQtnBNBXZkmq9igSPTRb3mHpsjz5VdhWfmbf5HBHSa6jnMFzVpQ2uYBRZyiUnZPAcoi` | https://explorer.solana.com/tx/9CEibNjkQADNUN96MZx5cQtnBNBXZkmq9igSPTRb3mHpsjz5VdhWfmbf5HBHSa6jnMFzVpQ2uYBRZyiUnZPAcoi?cluster=devnet |
| resolve BTC above $47,559 in 5 min? (NO won, BTC $47453 vs $47559) | `2gBoEBaAcsQ9eBakjR4jbaqRqQHz9QFYpDyhziDEPQP3UGiBRZREbL3gschEBzuqQbhmcTd9azx6bV8GP5Ab9UQB` | https://explorer.solana.com/tx/2gBoEBaAcsQ9eBakjR4jbaqRqQHz9QFYpDyhziDEPQP3UGiBRZREbL3gschEBzuqQbhmcTd9azx6bV8GP5Ab9UQB?cluster=devnet |
| claim LP residuals BTC above $47,559 in 5 min? | `5u1E5qTEbiJFwso6xdDNWS6NsYFy5BQwN7whxTeTnhXnT8dgXvVWxxsKD1nF6FFZjn2EoBhvaLwWZMyDRNLQQU5o` | https://explorer.solana.com/tx/5u1E5qTEbiJFwso6xdDNWS6NsYFy5BQwN7whxTeTnhXnT8dgXvVWxxsKD1nF6FFZjn2EoBhvaLwWZMyDRNLQQU5o?cluster=devnet |
| claim winnings BTC above $47,559 in 5 min? (NO won) | `MzVjmSFqTgyCwjgbAbzPDWdo4vjMyrqrzbhpog34vJwtz2keKju94HYL4Hs5aNbfE4mZMiaXCn4rJTnxYaVU3yy` | https://explorer.solana.com/tx/MzVjmSFqTgyCwjgbAbzPDWdo4vjMyrqrzbhpog34vJwtz2keKju94HYL4Hs5aNbfE4mZMiaXCn4rJTnxYaVU3yy?cluster=devnet |

Builder mUSDC: 495.149988 → 600.049987.

## Mini faucet + traction page (preview branch, 2026-12-08)

The pm-AMM faucet hit its daily cap again ~08:59 WAT (clears ~19:52 WAT), so Pulse runs its own mini faucet from the builder reserve: POST /api/faucet drips 12 mUSDC + 0.05 SOL per wallet per day, signed claim, daily limit checked onchain (claimant history scanned for a builder drip in the last 24h), reserve guard. PULSE_KEEPER_KEYPAIR set in Vercel (sensitive, production + preview), which also arms the production keeper. The traction page (/traction, GET /api/traction) counts real onchain numbers from the activity feed + manifest + builder transfer history.

| Step | Signature | Explorer |
|---|---|---|
| faucet claim, fresh wallet 8Lgngjm3z2hQd1rNaobqGm5VLhsB1qtb5prTe2m3SdUA (local proof, 12 mUSDC + 0.05 SOL) | `3aSdziBmiJUE6p6skqhU3hxAY8PtXCZoZY7U3JjyNZwh9d9AaucprBH3aPLMjqStWNbUKca59xb3XFVKHXCDMWtc` | https://explorer.solana.com/tx/3aSdziBmiJUE6p6skqhU3hxAY8PtXCZoZY7U3JjyNZwh9d9AaucprBH3aPLMjqStWNbUKca59xb3XFVKHXCDMWtc?cluster=devnet |
| faucet claim, fresh wallet 5BtNqQgyoMAXap9q3Q5hpvNN8DfMd4fN14pmvZrbih2Z (preview proof, 12 mUSDC + 0.05 SOL) | `4uxPawah6X5BQrdySN5rXp5WHNR9JEK7xrcC5iZuTiJG9maF1XEesX7rwEPcGVs5VVuqedYfehd3ZzL5RG7tGgeb` | https://explorer.solana.com/tx/4uxPawah6X5BQrdySN5rXp5WHNR9JEK7xrcC5iZuTiJG9maF1XEesX7rwEPcGVs5VVuqedYfehd3ZzL5RG7tGgeb?cluster=devnet |
| faucet claim, fresh wallet Hnwuzp2iVw6ZgBFgbrfcFpJiitCFn3Xxy7K8bnyzGqZa (final preview deployment, 12 mUSDC + 0.05 SOL) | `3w871Bcj7Jopvmzhnk3evEu8qXuvidRuJzAaJDE2G2J7ovyPR6i3ijxr11AQGw3UqrxgJW7yytbzUQuBHQhEn8Bu` | https://explorer.solana.com/tx/3w871Bcj7Jopvmzhnk3evEu8qXuvidRuJzAaJDE2G2J7ovyPR6i3ijxr11AQGw3UqrxgJW7yytbzUQuBHQhEn8Bu?cluster=devnet |

All three err=null. The third claim's slot is 530773052; wallet balances verified 0.05 SOL + 12 mUSDC; a second claim the same day was refused with 409 already-claimed (next claim opens 2026-12-09T09:10:42Z). Traction numbers at 2026-12-08 ~10:12 WAT (GET /api/traction on the preview): markets created 29, bets placed 3, volume 14.95 mUSDC, unique wallets 4, faucet claims 3 (3 claimants), markets resolved 22. Builder reserve after the third claim: ~564 mUSDC, ~1.21 SOL.

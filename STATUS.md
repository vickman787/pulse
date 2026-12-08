# Pulse — build status (STEP 4: homepage 53-bit fix)

**Updated:** 2026-12-07 ~16:30 WAT · **Deadline:** Tue Dec 8, 2026 10pm WAT

## Helius RPC — CLAIMED + VERIFIED 2026-12-07 ~16:30 WAT (upgrade pending)

- Free Helius account: project Stagrapid, Free 1M credits/mo, signup cozyfabulous@gmail.com (GitHub OAuth first failed "Authentication failed" — GitHub email was private; user fixed it on his PC Chrome and logged in there).
- API key verified live: devnet `getHealth` → ok, `getVersion` solana-core 4.5.0-rc.1. Builder wallet still 0 SOL (no manual drip yet).
- **Brady (@bradyowen) replied on Telegram 16:32 WAT** (message read, double checkmarks): he did not upgrade it himself — he gave **coupon code `PAPMH26-F2X7Z0D8`** to apply at checkout when upgrading from the Helius dashboard. **User applied it ~17:02 WAT — Helius is now on the Developer plan, 10M credits/mo.** Key re-verified live after the upgrade: devnet `getHealth` → ok in ~1s.
- Code now reads `NEXT_PUBLIC_SOLANA_RPC_URL` (lib/pm-amm/constants.ts, lib/pm-amm/burner.ts, scripts/seed-markets.cjs; falls back to public devnet RPC when unset). `tsc` 0 errors, `npm run build` PASS. **Pushed to GitHub 2026-12-07 ~16:35 WAT, commit `19000178`** (blob check clean, 4 paths).
- **Custom domain 2026-12-07 ~17:17 WAT:** `pulse.verdiktlabs.site` added to the Vercel pulse project (Production, Valid Configuration, DNS already configured — no record needed), live 200, Pulse loads there. **Helius LIVE in the build 2026-12-07 ~17:22 WAT:** after the user saved `NEXT_PUBLIC_SOLANA_RPC_URL` in Vercel and redeployed, the deployed JS contains the Helius RPC URL (`helius-rpc` in 2 chunks) — Pulse now runs on Helius. Helius Allowed domains: bare `pulse.verdiktlabs.site` added by the user.
- **Favicon 2026-12-07 ~17:22 WAT:** the app had only the default Next.js favicon (local `app/favicon.ico`, never pushed — binary, snapshot is UTF-8-only). Added `app/icon.svg` instead: lime `#a3e635` rounded square with a black pulse line, matching the header mark. Build shows the `/icon.svg` route; the default `favicon.ico` was removed locally (never existed on GitHub). **User 17:25 WAT: the favicon still differs from the in-site logo (header mark is the ◉ target dot, not a pulse line) — fixed 17:26 WAT: `app/icon.svg` now the lime square + black ring-and-dot ◉, pushed commit `0c658800` follow-up (see below). Note: `/favicon.ico` returns Next 404; the icon is served via `/icon.svg`.**
- **Wallet connect 17:38 WAT (user's idea, approved):** add real Solana wallet connect (Phantom/Solflare) alongside the burner flow, so users can trade from their own funded devnet wallet. **Built + verified locally 17:45 WAT (tsc 0, build PASS), pushed commit `45c9fbbb` 17:47 WAT, live — "Connect Wallet" confirmed in the deployed homepage HTML.** **User's devnet wallet checked 17:52 WAT — `3vu98ym4AjsDwJRjTe6Bz4Shwecv3ViBp8ayAhCJQge1`: 26.43 SOL, 0 mUSDC (no mUSDC token account at all).** So connect-wallet alone does NOT unblock his trading yet — he still needs mUSDC, which only comes from the pm-AMM faucet (capped until ~19:09 WAT) or a manual drip. Once the faucet clears, either the burner or his connected wallet can be funded. **User 17:54 WAT: "one is ok" — header now shows ONLY Connect Wallet (burner chip removed from the header; burner stays as the silent trade fallback inside useActiveWallet, no visible spinner/error).**
- **Blank black page (user screenshot, PC Chrome ~17:52 WAT):** live-browser check 17:52–17:56 WAT could NOT reproduce — same deployment renders fully, markets 1,558–1,560 live, Vercel deployment `45c9fbb` READY, 6h error rate 0%. No console transcript obtainable from the cloud browser (DevTools wouldn't open there). Most likely local to his Chrome: stale cached chunk after the redeploy, or a wallet extension clashing with the adapter autoConnect. Fix on his side: hard refresh (Ctrl+Shift+R). His own Android screenshot 17:57 WAT shows the site rendering fine.
- **Markets "Failed to fetch" on user's phone 18:03 WAT (empty list, red banner with the NEW copy):** Helius server-side calls now 403 consistently (domain lock blocks no-Origin calls — expected). Cloud browser 18:03–18:07 WAT loaded markets fine (1,540–1,543 live, no red banner), so the failure is intermittent / network-specific, not a dead endpoint. Root fragility: the app had ONE RPC endpoint (Helius) and a rejected call blanked the whole list. **Fixed (pushed, see below):** `rpcFetch` in `lib/pm-amm/client.ts` — Helius first, public devnet RPC fallback on any failure; **verified live in Node with a deliberately invalid Helius key: getVersion + getSlot both succeed via fallback.** First-load failure now retries after 3s (up to 4x) instead of waiting for the next 20s poll. **Refresh stays 20s (10s idea REVERTED, never pushed):** each poll downloads ~8 MB of markets; polling faster fails MORE on mobile, not less. Countdowns already tick every second locally, so the page feels live between polls. **DEVNET ONLY badge:** removing the burner chip also removed the badge (it lived in BurnerWallet.tsx) — restored as a standalone badge in the header.
- **Crash fix CONFIRMED on the phone browser 18:30–18:31 WAT:** markets load — 1,601 live, 60 cards + "Show more (1541 more live markets)", no red banner, no amber note, header only Connect Wallet. The skeleton-only state is fixed. **BUT user 18:34 WAT: "Doesn't work here" — fresh tab on his own Chrome still fails.** His read: it worked on the public RPC when first built, so Helius is the suspect — either Helius is slow from his phone, or the domain restriction is the problem. **User 18:41 WAT: "Haven't removed the key and the site load very fast"** — the RPC flip fixed it. Public devnet RPC primary + Helius fallback loads fast on his phone. The domain restriction was NOT the problem and stays in place (key stays locked to the domain). **User 18:41 WAT: "Maybe you didn't configure it well" — fair challenge, and he was half right:** the Helius key/URL/domain were proven correct (cloud browsers loaded markets through Helius), but the wallet-adapter connection was still going straight to Helius with no timeout or fallback — I had flipped the market list and the burner but missed the adapter. Fixed: SolanaWalletProvider now uses the same rpcFetch transport (public first, Helius fallback, 15s timeout).
- **LIVE TRADE PROVEN 2026-12-07 ~19:35 WAT:** faucet cleared ~19:07; claimed manually (the retry loop had died AGAIN — VM replacements kill background processes; claim to builder wallet, sig `4DXV18qA2KEZieY5dZ34Sgx733Cp6brF835ss2ZLot4wMEMWpbVdRUG6X24GUSe6nWkTdJ67kgbu81LUwWE7mevu`, 1000 mUSDC + 0.2 SOL). Verifier wallet also claimed (`VUDDEvkPHSvhgAh7c366UgL8f2tZtTupEM2E9v7ha9ubEoTgpG9NTtxNnG4pGt6j7Z1JCL4jQF8j1CQcU8BbcoX`). **createMarket FINALIZED** (sig `39nBCmvSKNdsFqtwdErHbHjZ41pQoH9WZp3NhyuEUrQsTwPZ3LQXLtXDY9QRANzvnh3tELtwgjjuvwaVqCCo9dUK`, market `EqM7JXQrn7Sj815EHC3K3qPUZERHAErr1j3XberPb1Vo`, "Pulse verify 2026-12-07T18:36", id 230209102368340). **swap usdcToYes FINALIZED** (sig `4ZyR5PDaJT2TfYv6j7H83djCuEA2w6KHG2iiJwBQb2e3ziFGuKbyLnHQCScPWMc7oM3N1ktbEo9hKby3sdsgg2qw`, 5 mUSDC → 9.504849 YES, slot 530555179, err=null). All in `verify/PROOF.md`. Quirks: this VM's websocket to the public devnet RPC is broken (TLS EPROTO), so the SDK's send.* wrappers throw "not confirmed in 30s" even though the tx lands finalized — verify scripts now send via sendRawTransaction + HTTP polling (`verify/swap-verify.cjs`). Also learned: account.name is a 64-byte array (use decodeName), and the swap needs BOTH the YES and NO token accounts created first (user_no AccountNotInitialized otherwise). **8 PULSE MARKETS SEEDED 2026-12-07 ~19:53 WAT (user approved):** all 8 finalized, err=null, manifest in `data/markets.json` — 3x Fri Dec 11 (BTC >$50k #211510010619024, SOL >$65 #257252441105537, ETH >$1.6k #208964199285972), 3x 24h (BTC >$49k #140704366763101, SOL >$64 #51086451675530, ETH >$1,550 #46417202105130), 2x demo (BTC >$48k 10min #90623744866014, SOL >$62 15min #10611530821367). Seed fixes: builder needed 0.1 SOL top-up from the verifier wallet (sig `3fn446uG4mZDVbCrgmXmrVxQaaTyhtXMqbk96tPr19n5rwGvabTXbMMBWL3wc89ujC54bLTUgiD4yaU52j6aShFV`, builder 0.2→0.3 SOL; one market costs ~0.028 SOL), seed script used async getAssociatedTokenAddress (returns a Promise — balance read 0; fixed to Sync), and CU.HEAVY is 1.4M not 400k (combined initialize+deposit exceeds 400k). **Still to do:** sell + resolve + claim cycle (demo markets expire ~20:03/20:08 WAT — keeper needs PULSE_KEEPER_KEYPAIR in Vercel or a local keeper run with the builder keypair), demo video + submit by Dec 8 22:00 WAT.
- **FULL CYCLE PROVEN 2026-12-07 ~20:10 WAT:** both demo markets resolved by the keeper (local run, CoinGecko prices — Hermes 401s from this VM): BTC demo NO won (BTC $47,523 ≤ $48,000, resolve sig `kHJHCJHEpsraspLGY5T5U3u2FQ1gMM1Wk8XSRqir6KhNQPsReyCmaK14FJE6BgegoC37MH1e5qy4pKHEexeJ3tQ`, slot 530562520, winningSide=2), SOL demo NO won (SOL $59.72 ≤ $62, resolve sig `5Tka4hRaM5rxkAwQH9nFqjaBoAuatsTh3KBFxXr4fCvrDzKMXVd3DStPLszX251tLrZ3raawabUPJGdZ3RJ4WXGE`, slot 530562541). LP residual claims finalized (BTC `4R5sc8q5p1hheJJMPqoQqcj6MGf2FG9iXhMqNFkaxZ7nSpdTkRaThKVHWTdozakMeUn2gcEp4D9bqTKGUnQSwkX9`, SOL `6Eg38wnebRp6RztEc7Sdn7CmRvJ7fGqs4J3KYy1uJJvokBXQpTuBRDs5RnMNhW7QhNkk231KWhgpQHwLpSqEUs5`) — they pay out as YES+NO tokens (~50 each), so they need the YES/NO token accounts created first (same AccountNotInitialized trap). Winnings claims finalized (BTC `5J3vJrTwENLeWhdnMKNFJzQ9KxjsdQCHiQCSRHx9c569GLWNs2nzJQGAdsQ2VV111v5S3GbueruxvABt1mZmpNm3`, SOL `3j4ekWu7MEzisFMVkc1A9fFix6Gbb2n1D7WGmpNEQiWnA1f42VLTJeBMryhPiPJ4Kten1Tvg3uMXxAVwpE3bGLT2`) — builder mUSDC 600 → 700 (+100 = 50 per demo). Full cycle — faucet → create → buy → resolve → claim — is now proven on devnet. **Homepage fix:** the phone check 20:03–20:07 WAT found only 1 of 8 seeded markets in the first 120 cards (our markets are buried among ~1,700 live ones by sort order; all 8 confirmed onchain). Added a pinned "Pulse markets" section (authority == builder pubkey, `BUILDER_PUBKEY` in constants.ts) showing our 6 live + the 2 resolved demos under "Resolved by the keeper". **Still to do:** demo video + submit by Dec 8 22:00 WAT. Keeper in production still needs PULSE_KEEPER_KEYPAIR in Vercel (currently only the local run works). **SELL PROVEN 2026-12-07 ~20:27 WAT:** sold the verifier's 9.504849 YES back on the "Pulse verify" market (yesToUsdc, app's own quoteSwap/minOutput quote ~4.657 mUSDC) → **4.704171 mUSDC**, sig `2BG6FtPasGFc7gnyW9mVPyVrqbLBdTe7EHvt2ginDKWnfGzyvtVTytN9JqKvA7Z4uaHxXxuFWEJ1zteyonfdUcjc`, slot 530565872, err=null, YES now 0. Buy AND sell both proven live now; the whole cycle (faucet → create → buy → sell → resolve → claim) is proven.
- **BLINKS + PYTH CHART 2026-12-08 ~05:15 WAT (preview branch `preview/blinks-pyth-chart`, NOT main):** user approved both. Blinks: `GET/POST /api/actions/market/[id]` (ActionGetResponse with locked-logo icon, Buy YES/NO linked actions, amount param default 5 mUSDC; POST returns an unsigned devnet VersionedTransaction built exactly like the SDK's send.swap: CU 1.4M + missing-ATA creates + ix.swap, quote via quoteSwap/minOutput) + `public/actions.json` (`/market/*` → `/api/actions/market/*`) + CORS on /actions.json via next.config.ts headers + a "Share as a Blink" dial.to link on the detail page. **Blink swap PROVEN onchain** with a fresh burner (faucet gave 0 mUSDC SOL, reserve empty, so 0.03 devnet SOL pre-funded from the builder wallet): 5 mUSDC → 8.97181 YES, sig `4cMyCAVZcXtmqBrs42aNNtXVimiceqaD7YYw5EC5uga4Tqp5m6eDtm7tS2SHViZu8ZGyhexm2TwWd9jyjTsa2LBS`, slot 530698475, err=null. Pyth chart: `GET /api/price-history` (manifest by PDA, else name regex; Pyth Benchmarks history 404s + Hermes 401s from this VM, so history + live are CoinGecko in practice, labelled honestly in the UI; route tries Pyth first) + hand-rolled SVG `PriceChart` on the detail page (target dashed line, current-price dot, above/below state). tsc 0, build PASS, local prod smoke 200s. Still owed: preview deploy check + dial.to unfurl test + visual chart check (needs a browser), then user approval before any main merge.
- **5 MINUTE MARKETS 2026-12-08 ~06:50 WAT (preview branch, commit `accc138e`, NOT main):** user approved after watching a BTC market video. `UpOrDownCard` (live mm:ss countdown ticking every second, compact `PriceChart` with the strike line and Up/Down state line, Up/Down split bar, one-tap Buy Up / Buy Down for 5 mUSDC reusing `useActiveWallet` + `buyOutcome`, MarketAccount fetched lazily on trade tap) + a pinned "5 Minute Markets" section on the homepage (builder markets whose name matches `in 5 min?`, excluded from the general Pulse markets list so they do not show twice) + `scripts/seed-5min.cjs`. **Program quirk found live:** the pm-AMM floor is 5 min, but it is enforced against the on-chain clock at execution time, so an end_ts of exactly local-now + 300 fails with `InvalidDuration` (6012); the seed script adds a 15s execution buffer, so the markets last ~5m15s and the countdown starts at ~05:15. The price-history condition regex now allows decimal strikes (SOL $59.52, ETH $1,441.77). **Seeded 3 markets 2026-12-08 ~06:49 WAT:** BTC above $47,150 (`ALweWWDVj9UN7SaTqZfwPRfY5X2cbErpjxxtxrgEh87v`, sig `3j48Qxjhpf7eWJVTNoBjUJB8TZsGSV36KUzxWGckt73668squ953DqJDtawni2FiG9VKhRo2qfmmsgv2Gep3UqSf`, slot 530707612), SOL above $59.52 (`5Qt4aMibV31SMiaMQ48jz12QxTRbC4U7PW53tVsRETpu`, sig `2MC4K1pMxVLfB2AEdKoambSJV8Nx3TppXE4LjpyY5Vx7a5L4yat8ZjkRsvy1wGHDcynZYNYzyJ6HEfMePVgA3xzf`, slot 530707640), ETH above $1,441.77 (`H3yTEbnZ7qc8wbnhX46AdAtC7n8cGjPRvdQpHY8MKFA7`, sig `MobBUKteyyBNe2z7Xw4fdoQJd3EeKJy1CLa36C6gdB8X61mKurZEXukwLeq3fCXE9HTHpynhvg9XDKR3CbBbLVN`, slot 530707667), all err=null, manifest now 11 markets. Resolve + claim after expiry via `node verify/resolve-demos.cjs`. **5-min loop PROVEN 2026-12-08 ~06:56 WAT:** BTC $47,230 > $47,150 → YES (Up) won (resolve `hHur7QwgBKkc7ph5sWJJT4yMfMSAunhibNAtvJdt3BUsaE194mPFfWMDabmUC523nn3ty87DHVXJqootGakCSn8`, slot 530709415), SOL $59.52 <= $59.52 → NO (Down) won on an exact tie at the strike (resolve `3oxNvD8AFuKZyY4XKPbDqmBcX5QqCXnGsfZNa7Yvr226j4HYLNpNeMnR2RBHRe8NCfWW5U1piappnn5SgnzB4Jvp`, slot 530709479), ETH $1,443.46 > $1,441.77 → YES (Up) won (resolve `4dRN7rGn3cfZZFvafjMAFFqwGWzuhJVGYjRdfrDcPEWLMNZr22nLU6r2yaR31dGMBRMVQkHSa8Ev2KzBx7QEpNRa`, slot 530709541), all err=null; LP + winnings claims all finalized (9 sigs in PROOF.md), builder mUSDC 550.1 → 700.1 (+150, the full 50 per market back). NO auto-rolling ladder: each 5-min market costs ~0.03 SOL and locks 50 mUSDC, so continuous rolling would drain the builder wallet; a fresh batch is a deliberate re-seed. Still owed: browser visual check of the countdown ticking + card (needs a browser), then user approval before any main merge.
- **5-MIN DEFECT FIX 2026-12-08 ~06:09 WAT (preview branch, commit `f0ad6a93`, NOT main):** a browser check on the stale 4441c7f8 deployment (pre-5-min-feature) found the 5-min markets as plain rows with "4m 29s left" ticking every 20s and no "5 Minute Markets" heading. Root cause, both halves: the homepage cards (`UpOrDownCard`) already ticked per-second in mm:ss and the pinned section already existed in `app/page.tsx` (both pushed in `accc138e`), but the **detail page** still rendered `formatTimeLeft(view.secondsLeft)` ("4m 29s left") from the 20s poll. Fix: detail page now ticks every second from a local 1s interval, shows mm:ss under an hour and the day/hour wording above that, and shows "ended" the second the clock hits zero. tsc 0, build PASS, blob check clean (remote page.tsx identical at head and sync base). Deployed on the branch URL; the served detail-page JS chunk contains the 1s interval and the mm:ss formatter verbatim. MarketCard left alone: 5-min markets never render there. **Batch 2 (BTC $47,294, SOL $59.67, ETH $1,444.47) resolved + claimed 2026-12-08 ~06:10 WAT:** all three NO won (BTC $47,209, SOL $59.58, ETH $1,443.31), 9 sigs in PROOF.md, builder mUSDC 550.1 → 700.1 (+150). **Fresh batch 3 seeded ~06:10 WAT:** BTC above $47,228 (`7YQXoRJUA4WJRxMRU941Zren7mBGHYrvHvg6dWeFji9P`, sig `443a46P64zKQgtRHb9yN77Q4S1bwo14CyDchorofyyU3tETjmS7Nd795xNyGeWaus9jrUBDWMwmAL69w8hfb2GiZ`, slot 530713079), SOL above $59.64 (`H8kkbyHmsg3gE998b9hpinXo8bL6XT24QvTTC3bGQfiX`, sig `5LYcV2EQRsxPgisMhrdGL9uwXbNr4jgTG4s7wac4SQanJys9eYCv6zro3mFeup6j5UEsSf2c7L3kxiZeMtbnVqPM`, slot 530713106), ETH above $1,443.24 (`4mbHuBvv3QEHzFTTNsUfzGdmpuEonZrdRUqfHKEFJwG6`, sig `3SD97xmXWtr24DAU2NyoerC97iiqkJUYbuwLPCB6vyVFcVahqPp6cXKetQGHDdu2i1HEmDoKFdUXAPFc1d264i99`, slot 530713132), all err=null, manifest now 17 markets, expires ~06:15:30 WAT. Still owed: browser visual check of the per-second mm:ss countdown + heading while a batch is live (needs a browser; this subagent has none — parent to run it, re-seed with `node scripts/seed-5min.cjs` if the batch has expired), then user approval before any main merge.
- **5-MIN DETAIL-PAGE CHART DEFECT 2026-12-08 ~06:28 WAT (preview branch, commit pending, NOT main):** a browser check found the detail page shows NO price chart at all for a 5-minute market (no chart element anywhere on the page), while the homepage UpOrDownCard renders the same market's chart fine. Root cause, proven live: the /api/price-history route 502s under parallel load (3 of 4 parallel calls 502d from the branch preview, CoinGecko rate limit from shared Vercel egress IPs), and PriceChart gave up permanently after one failed first load (failed=true, return null, and the 60s poll only moved the dot, never reloaded data). Fix in `components/PriceChart.tsx`: the loader now retries every 5s until data arrives (the skeleton stays visible while retrying), then polls every 60s; only a 404 (the market has no price condition) is permanent. tsc 0, build PASS. **Batch 4 resolved + claimed 2026-12-08 ~06:27 WAT:** BTC $47,353 > $47,342, YES won (resolve `5RcHMPzN…`, LP `62MPm4cS…`, winnings `2QPSw1k5…`), SOL $59.66 <= $59.78, NO won (resolve `3JzQ75pC…`, LP `5v4TNVHu…`, winnings `tXw45ksp…`), ETH $1,446.98 <= $1,447.47, NO won (resolve `2JXfsVZ8…`, LP `5Dk6fM4R…`, winnings `4m2na78X…`), all err=null, 9 sigs in PROOF.md, builder mUSDC 550.1 → 700.1 (+150). Also fixed the resolve script's hardcoded "(NO won)" winnings label (BTC batch 4 was YES) and the same mislabel in PROOF.md. Still owed: push the fix to the branch preview, re-seed batch 5, browser check of the detail-page chart + countdown while live, resolve + claim batch 5 after expiry, then user approval before any main merge.
- **BATCH 5 SEEDED 2026-12-08 ~06:33 WAT (preview branch):** BTC above $47,339 (`7tJUHfNgMjCywW8U9TyXLPaFcBkQqGARRipZscq4XnH`, sig `2EiztWRn…`, slot 530722303), SOL above $59.79 (`4c4edt3w2jB1Exkw2yVAPwq3kPhCU968ZS5p3RZnKz1R`, sig `2RYNF2oS…`, slot 530722331), ETH above $1,446.05 (`bzuXjpCmuiVfjLYKZ3cPnEFmTjXZKhi69SMFzzyqVZi`, sig `5GbjA2zz…`, slot 530722357), all err=null, manifest now 23 markets, builder 1.684 SOL / 700.1 mUSDC before seeding, expires ~06:38 WAT. The chart fix (commit `c1521fe6`) is live on the branch preview, verified in the served JS chunk. Still owed: browser check of the detail-page chart + countdown while batch 5 is live, resolve + claim batch 5 after expiry, then user approval before any main merge.
- **HOMEPAGE ORDER + ONE RESOLVED 2026-12-08 ~07:15 WAT (preview branch, NOT main):** user review: "make pulse market to be first" and "I see 2 type of resolved". Fix in `app/page.tsx`: Pulse markets is now the first section after the hero/ticker, 5 Minute Markets second, then the general Live markets list. The two resolved presentations were (1) a "Resolved" sub-group of UpOrDownCards under 5 Minute Markets (pill badge "RESOLVED · UP/DOWN WON") and (2) a "Resolved" sub-group of MarketCard rows under Pulse markets plus a separate "Ended & resolved" list for other markets (neutral dot + "Resolved · Yes/No"). Now there is one Resolved section at the bottom: every ended market, Pulse's own first (demos + 5-min batches), then the rest, all as MarketCard rows with the one badge. Capped at 20 shown with "Show more" loading 20 more at a time (the full resolved list is 12,000+). tsc 0, build PASS. Still owed: browser check of the order + single Resolved section on the branch preview, then user approval before any main merge.
- **BATCH 6 RESOLVED + CLAIMED 2026-12-08 ~07:31 WAT:** BTC $47,585 > $47,491 → YES won (resolve `4ZKqNv8r…`, LP `2Fo9yz1E…`, winnings `nb4ZxY9z…`), SOL $59.96 > $59.82 → YES won (resolve `FrervT8u…`, LP `3M5ipVQj…`, winnings `3FWeWpZW…`), ETH $1,452.42 > $1,448.85 → YES won (resolve `2Kxg6wwR…`, LP `5LFM3dHw…`, winnings `3ahCwPWR…`), all err=null, 9 sigs in PROOF.md, builder mUSDC 550.1 → 700.1 (+150).
- **CREATE + ACTIVITY PAGES 2026-12-08 ~07:30 WAT (preview branch, NOT main):** user approved both as separate menu items like Markets and How it works. **Create (`/create`):** form (asset BTC/SOL/ETH, target prefilled from live CoinGecko price, duration 5 min / 1 hour / 24 hours, liquidity default 50 mUSDC min 10), market name in the existing convention (`ASSET above $TARGET in 5 min?` / `in 1 hour?` / `in 24 hours?`, 64-byte validated), costs shown up front (~0.03 SOL + liquidity) plus the note that only the creator can resolve, submits via the existing `createMarket()` helper with the active wallet (duration + 15s execution buffer). **Creator resolve (`components/CreatorResolve.tsx`, on the detail page):** renders only when the market is expired, unresolved, and the active wallet is the authority; winning side from `/api/price-history` live price vs target (YES iff price > target, tie is NO, same as the keeper). **Activity (`/activity` + `GET /api/activity`):** live feed of real on-chain events on manifest markets only (newest 100 signatures, 20s cache, batches of 4 with pauses — the public devnet RPC 429s under parallel load); classification from fee-payer token-balance deltas + program logs (swap direction/amount, ResolveMarket winning_side, InitializeMarket deposit, ClaimWinnings/ClaimLpResiduals/RedeemPair), trader = fee payer; honest empty/error states, never fake rows. Verified: 89 events at build time (27 create, 20 resolve, 40 claim, 2 swap), including the Blink swap (`4cMyCAVZ…`, 5 mUSDC → YES) and the demo-video trade (`5WQwdMKx…`, 5 mUSDC → YES), newest 3 spot-checked against their txs. **Test market created 2026-12-08 ~07:33 WAT for the browser check:** `BTC above $47,608 in 1 hour?` (`F6v6ReYLcjkiFmRGZZGeToJEjZ1enxE7XR6rKxS1b19c`, create sig `LmLSor6XxWc854P9AwAHEk7CMovKqEUE4aAn5bwA34UfCwTeKingvvxvgG4gSnz6VNnayyRyBRixwA82tLe2GQS`, slot 530733811, err=null, expires ~08:34 WAT, builder mUSDC 700.1 → 650.1). Header nav now has Markets, Create, Activity, How it works (footer carries the same links for narrow screens). tsc 0, build PASS. **Activity RPC fix 2026-12-08 ~08:50 WAT (preview, commits e7cd4e53 → 02ba0992 → 726ce1bc → d089001a):** the feed worked locally but 429'd on every attempt from the Vercel preview (public devnet RPC throttles getSignaturesForAddress/getParsedTransaction from shared egress IPs; Vercel runtime logs proved it, 231 web3.js 429-retries + 4× 60s timeouts). Fixes in order: 429 retry wrapper (made it worse — two retry layers compounded past the 60s limit), Helius-first transport with the site Origin header (Helius is domain-locked, server calls used to 403 with no Origin), then JSON-RPC batch parsed fetches (20 getTransaction per HTTP call) with per-item 429s falling back to individual calls and a 45s scan deadline that returns an honest 502 instead of a platform timeout. Local smoke after the batch fix: full 89 events in ~30s (27 create, 40 claim, 20 resolve, 2 swap, Blink + demo trades present). **Root cause found 2026-12-08 ~08:45 WAT: `NEXT_PUBLIC_SOLANA_RPC_URL` (Helius) is target `production` only in Vercel, so preview deployments never get it and the route falls back to the public RPC, which 429s the scan from Vercel's shared egress IPs.** The fix is one Vercel setting: add `preview` to that variable's targets (no key change, the key is already NEXT_PUBLIC and in the production bundle, so preview exposure adds nothing new). Until that is done the preview /api/activity returns an honest 502 instead of events; the page shows its error state, never fake rows. Signature phase made per-PDA resilient 2026-12-08 ~08:50 WAT (one throttled PDA no longer kills the whole feed; an empty scan throws an honest error instead of rendering "No activity yet"). Still owed: the env-var target change, then preview verification that /api/activity returns events, plus the browser check of both pages (the Create page's `send.createMarket` signing path from a real browser was NOT proven — the test market went through the same ix.* instructions via a local script), then user approval before any main merge. Note: user-created markets are not in `data/markets.json`, so their charts resolve the target from the name regex and they do not appear in the Activity feed (manifest scope); only their creator can resolve them.
- **CREATE PAGE BURNER DEFECT 2026-12-08 ~09:05 WAT (preview branch, NOT main):** browser check ~08:52 WAT: /create renders fine but the Create button stays disabled on "Waiting for wallet…" forever (3+ min, reloads) and the form shows "Your balance 0.000 SOL · 0 mUSDC", no error shown. The detail-page trade panel uses the identical hook, so the wiring was never the difference. **Root cause, proven:** the pm-AMM faucet refused the fresh burner — live test 2026-12-08 ~09:00 WAT returned 429 `{"error":"The faucet hit its daily cap — try again in 11 h"}`. The hook correctly set status "error" with that reason, but /create never rendered `error` and the button label said "Waiting for wallet…" for every non-ready state. **Fix:** `useBurnerWallet` now catches funding-effect rejections (an RPC failure used to leave status stuck on "funding" forever) and exposes `retryFunding()`; `useActiveWallet` exposes it; /create shows a plain-language red alert with the faucet's own reason + "Try funding again", the button reads "Wallet could not be funded" in that state, and a second honest state covers a funded-but-SOL-short wallet (ready with < 0.03 SOL shows an amber "Not enough SOL for the create fee" warning and the button stays disabled, instead of failing on submit). **Proof (local script, same instructions the page submits):** faucet capped, so a throwaway burner `9E7HZSdTL1N1SmVteQE8xNEiKgsxdZdqMyow5vsy3SyW` was pre-funded from the builder wallet (0.1 SOL + 100 mUSDC, fund tx slot 530754533, err=null; secret in `verify-seed/create-test-burner.json`, gitignored, never in chat) and created `BTC above $47,621 in 5 min?` (`D1sj9hqAYZuKwVRoQgfXpq7k34wbrrwyYgCYoCwRL98T`, sig `3wux2JnA5N744rqHFVk5BP8NPnP94qpq5tefVA7BoDEDw1FL2pbDmYzLy5syNHtnPzf8FZYnLDFMs1W9KgKiY3rx`, slot 530754557, err=null), manifest now 28 markets. **Still owed:** browser check of /create (parent to run — import the pre-funded burner from that gitignored file, or wait for the faucet cap to clear ~19:52 WAT), then user approval before any main merge.
- **MINI FAUCET 2026-12-08 ~10:30 WAT (preview branch, NOT main):** the pm-AMM faucet hit its daily cap again ~08:59 WAT (clears ~19:52 WAT), so no fresh wallet can be funded from it. Built a Pulse mini faucet that drips from the builder reserve instead: `POST /api/faucet` + `components/FaucetCard.tsx` (on the homepage above the market sections, and on /create below the form) + `lib/faucet/` helpers. **Claim:** 12 mUSDC + 0.05 SOL, one per wallet per day, to the active wallet (burner or connected Phantom/Solflare). The claimant signs the exact claim message (address + UTC day + amounts) so the server knows who claimed: connected wallets use the adapter's signMessage, the burner signs with the browser's built-in WebCrypto Ed25519 (web3.js Keypair has no sign method in this version, tweetnacl is not installed, no new dependency added); the server verifies with Node's built-in node:crypto Ed25519 (JWK from the 32-byte public key). **Daily limit is durable, onchain, not in-memory:** before dripping, the server scans the claimant's history (getSignaturesForAddress, newest first, stops past 24h) for a drip from the builder (one tx carrying a 0.05 SOL transfer + a 12 mUSDC SPL transfer) and refuses with 409 + when the next claim opens. The per-IP cap is NOT enforced (no durable store, and phones on one mobile network share IPs, so an IP rule would block legitimate users); the per-address onchain limit, small amounts, and the finite reserve are the controls, stated in code. **Drip:** one builder-signed tx (SOL transfer + SPL transfer, ATA created in the same tx when missing), sendRawTransaction + getTransaction HTTP polling, reserve guard refuses plainly when SOL cannot cover 0.05 + ATA rent + fees or mUSDC cannot cover 12. A sent-but-unconfirmed drip returns success with its signature. **Env:** PULSE_KEEPER_KEYPAIR was already set in Vercel (production + preview), no change needed, the faucet reuses it. **Proven locally 2026-12-08 ~10:15 WAT** (production build, temp .env.local, deleted after): fresh wallet `8Lgngjm3z2hQd1rNaobqGm5VLhsB1qtb5prTe2m3SdUA` claimed 12 mUSDC + 0.05 SOL, sig `3aSdziBmiJUE6p6skqhU3hxAY8PtXCZoZY7U3JjyNZwh9d9AaucprBH3aPLMjqStWNbUKca59xb3XFVKHXCDMWtc`, slot 530770612, err=null, fee payer builder; a bad signature got 401; a second claim the same day got 409 already-claimed with nextClaimAt 2026-12-09T09:00:56Z; GET status shows claimedToday. Reserve at proof time: 600.05 mUSDC, 1.36 SOL (covers 20 claims at 240 mUSDC + 1.0 SOL). tsc 0, build PASS. Still owed: preview claim proof on the deployed branch URL (same flow, fresh wallet), then user approval before any main merge.
- **CREATE CONFIRMATION DEFECT 2026-12-08 ~09:14 WAT (preview branch, NOT main):** browser check with the imported test burner: the market WAS created (`BTC above $47,496 in 5 min?`, `5giuxvdrLUnXoHtwBLhyKo5fu1URCSn3CXiaboyQMn7G`, sig `3XrutWvYTDpPJ8BLjF3SbW5YBed6NdRfY8pftnanjBmG61pfZ6SARDTgbdXstuchHEoMZFaPHXDj6f9YmRKkKGrH`, slot 530758944, finalized, 50 mUSDC in the vault, market page shows it LIVE), but /create showed "Transaction was not confirmed in 30 seconds. It is unknown if it succeeded or failed. Check signature using Solana Explorer." **Root cause:** every `send.*` call funnels into Anchor's `sendAndConfirm`, which confirms over a websocket subscription, and the websocket to the devnet RPC is broken from the browsers and VMs this app runs in — the transaction lands and finalizes, but the caller times out at 30s and reports a failure that never happened. **Fix (lib/pm-amm/client.ts):** new `sendIxsHttp` — the wallet signs, `sendRawTransaction` sends over HTTP, `getTransaction` polling confirms finalization (2s interval, 60s budget, transient RPC failures retried, a tx found with `meta.err` throws a real failure, one never found throws `UnconfirmedTransactionError` carrying the signature instead of a bare failure). The instruction layout is copied exactly from the SDK's send.* (same CU.HEAVY/CU.DEFAULT, same ATA pre-instructions in the same order, same ix.* builders): `createMarket` (randomU48 + initializeMarket + depositLiquidity), `buyOutcome`/`sellOutcome` (shared sendSwapHttp: YES/NO/collateral ATAs, DAO ATA, creator ATA, ix.swap), `claimWinnings`, `resolveMarket`. The keeper (lib/keeper/run.ts) now calls the client.ts `resolveMarket` instead of `send.resolveMarket` directly. /create, TradePanel (buy/sell/claim) and CreatorResolve now attach the signature to error messages (`signatureFromError`) so the Solscan link shows in both outcomes. **Proven live 2026-12-08 ~09:22 WAT through the new code itself** (compiled client.ts, builder keypair): created `BTC above $47,559 in 5 min?` (`9PSHz2X6JhENDKUiGTAyKZ3w4Lcdm2HZTV5DJzG68e5w`, sig `4D5zUXS6…`, slot 530761008, err=null, 49.92 mUSDC liquidity) and bought 5 mUSDC YES (sig `41fAcYvh…`, slot 530761020, err=null, 9.51082 YES), both finalized in ~7 seconds total. Manifest now 29 markets; full sigs in PROOF.md. **Resolved + claimed 2026-12-08 ~09:29 WAT (local keeper run):** the F6v6 1-hour market (NO won, BTC $47,453 ≤ $47,608) and the 9PSHz test market (NO won, BTC $47,453 ≤ $47,559), all 6 signatures in PROOF.md, builder mUSDC 495.149988 → 600.049987. The run also fixed a latent flaw in `verify/resolve-demos.cjs`: it used to abort on any due market whose authority is not the builder (the D1sj test market, authority = test burner, would have killed the run before reaching 9PSHz); it now skips non-builder-authority markets with a log line, and D1sj was skipped that way. **Still owed:** the parent's browser re-check of /create, then user approval before any main merge. Note: the browser-created 5giux market (authority = test burner `9E7HZSdTL1N1SmVteQE8xNEiKgsxdZdqMyow5vsy3SyW`, not in the manifest) still needs resolving by its creator; the D1sj market (same authority) likewise.

## Homepage list crash — FIXED 2026-12-07 ~10:55 WAT

- **Bug (found by live browser verification 10:46–10:50 WAT):** homepage
  header/hero/footer rendered, but Live markets never loaded — red banner on
  every attempt: "Couldn't load markets from devnet: Number can only safely
  store up to 53 bits".
- **Root cause (proven live, not guessed):** `marketId` is a u64, not a u48.
  A scan of all devnet markets (`verify/scan-overflow.cjs`) fetched 12,099
  markets: **1,181 have marketId > 2^53-1** (max 18388394758509701894 at
  `6inERh8qgVVR6iW4EXWM9fYtVNs4PvWYETJQB9RQEyfJ`), and `BN.toNumber()`
  throws exactly that error for each. `endTs`, `lastAccrualTs`, `startTs`:
  0 overflowing. The old `toMarketView` called `m.marketId.toNumber()`
  inside `fetchAllMarkets().map()`, so one bad market aborted the whole list.
- **Fix:** `MarketView.id` is now a decimal **string** (exact for every
  market); `fetchAllMarkets` wraps each market conversion in try/catch and
  skips/logs the bad one instead of failing the list; detail-page numeric
  fallback uses `BigInt(raw)` (not `Number()`); keeper matching is by PDA;
  `KeeperMarketResult.marketId` is a string. `pm-amm-helpers.ts` left
  verbatim (its `endTs`/`lastAccrualTs` `.toNumber()` calls are timestamps,
  proven safe); the per-market catch is the guard there.
- **Verified live against devnet with the fixed code:** `fetchAllMarkets`
  returns 12,100 views / 1,476 live, 0 thrown; the previously-overflowing
  market `4473883892827244555` is present; `fetchMarketByPda` works for the
  max-id market; `fetchMarketById(BigInt)` works for `189129282775224` and
  for huge ids. `tsc` 0 errors, `npm run build` PASS, prod smoke `/`,
  `/how-it-works`, `/market/189129282775224`, `/market/6inERh8qgVVR6iW4EXWM9fYtVNs4PvWYETJQB9RQEyfJ`,
  `/api/keeper/status` all 200. Live-browser list check still owed (parent).
- **Pushed + deployed 2026-12-07 ~11:05 WAT:** commit
  `6ef059ea6c24fd291779ddcfcff76b81b86855c9` on main (50 paths; per-path blob
  check clean — 42 in sync, 7 changed with remote untouched since their sync
  base, 1 new file; `app/favicon.ico` omitted, binary). Vercel auto-deploy
  `dpl_4JqvBZtiKsae1tUMD7xSdLFndfQB` READY from that commit; live curl `/`,
  `/how-it-works`, `/market/189129282775224`,
  `/market/6inERh8qgVVR6iW4EXWM9fYtVNs4PvWYETJQB9RQEyfJ`,
  `/api/keeper/status` all 200. GitHub read-back at the new head confirms
  the string-id fix is in the deployed code. Curl only proves the shell —
  a live-browser homepage list check is still owed.
- **Deploy + repo status (2026-12-07 ~09:45 WAT)**

- **Vercel: NOT deployed yet — blocked on the GitHub repo.** No `pulse`
  project exists. The Vercel connector cannot deploy from local files
  (create_deployment needs every file inlined; ~49 files, no local-file
  upload tool), so the deploy must go through `create_git_project` once the
  repo exists. Team ready: `vickman787's projects`
  (`team_6hfmnHlzerb14NruZre4ny83`). No env vars set; keeper stays dry-run
  (no PULSE_KEEPER_KEYPAIR yet — correct until the builder wallet is funded).
- **GitHub repo: NOT created yet — API 403 as expected.** `create_repository`
  via the connected App failed: `POST https://api.github.com/user/repos:
  403 Resource not accessible by integration`. Name `pulse` confirmed free
  under vickman787 (search returned 0; `pulse-solana` also free). **Needs
  the browser route:** create an empty PUBLIC repo `pulse`, no README, at
  github.com/new, exactly like Ariadne-test was created. Then push + Vercel
  link can run immediately.
- **Local git ready:** `git init -b main`, commit `de35ac0` (49 files),
  remote `origin` set to `https://github.com/vickman787/pulse.git`.
  `.gitignore` FIXED: now excludes `/verify/devnet-wallet.json` (devnet
  keypair — was unignored), `/verify/node_modules`, `/verify/retry.log`.
  Verified: no keypair/secret/env/log file is tracked. `.env.example`
  force-added (safe template only).
- **Build re-verified 2026-12-07 ~09:45 WAT:** `npx tsc --noEmit` 0 errors,
  `npm run build` PASS. Routes: `/`, `/how-it-works` static;
  `/market/[id]`, `/api/keeper`, `/api/keeper/status` dynamic.
- **Faucet retry loop untouched and still running** (pid 6342,
  attempt 3/90 at ~09:35 WAT, still 429 "try again in 10 h", clears
  ~19:14 WAT). Do NOT seed markets or run the live trade until it clears.

## What is done

- Next.js 16.5.0 (App Router, TypeScript, Tailwind v4) scaffolded at
  `~/workspace/pulse/` with npm. Vercel-ready, no custom server.
- Deps: `@pm-amm/sdk@0.2.0`, `@solana/web3.js@1.99.0`,
  `@anchor-lang/core@1.2.2`, `@solana/spl-token@0.4.15`, `bs58@6.0.0`.
  Single copy of web3.js (npm deduped; SDK peer deps satisfied).
- **Verbatim copies** in `lib/pm-amm/`: `pm-amm-helpers.ts` (154 lines),
  `burner.ts` (154), `useBurnerWallet.ts` (94) — fetched from
  predict-pm-amm.dev, zero adaptations. Quotes use `quoteSwap`/`minOutput`
  only; no hand-rolled quotes anywhere.
- Pages: `/` (market list, live YES price, time left, pool), `/market/[id]`
  (trade panel: YES/NO, amount presets, live quote, 1-tap buy, sell back,
  positions, claim), `/how-it-works` (Pyth keeper explainer + keeper status).
  Dark trading-terminal look, lime accent, mobile-first. Header has the
  burner wallet (auto-create + auto-fund via faucet, mUSDC + SOL balances,
  DEVNET ONLY badge).
- Data layer `lib/pm-amm/client.ts`: read-only client (devnet RPC, program
  ID + mUSDC mint hard-coded), `fetchAllMarkets(443)`, `fetchMarketById`,
  batched position reads, and trading fns (`buyOutcome`, `sellOutcome`,
  `claimWinnings`, `resolveMarket`, `createMarket`) wired to the burner
  signing client per llms.txt.
- Keeper: `lib/keeper/` + `POST /api/keeper` (Vercel Cron daily on Hobby in
  `vercel.json`) + `GET /api/keeper/status`. Chain-state-first, idempotent
  (skips resolved), 60s grace after endTs, Hermes primary + CoinGecko
  fallback, dry-run mode when `PULSE_KEEPER_KEYPAIR` is unset. Manual
  "Resolve now" button on ended market pages. Log: in-memory +
  `data/keeper-log.json` (best-effort; Vercel fs is read-only).
- Seed script `scripts/seed-markets.cjs` (Node CJS, `require()` for anchor):
  8 markets, 50 mUSDC each, 5000 bps — 3× Fri Dec 11, 3× 24h, 2× demos.
  Builder keypair generated at `verify-seed/builder-keypair.json`
  (gitignored): pubkey `HrgH86pbS64cJesqwubykSUrFsf8aFnKaatxSLnwZTsp`, unfunded.

## Verification (all run 2026-12-07)

- `npx tsc --noEmit` → **0 errors** (one fix: scaffold's `LayoutProps` type
  replaced with explicit `{ children: React.ReactNode }`).
- `npm run build` → **PASS**. Two fixes, both documented in code:
  1. Removed scaffold's `cacheComponents: true` (incompatible with the
     keeper routes' `force-dynamic`).
  2. `@anchor-lang/core` browser build requires `fs` → Turbopack
     `resolveAlias: { fs: { browser: "./lib/fs-stub.js" } }` (browser-only
     alias per Next 16 upgrade guide; server routes keep real `fs`).
  No Buffer polyfill was needed (Next provides it).
- Production server smoke test (`npm run start`, port 3107): `/`, `/how-it-works`,
  `/market/1`, `GET /api/keeper/status` all **200**. `POST /api/keeper`
  → 200, dry-run, honest error "no seed manifest — run seed script first";
  run was written to `data/keeper-log.json`.
- Seed pre-flight run (read-only): exits 1 with funding instructions —
  builder wallet holds 0 SOL / 0 mUSDC. **No markets created, nothing spent.**
- **No mock data anywhere.** With no markets on-chain yet, the list renders
  an honest empty state. No prices, trades, or resolutions are faked.

## Known findings (for the coordinator)

- **Hermes `/v2/updates/price/latest` returned `401 unauthorized` from this
  VM on 2026-12-07** (while `/v2/price_feeds` worked). Keeper therefore tries
  Hermes first, CoinGecko fallback — resolution still works. Re-check Hermes
  from the Vercel deployment; if it 401s there too, CoinGecko carries it.
- **Vercel Cron every minute needs a Pro plan** (Hobby = daily only). If
  still on Hobby, trigger `POST /api/keeper` from an external cron (e.g.
  cron-job.org) or accept the in-app "Resolve now" button as the trigger.
- Seed targets were set from live prices 2026-12-07 ~07:15 WAT
  (BTC $47,949 · SOL $61.55 · ETH $1,487.19, CoinGecko): BTC >$50k,
  SOL >$65, ETH >$1.6k by Fri; 24h: BTC >$49k, SOL >$64, ETH >$1,550;
  demos: BTC >$48k / 10 min, SOL >$62 / 15 min.
- Trading fns carry `TODO(verify-live)` notes: wired exactly per
  llms.txt/hackathon.md, but the parallel devnet verifier had not returned
  when this was built — confirm the buy/sell/claim cycle against its result
  before calling the app live. The sell path in particular is unexercised.
- `~/workspace/pulse/verify/` was not touched (other agent's live verification).

## Seed command (coordinator runs AFTER the devnet trade is verified)

```bash
cd ~/workspace/pulse
# 1. Fund the builder wallet (1,000 mUSDC + SOL; repeat/hour if needed):
curl -X POST https://pm-amm-devnet.vercel.app/api/faucet \
  -H 'content-type: application/json' \
  -d '{"wallet":"HrgH86pbS64cJesqwubykSUrFsf8aFnKaatxSLnwZTsp"}'
#    (+ `solana airdrop 1 HrgH86pbS64cJesqwubykSUrFsf8aFnKaatxSLnwZTsp --url devnet`
#       if SOL is still short — needs >= 0.5 SOL + >= 400 mUSDC)
# 2. Seed:
node scripts/seed-markets.cjs
# 3. Commit data/markets.json (keeper manifest) — never commit verify-seed/.
# 4. Set PULSE_KEEPER_KEYPAIR (base58 builder secret) in Vercel env.
```

## Left

1. **Browser: create empty PUBLIC repo `pulse` (no README) at github.com/new.**
2. Push local commit `de35ac0` to origin main (remote already set), then
   Vercel `create_git_project` repo `vickman787/pulse`,
   team `team_6hfmnHlzerb14NruZre4ny83` — verify `/`, `/how-it-works`,
   `GET /api/keeper/status` return 200 on the live URL.
3. Live market seeding (command above, after faucet clears ~19:14 WAT) +
   verify markets appear on `/`.
4. Set `PULSE_KEEPER_KEYPAIR` in Vercel (+ optional `KEEPER_SECRET`).
5. End-to-end cycle on the deployed app: fund burner → buy YES → sell back
   → wait for a demo market to end → keeper resolves → claim winnings.
6. Confirm Hermes vs CoinGecko behaviour from Vercel (see finding above).
7. Confirm the verifier's live-trade result; clear the `TODO(verify-live)`
   notes once the buy/sell/claim cycle is proven on devnet.

## Market detail bug — fixed (2026-12-07 ~10:35 WAT)

- **Symptom (browser-reproduced 10:33–10:35 WAT):** clicking "BTC above
  $48500 in 7m?" → `/market/189129282775224` rendered a blank white
  browser error page ("This page couldn't load", Reload/Back only — no
  header, no skeleton, no in-app error). `/market/1` was NOT blank: it
  showed the in-app "Market #1 does not exist on devnet yet."
- **Root cause (confirmed on-chain for that exact market):**
  `MarketAccount.marketId` is a BN (BN.js), and `toMarketView` assigned it
  raw (`id: m.marketId`). The detail page renders `{view.id}` in the
  "Market #" tile, so React threw "Objects are not valid as a React child"
  the moment data loaded — an uncaught render throw that blanked the whole
  page. `/market/1` never crashed because its fetch returns null, so the
  error box renders and `{view.id}` is never reached. No numeric overflow:
  ids are random u48 (`randomU48()`, max ~2.8e14 < 2^53), `Number(id)` and
  BN `.toNumber()` are exact, and `u64SeedLE` is BN-based — PDA derivation
  for 189129282775224 matched the on-chain PDA exactly.
- **Fix:** `toMarketView` now returns a real number
  (`m.marketId.toNumber()`, guarded); cards link by PDA
  (`/market/${market.pda}`); detail page accepts PDA (via
  `fetchMarketByPda`) or numeric id (fallback via `fetchMarketById`); a
  null fetch is verified with `getAccountInfo` before calling a market
  missing; fetch errors show the real error + Retry + Back; a 20s stall
  timer replaces the endless skeleton; added `app/market/[id]/error.tsx`
  segment error boundary so any future render throw shows an in-app error
  instead of a blank page. Wallet "error — retry" (faucet capped) is a
  status, not a throw — verified it cannot blank the page.
- **Verified:** `tsc` 0, build PASS; node smoke on the exact market
  (PDA `BDQdvuimEKzPY5RXtEbuPm8GRP9zPziDN8p9kvtobmVa`, id
  189129282775224): `fetchMarketByPda` found, fixed id is a number,
  numeric-fallback PDA matches; production server (port 3110): `/`,
  `/market/189129282775224`, `/market/BDQd…Va`, `/market/1`,
  `/api/keeper/status` all 200. Live-browser re-check of the exact URL is
  still owed (generic agents have no live browser) — parent to confirm.

## Deploy fix (2026-12-07 ~09:47 WAT)

- GitHub repo https://github.com/vickman787/pulse live, snapshot commit
  `45b615c59411ba44f5102b6d502dd1c28beb2d9e` (48 files; `app/favicon.ico`
  omitted — binary, snapshot push is UTF-8 only).
- Vercel project `pulse` created + linked (`prj_WMdzscEFASXaJyReHP8bOuZgcWQE`),
  but its first preview deployment failed: `cron_jobs_limits_reached` —
  Hobby allows daily crons only, `vercel.json` had `* * * * *`.
- Fix: cron changed to daily `0 0 * * *` (README/STATUS updated to match).
  Faster resolution still works via the manual "Resolve now" button or an
  external cron hitting `POST /api/keeper`; Vercel Cron alone only runs
  once a day on Hobby.

- **TRACTION PAGE 2026-12-08 ~10:05 WAT (preview branch `preview/blinks-pyth-chart`, NOT main):** new `/traction` page + `GET /api/traction`, all numbers from real on-chain data, each card labelled with its source, devnet play-money banner, honest loading/error states. Reuse, not re-derivation: the activity route now exports its `scan()` and `activityFetch()` (two `export` keywords only, behaviour unchanged, proven: /api/activity returned the identical 98 events before and after the change) and the traction route imports the scan server side, running the faucet scan in parallel. Faucet claims are counted from the builder wallet transfer history: one tx sending exactly 12 mUSDC plus 0.05 SOL to the same wallet is one claim. **Verified live 2026-12-08 ~10:02 WAT (local prod server):** markets created 29 (seed manifest), bets placed 3, volume 14.95 mUSDC, unique wallets 4, markets resolved 22 (22 resolve, 44 claim, 29 create events, 98 scanned), faucet claims 1, 1 claimant, cross-checked against the activity feed JSON and an independent RPC scan of the builder wallet (102 signatures). The single drip is sig `3aSdziBmiJUE6p6skqhU3hxAY8PtXCZoZY7U3JjyNZwh9d9AaucprBH3aPLMjqStWNbUKca59xb3XFVKHXCDMWtc`, slot 530770612, claimant `8Lgngjm3z2hQd1rNaobqGm5VLhsB1qtb5prTe2m3SdUA`. Known gap stated on the page: browser-created markets are not in the manifest or the feed, so markets created covers seeded markets only and bets/volume/wallets cover manifest markets only. tsc 0, build PASS, `/traction` 200, `/api/traction` 200 in ~21s. Still owed: push to the branch preview, preview deploy check, browser visual check of the page, then user approval before any main merge. Note: `npx tsc` briefly failed on the parallel faucet agent's half-written `components/FaucetCard.tsx` during this build, it was fixed on their side, not touched here.
- **NAV + FAUCET PAGE 2026-12-08 ~10:10 WAT (preview branch, NOT main):** header and footer nav now carry Faucet and Traction next to Markets, Create, Activity, How it works. The Faucet nav link goes to a new `/faucet` page (`app/faucet/page.tsx`) renders the existing FaucetCard, so the card is reachable as its own page as well as from the homepage and /create.
- **LANDING PAGE 2026-12-08 ~11:40 WAT (preview branch, NOT main):** user approved the static sample ("Ok good"). The dashboard moved verbatim to `app/markets/page.tsx` (only HomePage → MarketsPage) and `/` is now a proper landing page built from the approved mockup: hero ("Trade what happens next.", Browse markets → /markets, How it works), live ticker via the existing SpotPrices component (never hardcoded prices), six "What you can do" cards (Markets, 5 Minute Markets → /markets, Create, Faucet, Activity, Traction), 3-step How it works, and a "Live on Solana devnet" strip that fetches GET /api/traction client-side (60s poll, skeletons while loading, honest "unavailable" note on error, never stale numbers) with the fine print that the numbers are on-chain devnet activity from building and testing so far. Header/footer nav "Markets" now points to /markets (brand stays /); detail-page and error-page "Back to markets" links fixed to /markets; no other href="/" remains except the brand. tsc 0, build PASS, local prod smoke `/`, `/markets`, `/faucet`, `/traction`, `/create`, `/activity` all 200. Still owed: push to the branch preview, preview deploy check, browser visual check of `/` and `/markets`, then user approval before any main merge.

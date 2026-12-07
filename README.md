# Pulse — short-duration crypto price prediction markets on Solana

**Devnet only.** One polished app: list markets → buy YES/NO in one tap
(burner wallet) → sell back → claim winnings. Markets auto-resolve via a
Pyth keeper. Built on [pm-AMM](https://predict-pm-amm.dev).

> ⚠️ Devnet play money only (mock USDC). Mainnet USDC is real money and is
> never used here. Program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`,
> mUSDC mint `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`.

## Run

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # production build
```

## Seed markets (coordinator runs this after the live devnet trade is verified)

```bash
node scripts/seed-markets.cjs
```

Creates 8 markets (3× "above $X by Fri Dec 11", 3× 24h, 2× 5–15 min demos),
50 mUSDC liquidity each, from `verify-seed/builder-keypair.json` (devnet only,
gitignored). Writes `data/markets.json` — commit that file, the keeper reads it.

## Keeper

`POST /api/keeper` (Vercel Cron daily on Hobby, see `vercel.json`) resolves
ended markets: reads chain state first, skips already-resolved markets,
fetches the price from Pyth Hermes (CoinGecko fallback), resolves YES if
price > target else NO. Needs `PULSE_KEEPER_KEYPAIR` (base58 builder secret)
in env, otherwise it dry-runs and reports what it would resolve.
`GET /api/keeper/status` shows the last run. Manual backup: "Resolve now"
button on an ended market page.

## Routes

- `/` — market list (live YES price, time left, pool)
- `/market/[id]` — trade panel (buy/sell, quote, positions, claim)
- `/how-it-works` — Pyth keeper explainer + keeper status

## Env

See `.env.example`. `PULSE_KEEPER_KEYPAIR`, `KEEPER_SECRET` (optional).

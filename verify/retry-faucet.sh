#!/bin/bash
# Poll the pm-AMM devnet faucet until the global daily cap clears, then run the
# live trade verification. Started because the faucet returned 429 with
# Retry-After 42994s (~11.9h) at 2026-12-07 06:10 UTC; cap expected to clear
# ~18:07 UTC / 19:07 WAT Dec 7. Deadline Dec 8 22:00 WAT.
# Logs to retry.log in this directory. Safe to re-run; a successful faucet claim
# is consumed once, verify-trade.cjs skips the faucet when balance >= 50 mUSDC.
cd "$(dirname "$0")"
WALLET="K7AaEzGP7B3UPM8P2v1RNVP1W1vZJQtT99uTTtEkWKp"
FAUCET="https://pm-amm-devnet.vercel.app/api/faucet"
MAX_ATTEMPTS=90   # 90 x 10 min = 15h
INTERVAL=600

echo "=== retry loop started $(date -u +%FT%TZ) ==="
for i in $(seq 1 $MAX_ATTEMPTS); do
  echo "--- attempt $i/$MAX_ATTEMPTS at $(date -u +%FT%TZ) ---"
  RESP=$(curl -s -X POST "$FAUCET" -H 'content-type: application/json' -d "{\"wallet\":\"$WALLET\"}")
  echo "faucet response: $RESP"
  if echo "$RESP" | grep -q '"ok":true'; then
    echo "FAUCET OK — running verify-trade.cjs"
    node verify-trade.cjs 2>&1 | grep -v "bigint:"
    CODE=${PIPESTATUS[0]}
    if [ $CODE -eq 0 ]; then
      echo "=== DONE: live trade verified $(date -u +%FT%TZ) ==="
      exit 0
    else
      echo "=== verify-trade FAILED (exit $CODE) — see above; likely SOL (public airdrop is closed, faucet drip may be off). mUSDC is funded; get 0.05 devnet SOL via https://faucet.solana.com then re-run: node verify-trade.cjs ==="
      exit 2
    fi
  fi
  echo "still capped, sleeping ${INTERVAL}s"
  sleep $INTERVAL
done
echo "=== retry loop exhausted after $MAX_ATTEMPTS attempts at $(date -u +%FT%TZ) — faucet never cleared ==="
exit 3

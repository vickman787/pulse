/**
 * Pulse mini faucet: the claim message the claimant signs.
 *
 * Shared by the client (FaucetCard) and the server (app/api/faucet) so both
 * sides build the exact same text. The message binds the claimant address,
 * the day, and the amounts, so a signature cannot be replayed for another
 * wallet, another day, or a different drip size.
 *
 * Client-safe: no Node imports, no secrets.
 */

export const FAUCET_DRIP_MUSDC = 12;
export const FAUCET_DRIP_SOL = 0.05;

/** UTC day string, YYYY-MM-DD. */
export function utcDay(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/** The exact message a wallet signs to claim the daily drip. */
export function faucetClaimMessage(address: string, day: string): string {
  return (
    `Pulse faucet claim\n` +
    `wallet: ${address}\n` +
    `day: ${day}\n` +
    `amount: ${FAUCET_DRIP_MUSDC} mUSDC + ${FAUCET_DRIP_SOL} SOL`
  );
}

/** Days the server accepts a signature for: today plus one day either side,
 * so a claimant whose clock is a few hours off at midnight is not rejected. */
export function acceptedClaimDays(now: Date = new Date()): string[] {
  const days: string[] = [];
  for (const offset of [-1, 0, 1]) {
    days.push(utcDay(new Date(now.getTime() + offset * 24 * 60 * 60 * 1000)));
  }
  return days;
}

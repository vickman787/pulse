import type { Metadata } from "next";
import FaucetCard from "@/components/FaucetCard";

export const metadata: Metadata = {
  title: "Pulse faucet, free devnet play money",
  description:
    "Claim 12 mUSDC and 0.05 SOL per wallet per day from the Pulse builder reserve, while the pm-AMM faucet is capped. Solana devnet only.",
};

export default function FaucetPage() {
  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Pulse faucet</h1>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
        Free devnet play money while the pm-AMM faucet is capped. One claim
        per wallet per day, 12 mUSDC plus 0.05 SOL, enough to place bets and
        create a market. The claim is signed by the wallet that receives it.
      </p>
      <div className="mt-6 max-w-2xl">
        <FaucetCard />
      </div>
    </div>
  );
}

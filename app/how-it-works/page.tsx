import KeeperStatus from "@/components/KeeperStatus";

const STEPS = [
  {
    n: 1,
    title: "A market opens",
    body: "The builder creates a YES/NO market on pm-AMM with a question like “BTC above $50,000 by Fri Dec 11?”, a duration and 50 mUSDC of starting liquidity. The pm-AMM curve prices YES/NO tokens, the YES price is the market's implied probability.",
  },
  {
    n: 2,
    title: "You trade in one tap",
    body: "Opening Pulse creates a burner wallet in your browser and the faucet funds it with 1,000 mUSDC + devnet SOL. No extension, no setup. Buy YES if you think the price clears the target, NO if you don't. Every swap costs a 2% fee and quotes come from the exact on-chain math, never a hand-rolled estimate.",
  },
  {
    n: 3,
    title: "The clock runs out",
    body: "Liquidity decays as L_eff = L₀·√(T−t), so prices sharpen as expiry approaches. When time hits zero, trading stops. Nobody can trade a dead market.",
  },
  {
    n: 4,
    title: "The Pyth keeper resolves it",
    body: "Every minute a keeper checks each ended market: it reads the market on-chain first (skipping anything already resolved), fetches the asset's live price from Pyth Hermes (CoinGecko fallback), and resolves YES if the price is above the target, NO if not. Resolution is signed by the market creator's key, the keeper only acts when the outcome is unambiguous.",
  },
  {
    n: 5,
    title: "Winners claim",
    body: "Each winning YES or NO token is worth exactly 1 mUSDC. Hit Claim on the market page and the winnings land in your burner wallet.",
  },
];

export default function HowItWorksPage() {
  return (
    <div>
      <h1 className="text-3xl font-extrabold sm:text-4xl">
        How Pulse works<span className="text-muted">, in 5 steps</span>
      </h1>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-body sm:text-base">
        Pulse is a prediction market for short crypto price bets, built on the
        pm-AMM program on Solana devnet. Everything below runs on devnet play
        money (mUSDC), nothing here has real value.
      </p>

      <section className="mt-6 rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
        <h2 className="text-lg font-bold text-ink">Watch the demo</h2>
        <div className="mt-3 aspect-video w-full overflow-hidden rounded-xl">
          <iframe
            className="h-full w-full"
            src="https://www.youtube-nocookie.com/embed/wQ_Scvk_R-c"
            title="Pulse demo video"
            loading="lazy"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
          />
        </div>
        <p className="mt-3 text-sm leading-relaxed text-body">
          3 minute 20 second demo, every scene real footage of the live app.
        </p>
      </section>

      <ol className="mt-6 space-y-4">
        {STEPS.map((s) => (
          <li key={s.n} className="flex gap-4 rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-700 bg-zinc-800/50 font-mono text-sm font-bold tabular-nums text-zinc-200"
            >
              {s.n}
            </span>
            <div>
              <h2 className="text-lg font-bold text-ink">{s.title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-body">{s.body}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-6">
        <KeeperStatus />
      </div>

      <div className="mt-6 rounded-2xl border border-line bg-surface p-5 text-sm leading-relaxed text-body shadow-card sm:p-6">
        <h2 className="text-lg font-bold text-ink">The fine print</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Program: pm-AMM <code className="rounded bg-surface-sunken px-1 font-mono text-xs">GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y</code>, devnet only.</li>
          <li>Collateral: mock USDC <code className="rounded bg-surface-sunken px-1 font-mono text-xs">3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ</code> (6 decimals).</li>
          <li>Quotes use the exact curve math from the pm-AMM helpers, fee included, a stale quote fails with SlippageExceeded (6007), so quotes are computed at trade time.</li>
          <li>The keeper is idempotent: it reads chain state before acting and skips markets that are already resolved.</li>
          <li>Burner wallets live in your browser's localStorage. They hold devnet play money only, never send real funds to one.</li>
        </ul>
      </div>
    </div>
  );
}

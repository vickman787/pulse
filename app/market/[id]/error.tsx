"use client";

import Link from "next/link";

/**
 * Segment error boundary for /market/[id]. If anything throws while
 * rendering a market (previously: a BN marketId rendered as a React child
 * crashed the whole page to a blank browser error screen), show an in-app
 * error with a retry instead of a blank page.
 */
export default function MarketError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-6">
      <p className="font-bold text-red-200">This market page failed to load.</p>
      <p className="mt-1 text-sm text-red-300/80">
        {error.message || "An unexpected error occurred while rendering this market."}
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          onClick={reset}
          className="rounded-xl bg-lime-400 px-4 py-2 text-sm font-bold text-black hover:bg-lime-300"
        >
          Try again
        </button>
        <Link
          href="/"
          className="inline-block rounded-xl border border-zinc-700 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-800"
        >
          ← Back to markets
        </Link>
      </div>
    </div>
  );
}

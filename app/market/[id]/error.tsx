"use client";

import Link from "next/link";
import { ArrowLeftIcon } from "@/components/icons";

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
    <div role="alert" className="rounded-2xl border border-red-500/40 bg-red-500/10 p-6 shadow-card">
      <p className="font-bold text-red-200">This market page failed to load.</p>
      <p className="mt-1 text-sm text-red-300/80">
        {error.message || "An unexpected error occurred while rendering this market."}
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          onClick={reset}
          className="min-h-11 rounded-xl bg-white px-4 py-2 text-sm font-bold text-black transition-colors duration-150 hover:bg-zinc-200 active:scale-[0.98]"
        >
          Try again
        </button>
        <Link
          href="/markets"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-surface px-4 py-2 text-sm font-semibold text-body transition-colors duration-150 hover:bg-surface-raised"
        >
          <ArrowLeftIcon className="h-4 w-4" />
          Back to markets
        </Link>
      </div>
    </div>
  );
}

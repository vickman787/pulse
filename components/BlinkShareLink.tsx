"use client";

/**
 * Share-this-market-as-a-Blink link. The dial.to URL needs the absolute
 * action URL, which depends on the deployment origin, so the origin is
 * read after mount (never during prerender, to avoid a hydration
 * mismatch). Renders nothing until mounted.
 */
import { useEffect, useState } from "react";
import { ArrowUpRightIcon } from "@/components/icons";

export default function BlinkShareLink({ pda }: { pda: string }) {
  const [origin, setOrigin] = useState<string | null>(null);
  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);
  if (!origin) return null;
  const actionUrl = `${origin}/api/actions/market/${pda}`;
  const href = `https://dial.to/?action=solana-action:${encodeURIComponent(actionUrl)}`;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="mt-2 inline-flex min-h-9 items-center gap-1 rounded-lg px-1 text-xs font-semibold text-zinc-300 transition-colors duration-150 hover:underline"
    >
      Share as a Blink (trade from a post)
      <ArrowUpRightIcon className="h-3.5 w-3.5" />
    </a>
  );
}

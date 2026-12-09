import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";
import "@solana/wallet-adapter-react-ui/styles.css";
import ConnectWalletButton from "@/components/ConnectWalletButton";
import PulseMark from "@/components/PulseMark";
import SolanaWalletProvider from "@/components/SolanaWalletProvider";
import { ArrowUpRightIcon } from "@/components/icons";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Pulse, crypto price prediction markets on Solana devnet",
  description:
    "Short-duration crypto price prediction markets, auto-resolved by a Pyth keeper. Built on pm-AMM, Solana devnet only.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-[#09090b] text-ink">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-black"
        >
          Skip to main content
        </a>
        <SolanaWalletProvider>
        <header className="sticky top-0 z-40 border-b border-line bg-[#09090b]/90 backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
            <Link href="/" className="flex min-h-11 items-center gap-1 rounded-lg" aria-label="Pulse home">
              <PulseMark className="h-5 w-5 shrink-0" />
              <span className="text-xl font-bold tracking-tight">Pulse</span>
            </Link>
            <nav className="hidden min-[521px]:flex items-center gap-1 text-sm font-semibold" aria-label="Primary">
              <Link
                href="/markets"
                className="rounded-lg px-3 py-2 text-body transition-colors duration-150 hover:bg-surface hover:text-ink"
              >
                Markets
              </Link>
              <Link
                href="/create"
                className="rounded-lg px-3 py-2 text-body transition-colors duration-150 hover:bg-surface hover:text-ink"
              >
                Create
              </Link>
              <Link
                href="/activity"
                className="rounded-lg px-3 py-2 text-body transition-colors duration-150 hover:bg-surface hover:text-ink"
              >
                Activity
              </Link>
              <Link
                href="/faucet"
                className="rounded-lg px-3 py-2 text-body transition-colors duration-150 hover:bg-surface hover:text-ink"
              >
                Faucet
              </Link>
              <Link
                href="/traction"
                className="rounded-lg px-3 py-2 text-body transition-colors duration-150 hover:bg-surface hover:text-ink"
              >
                Traction
              </Link>
              <Link
                href="/profile"
                className="rounded-lg px-3 py-2 text-body transition-colors duration-150 hover:bg-surface hover:text-ink"
              >
                Profile
              </Link>
              <Link
                href="/how-it-works"
                className="rounded-lg px-3 py-2 text-body transition-colors duration-150 hover:bg-surface hover:text-ink"
              >
                How it works
              </Link>
            </nav>
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden sm:inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-bold tracking-wider text-muted">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-zinc-400" aria-hidden="true" />
                DEVNET ONLY
              </span>
              <ConnectWalletButton />
            </div>
          </div>
        </header>

        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">{children}</main>

        <footer className="border-t border-line py-6">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 text-xs text-muted">
            <p className="text-pretty">
              <span className="font-bold text-body">Pulse</span> · prediction markets on pm-AMM ·{" "}
              <span className="font-semibold text-body">Solana devnet only</span> · play money (mUSDC), no real value
            </p>
            <nav className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold" aria-label="Footer">
              <Link href="/markets" className="rounded px-1 py-1 text-body transition-colors duration-150 hover:text-ink">
                Markets
              </Link>
              <Link href="/create" className="rounded px-1 py-1 text-body transition-colors duration-150 hover:text-ink">
                Create
              </Link>
              <Link href="/activity" className="rounded px-1 py-1 text-body transition-colors duration-150 hover:text-ink">
                Activity
              </Link>
              <Link href="/faucet" className="rounded px-1 py-1 text-body transition-colors duration-150 hover:text-ink">
                Faucet
              </Link>
              <Link href="/traction" className="rounded px-1 py-1 text-body transition-colors duration-150 hover:text-ink">
                Traction
              </Link>
              <Link href="/profile" className="rounded px-1 py-1 text-body transition-colors duration-150 hover:text-ink">
                Profile
              </Link>
              <Link href="/how-it-works" className="rounded px-1 py-1 text-body transition-colors duration-150 hover:text-ink">
                How it works
              </Link>
            </nav>
            <a
              href="https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y?cluster=devnet"
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 font-mono tabular-nums text-body transition-colors duration-150 hover:text-ink"
            >
              program GV1F…16y
              <ArrowUpRightIcon className="h-3.5 w-3.5" />
            </a>
          </div>
        </footer>
        </SolanaWalletProvider>
      </body>
    </html>
  );
}

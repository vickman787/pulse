import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";
import "@solana/wallet-adapter-react-ui/styles.css";
import ConnectWalletButton from "@/components/ConnectWalletButton";
import SolanaWalletProvider from "@/components/SolanaWalletProvider";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Pulse — Crypto price prediction markets on Solana devnet",
  description:
    "Short-duration crypto price prediction markets, auto-resolved by a Pyth keeper. Built on pm-AMM, Solana devnet only.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-[#070907] text-zinc-100">
        <SolanaWalletProvider>
        <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-[#070907]/90 backdrop-blur">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 py-3">
            <Link href="/" className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-lime-400 text-lg font-black text-black">
                ◉
              </span>
              <span className="text-xl font-black tracking-tight">
                PULSE<span className="text-lime-400">.</span>
              </span>
            </Link>
            <nav className="flex items-center gap-1 text-sm font-semibold">
              <Link href="/" className="rounded-lg px-3 py-1.5 text-zinc-300 hover:bg-zinc-800 hover:text-lime-300">
                Markets
              </Link>
              <Link
                href="/how-it-works"
                className="rounded-lg px-3 py-1.5 text-zinc-300 hover:bg-zinc-800 hover:text-lime-300"
              >
                How it works
              </Link>
            </nav>
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-lime-400/40 bg-lime-400/10 px-2.5 py-1 text-[11px] font-bold tracking-wider text-lime-300">
                <span className="h-1.5 w-1.5 rounded-full bg-lime-400" />
                DEVNET ONLY
              </span>
              <ConnectWalletButton />
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">{children}</main>

        <footer className="border-t border-zinc-800/80 py-5">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 text-xs text-zinc-500">
            <span>
              Pulse · prediction markets on pm-AMM · <span className="font-semibold text-lime-400">Solana devnet only</span> · play money (mUSDC), no real value
            </span>
            <a
              href="https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y?cluster=devnet"
              target="_blank"
              rel="noreferrer"
              className="font-mono hover:text-lime-300"
            >
              program GV1F…16y ↗
            </a>
          </div>
        </footer>
        </SolanaWalletProvider>
      </body>
    </html>
  );
}

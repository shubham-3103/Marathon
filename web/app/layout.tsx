import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { Bricolage_Grotesque, Plus_Jakarta_Sans } from "next/font/google";
import { generatedAt } from "@/lib/data";
import { formatDateTime } from "@/lib/format";
import { IconFlag, IconGitHub, IconRefresh } from "@/components/icons";
import "./globals.css";

const heading = Bricolage_Grotesque({ variable: "--font-heading", subsets: ["latin"] });
const body = Plus_Jakarta_Sans({ variable: "--font-body", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Marathon Finder India · Every race, every price", template: "%s · Marathon Finder India" },
  description:
    "Find upcoming marathons, half marathons, 10K and 5K runs in your city across India, and compare every category's registration price.",
};

export const viewport: Viewport = { themeColor: "#0a0820" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${heading.variable} ${body.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans text-white selection:bg-coral-500/40">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-ink"
        >
          Skip to content
        </a>
        <header className="sticky top-0 z-40 border-b border-white/5 bg-ink/60 backdrop-blur-xl">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <Link href="/" className="group flex items-center gap-2.5">
              <span className="grid size-9 place-items-center rounded-xl bg-linear-to-br from-coral-400 via-fuchsia-500 to-indigo-500 shadow-lg shadow-fuchsia-500/30 transition group-hover:rotate-6">
                <IconFlag className="size-5" />
              </span>
              <span className="font-display text-base font-bold tracking-tight sm:text-lg">
                Marathon<span className="text-coral-400">Finder</span>
              </span>
            </Link>
            <nav className="flex items-center gap-0.5 text-sm font-medium whitespace-nowrap sm:gap-1">
              <Link href="/near" className="rounded-full px-2.5 py-2 text-white/75 transition hover:bg-white/10 hover:text-white">
                Near me
              </Link>
              <Link href="/races" className="rounded-full px-2.5 py-2 text-white/75 transition hover:bg-white/10 hover:text-white">
                All races
              </Link>
              <Link href="/#cities" className="hidden rounded-full px-2.5 py-2 sm:inline-block text-white/75 transition hover:bg-white/10 hover:text-white">
                Cities
              </Link>
            </nav>
          </div>
        </header>

        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-10">
          {children}
        </main>

        <footer className="mt-16 border-t border-white/5">
          <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-8 text-sm text-white/50 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p className="flex items-center gap-2">
              <IconRefresh className="size-4 text-coral-400" />
              Refreshed automatically every day · last update {formatDateTime(generatedAt)} IST
            </p>
            <p>
              Prices can change. Always confirm on the official registration page.
            </p>
          </div>
          <div className="border-t border-white/5">
            <p className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 py-5 text-sm text-white/50 sm:px-6">
              Built by <span className="font-semibold text-white/80">Shubham Sharma</span>
              <span aria-hidden>·</span>
              <a
                href="https://github.com/shubham-3103"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-white/70 transition hover:bg-white/5 hover:text-white"
              >
                <IconGitHub className="size-4" />
                shubham-3103
              </a>
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}

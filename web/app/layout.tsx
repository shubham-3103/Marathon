import type { Metadata } from "next";
import Link from "next/link";
import { Geist } from "next/font/google";
import { generatedAt } from "@/lib/data";
import { formatDateTime } from "@/lib/format";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Marathon Finder India", template: "%s · Marathon Finder India" },
  description: "Upcoming marathons, half marathons, 10K and 5K runs across India, with registration prices.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-stone-50 text-stone-900">
        <header className="border-b border-stone-200 bg-white">
          <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
            <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
              <span aria-hidden className="grid h-7 w-7 place-items-center rounded-md bg-orange-600 text-sm text-white">
                M
              </span>
              Marathon Finder
            </Link>
            <span className="text-xs text-stone-500">India</span>
          </div>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
        <footer className="border-t border-stone-200 py-6 text-center text-xs text-stone-500">
          Updated automatically · last refresh {formatDateTime(generatedAt)} IST. Prices can change — always confirm on the
          official registration page.
        </footer>
      </body>
    </html>
  );
}

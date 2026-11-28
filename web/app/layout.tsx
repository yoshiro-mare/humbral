import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Providers } from "./providers";
import { Dock, TopBar } from "@/components/nav";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Humbral: the internet, as people you trust see it",
  description:
    "Follow the slice of the internet that verified humans actually watch, read and make. Unlock topic channels with x402 on Solana, for people and AI agents.",
};
export const viewport: Viewport = { themeColor: "#171611" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <Providers>
          <TopBar />
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-6 sm:pb-12">{children}</main>
          <footer className="hidden pb-8 text-center sm:block">
            <p className="eyebrow">verified humans · x402 on solana · firecrawl</p>
          </footer>
          <Dock />
        </Providers>
      </body>
    </html>
  );
}

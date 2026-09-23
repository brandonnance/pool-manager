import type { Metadata, Viewport } from "next";
import { League_Gothic, Libre_Franklin } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

// Display + numerals: condensed American gothic of the sports page.
const leagueGothic = League_Gothic({
  variable: "--font-league",
  subsets: ["latin"],
});

// Everything you read or tap.
const libreFranklin = Libre_Franklin({
  variable: "--font-franklin",
  subsets: ["latin"],
});

function siteUrl(): URL {
  try {
    return new URL(process.env.NEXT_PUBLIC_APP_URL || "https://pools.brandon-nance.com");
  } catch {
    return new URL("https://pools.brandon-nance.com");
  }
}

export const metadata: Metadata = {
  // Absolute base for og:image URLs in link previews.
  metadataBase: siteUrl(),
  title: "BN Pools",
  description: "Squares, pick'em, and bracket pools for your group — no spreadsheets, no group-text scorekeeping.",
  openGraph: { siteName: "BN Pools", type: "website", title: "BN Pools", description: "Squares, pick'em, and bracket pools for your group." },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // Enable safe-area-inset CSS vars for iOS
  themeColor: "#1f5c3d",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // Font variables live on <html> so html/body can resolve them.
    <html lang="en" className={`${leagueGothic.variable} ${libreFranklin.variable}`}>
      <body className="font-sans antialiased">
        {children}
        <Toaster position="top-center" />
      </body>
    </html>
  );
}

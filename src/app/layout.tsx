import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import "@/styles/pages.css";
import "@/styles/leaderboard.css";
import "@/styles/router.css";
import "@/styles/integrations.css";
import "@/styles/wallet.css";
import "@/styles/home.css";
import "@/styles/docs.css";
import "@/styles/footer.css";
import "@/styles/token.css";
import WalletProvider from "@/components/wallet/WalletProvider";
import { SITE_URL } from "@/lib/integrations";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // "./" is the address of the page being shown, always on SITE_URL.
  alternates: { canonical: "./" },
  openGraph: { type: "website", siteName: "TRIAGE", url: "./" },
  title: {
    default: "TRIAGE — Next-Generation Systems",
    template: "%s — TRIAGE",
  },
  description: "TRIAGE — Next-Generation Systems",
  icons: { icon: "/assets/img/triage-mark.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#000000",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <WalletProvider>{children}</WalletProvider>
      </body>
    </html>
  );
}

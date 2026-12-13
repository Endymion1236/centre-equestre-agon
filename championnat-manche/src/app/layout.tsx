import type { Metadata, Viewport } from "next";
import { Barlow, Barlow_Condensed } from "next/font/google";
import "./globals.css";
import { Cadre } from "@/components/Cadre";

export const metadata: Metadata = {
  title: { default: "Championnat de la Manche — Pony Games", template: "%s · Championnat de la Manche" },
  description: "Engagements des clubs et horaires des concours du championnat de la Manche de Pony Games.",
  robots: { index: false, follow: false },
  manifest: "/manifest.webmanifest",
  icons: { icon: [{ url: "/icone-192.png", sizes: "192x192" }, { url: "/icone.svg", type: "image/svg+xml" }], apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "Championnat PG", statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#10243f" };

const texte = Barlow({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-texte", display: "swap" });
const affiche = Barlow_Condensed({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-affiche", display: "swap" });

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`${texte.variable} ${affiche.variable}`}>
      <body className="antialiased">
        <Cadre>{children}</Cadre>
      </body>
    </html>
  );
}

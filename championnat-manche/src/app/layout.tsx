import type { Metadata, Viewport } from "next";
import { Barlow, Barlow_Condensed } from "next/font/google";
import "./globals.css";
import { Cadre } from "@/components/Cadre";

export const metadata: Metadata = {
  title: { default: "Championnat de la Manche — Pony Games", template: "%s · Championnat de la Manche" },
  description: "Engagements des clubs et horaires des concours du championnat de la Manche de Pony Games.",
  robots: { index: false, follow: false },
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

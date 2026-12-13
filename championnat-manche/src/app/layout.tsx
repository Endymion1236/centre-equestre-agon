import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Cadre } from "@/components/Cadre";

export const metadata: Metadata = {
  title: { default: "Championnat de la Manche — Pony Games", template: "%s · Championnat de la Manche" },
  description: "Engagements des clubs et horaires des concours du championnat de la Manche de Pony Games.",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#10243f" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body className="antialiased">
        <Cadre>{children}</Cadre>
      </body>
    </html>
  );
}

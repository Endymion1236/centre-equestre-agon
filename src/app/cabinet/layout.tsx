import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Espace comptable",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function CabinetLayout({ children }: { children: React.ReactNode }) {
  return children;
}

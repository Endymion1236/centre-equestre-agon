import type { Metadata } from "next";
import { notFound } from "next/navigation";
import EspaceAssistant from "./EspaceAssistant";

export const metadata: Metadata = {
  title: "Espace assistant du club",
  robots: { index: false, follow: false },
};

export default function PageEspaceAssistant() {
  if (process.env.ASSISTANT_ACCESS_ENABLED !== "true" || process.env.NEXT_PUBLIC_ASSISTANT_ACCESS_UI_ENABLED !== "true") notFound();
  return <EspaceAssistant />;
}

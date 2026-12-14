import { notFound } from "next/navigation";
import { verificationBureauConfig } from "@/lib/assistant-verification-bureau";
import { VerifierAccesBureau } from "./VerifierAccesBureau";
export const dynamic = "force-dynamic";
export default function Page() {
  if (!verificationBureauConfig()) notFound();
  return <VerifierAccesBureau />;
}

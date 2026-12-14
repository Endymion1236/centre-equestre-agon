import { creerVerificationBureau } from "@/lib/assistant-verification-bureau";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = creerVerificationBureau(async () => (await import("@/lib/firebase-admin")).adminAuth);

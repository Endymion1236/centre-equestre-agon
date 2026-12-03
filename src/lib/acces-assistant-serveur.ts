import type { DecodedIdToken } from "firebase-admin/auth";
import type { NextRequest } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";

export const droitsAssistant = () => adminDb.collection("assistant-acces");
export const journalAssistant = () => adminDb.collection("assistant-journal");

export async function verifierSessionAssistant(req: NextRequest): Promise<DecodedIdToken | null> {
  const header = req.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  try {
    return await adminAuth.verifyIdToken(header.slice(7), true);
  } catch {
    return null;
  }
}

import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase-admin";
import { resumeViolationCsp } from "@/lib/csp-rapport";

// ═══════════════════════════════════════════════════════════════════
// POST /api/csp-report — le navigateur signale ce que le bouclier (CSP,
// next.config.ts) a bloqué. Public par nature (le navigateur l'appelle
// seul), donc minimal : un document par jour, directive et domaine bloqué
// (compteur), jamais l'adresse complète ni rien de la page. Collection
// csp-violations, lue dans la console Firebase.
// ═══════════════════════════════════════════════════════════════════

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const texte = (await req.text()).slice(0, 20_000);
    const r = resumeViolationCsp(texte);
    if (!r) return new NextResponse(null, { status: 204 });
    const jour = new Date().toISOString().slice(0, 10);
    const id = createHash("sha256").update(`${jour}|${r.directive}|${r.bloque}`).digest("hex").slice(0, 32);
    await adminDb.collection("csp-violations").doc(id).set({
      jour, directive: r.directive, bloque: r.bloque, page: r.page,
      nombre: FieldValue.increment(1), dernierLe: FieldValue.serverTimestamp(),
    }, { merge: true });
  } catch (e: any) {
    console.warn("[csp-report]", e?.message || e);
  }
  return new NextResponse(null, { status: 204 });
}

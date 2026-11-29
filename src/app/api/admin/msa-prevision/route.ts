/**
 * /api/admin/msa-prevision — données de la prévision des cotisations MSA
 * de l'exploitant (document `msa-prevision/parametres`).
 *
 *   GET  → { parametres } (valeurs des bilans 2025 et 2026 par défaut)
 *   POST { option, exercices, prelevements } → enregistre
 *
 * Auth admin. Le calcul lui-même est dans lib/prevision-msa (pur, testé).
 */
import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { verifyAuth } from "@/lib/api-auth";
import { adminDb } from "@/lib/firebase-admin";
import { messageErreur } from "@/lib/message-erreur";
import { lireParametresMsa, PARAMETRES_MSA_DEFAUT } from "@/lib/prevision-msa-donnees";

export const dynamic = "force-dynamic";
const ref = () => adminDb.collection("msa-prevision").doc("parametres");

export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  try {
    const snap = await ref().get();
    return NextResponse.json({ parametres: snap.exists ? lireParametresMsa(snap.data()) : PARAMETRES_MSA_DEFAUT, enregistre: snap.exists },
      { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return NextResponse.json({ error: messageErreur(e) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Données absentes" }, { status: 400 });
  try {
    const parametres = lireParametresMsa(body);
    await ref().set({ ...parametres, majLe: FieldValue.serverTimestamp(), majPar: (auth as any)?.email || (auth as any)?.uid || null });
    return NextResponse.json({ ok: true, parametres });
  } catch (e) {
    return NextResponse.json({ error: messageErreur(e) }, { status: 500 });
  }
}

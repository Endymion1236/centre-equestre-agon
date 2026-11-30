/**
 * /api/admin/projet-trois-ans — hypothèses du projet à trois ans
 * (document `projet-trois-ans/hypotheses`).
 *
 *   GET  → { hypotheses, enregistre }
 *   POST { …hypotheses } → enregistre (relues et bornées par lireHypotheses)
 *
 * Auth admin. Le calcul est dans lib/projet-trois-ans (pur, testé).
 */
import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { verifyAuth } from "@/lib/api-auth";
import { adminDb } from "@/lib/firebase-admin";
import { messageErreur } from "@/lib/message-erreur";
import { HYPOTHESES_DEFAUT, lireHypotheses } from "@/lib/projet-trois-ans";

export const dynamic = "force-dynamic";
const ref = () => adminDb.collection("projet-trois-ans").doc("hypotheses");

export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  try {
    const snap = await ref().get();
    return NextResponse.json({ hypotheses: snap.exists ? lireHypotheses(snap.data()) : HYPOTHESES_DEFAUT, enregistre: snap.exists },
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
    const hypotheses = lireHypotheses(body);
    await ref().set({ ...hypotheses, majLe: FieldValue.serverTimestamp(), majPar: (auth as any)?.email || (auth as any)?.uid || null });
    return NextResponse.json({ ok: true, hypotheses });
  } catch (e) {
    return NextResponse.json({ error: messageErreur(e) }, { status: 500 });
  }
}

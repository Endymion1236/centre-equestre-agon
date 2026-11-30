/**
 * /api/admin/projet-trois-ans — hypothèses du projet à trois ans
 * (document `projet-trois-ans/hypotheses`).
 *
 *   GET  → { hypotheses, enregistre, achats } — achats : immobilisations
 *          déjà payées depuis le 1er juillet 2026, lues dans Dépenses
 *          (lib/projet-immobilisations), jamais enregistrées avec le projet.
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
import { immobilisationsDesDepenses, type LigneImmobilisation } from "@/lib/projet-immobilisations";

/** Début de l'exercice projeté : les achats d'avant sont déjà dans le bilan. */
const DEBUT_PROJET = "2026-07";

async function achatsDuClub() {
  const ds = await adminDb.collection("depenses").where("mois", ">=", DEBUT_PROJET).get();
  const lignes = ds.docs.map((d) => ({ ...(d.data() as any), id: d.id }) as LigneImmobilisation)
    .filter((l) => l.immobilisation || l.poste === "Immobilisation — à amortir");
  // Pièce de chaque ligne (montant HT) : par paquets de 30 (limite de « in »).
  const extraction = new Map<string, any>();
  for (let i = 0; i < lignes.length; i += 30) {
    const ids = lignes.slice(i, i + 30).map((l) => l.id);
    const ps = await adminDb.collection("justificatifs").where("depenseId", "in", ids).get();
    for (const p of ps.docs) { const x = p.data() as any; if (!x.retire && x.extraction) extraction.set(x.depenseId, x.extraction); }
  }
  return immobilisationsDesDepenses(lignes.map((l) => ({ ...l, extraction: extraction.get(l.id) || null })));
}

export const dynamic = "force-dynamic";
const ref = () => adminDb.collection("projet-trois-ans").doc("hypotheses");

export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  try {
    const [snap, achats] = await Promise.all([
      ref().get(),
      achatsDuClub().catch((e) => { console.warn("[projet-trois-ans] achats illisibles", e); return null; }),
    ]);
    return NextResponse.json({ hypotheses: snap.exists ? lireHypotheses(snap.data()) : HYPOTHESES_DEFAUT, enregistre: snap.exists, achats },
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

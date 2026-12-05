import { FieldValue } from "firebase-admin/firestore";
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { estEmailAdmin } from "@/lib/admin-emails";
import { creneauLectureAssistant, inscritsLectureAssistant, peutLireInscritsAssistant, peutLirePlanningAssistant, periodePlanningValide } from "@/lib/acces-assistant";
import { droitsAssistant, journalAssistant, verifierSessionAssistant } from "@/lib/acces-assistant-serveur";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const headers = { "Cache-Control": "private, no-store" };
  if (process.env.ASSISTANT_ACCESS_ENABLED !== "true") {
    return NextResponse.json({ error: "Fonction indisponible." }, { status: 404, headers });
  }
  const identite = await verifierSessionAssistant(req);
  if (!identite) return NextResponse.json({ error: "Non authentifié." }, { status: 401, headers });

  const inclureInscrits = req.nextUrl.searchParams.get("inclure") === "inscrits";
  const debut = req.nextUrl.searchParams.get("du") ?? "";
  const fin = req.nextUrl.searchParams.get("au") ?? "";
  if (!periodePlanningValide(debut, fin)) {
    return NextResponse.json({ error: "Période invalide (14 jours inclus au maximum)." }, { status: 400, headers });
  }

  try {
    const droit = droitsAssistant().doc(identite.uid);
    const audit = journalAssistant().doc();
    const periode = adminDb.collection("creneaux").where("date", ">=", debut).where("date", "<=", fin)
      .orderBy("date").limit(201);
    const resultat = await adminDb.runTransaction(async tx => {
      const grant = (await tx.get(droit)).data();
      if (estEmailAdmin(identite.email) || !peutLirePlanningAssistant(identite, grant)) return null;
      if (inclureInscrits && !peutLireInscritsAssistant(identite, grant)) return null;
      const snapshot = await tx.get(periode);
      if (snapshot.size > 200) return { tropDeCreneaux: true as const };
      tx.set(audit, { action: inclureInscrits ? "lecture-inscrits" : "lecture-planning", acteur: identite.uid, du: debut, au: fin,
        nombre: snapshot.size, date: FieldValue.serverTimestamp() });
      return { creneaux: snapshot.docs.map(doc => {
        const data = doc.data();
        const creneau = creneauLectureAssistant(doc.id, data);
        return inclureInscrits ? { ...creneau, inscrits: inscritsLectureAssistant(data.enrolled) } : creneau;
      }) };
    });
    if (!resultat) return NextResponse.json({ error: "Accès planning non autorisé." }, { status: 403, headers });
    if ("tropDeCreneaux" in resultat) {
      return NextResponse.json({ error: "Choisir une période plus courte." }, { status: 422, headers });
    }
    return NextResponse.json(resultat, { headers });
  } catch {
    return NextResponse.json({ error: "Impossible de lire le planning." }, { status: 500, headers });
  }
}

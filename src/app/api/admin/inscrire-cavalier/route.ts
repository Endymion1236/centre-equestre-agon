import { NextRequest, NextResponse } from "next/server";
import { verifyAuth } from "@/lib/api-auth";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { lireOccupationsBureau } from "@/lib/assistant-occupation-bureau";
import { chevauche, creneauxEnConflit, type CreneauHoraire } from "@/lib/conflit-horaire";
import { toParisDateString } from "@/lib/date-local";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
const estId = (v: unknown): v is string => typeof v === "string" && /^[-_a-zA-Z0-9]{1,128}$/.test(v);
const erreur = (code: string, status = 409) => NextResponse.json({ code }, { status, headers });

/** Même action que Cavaliers → Inscrire : place seulement, sans commande ni notification. */
export async function POST(req: NextRequest) {
  const { creneauId, childId, familyId, origine, meta } = (await req.json().catch(() => null)) ?? {};
  const planning = origine === "planning-test", montoir = origine === "montoir-test";
  if (origine !== undefined && !planning && !montoir) return erreur("demande_invalide", 400);
  if ((planning || montoir) &&
      (process.env.ASSISTANT_BUREAU_RESERVATION_TEST !== "1" ||
       process.env.ASSISTANT_BUREAU_PILOTE !== "1" ||
       adminAuth.app.options.projectId !== "demo-club-assistant" ||
       process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:18080" ||
       process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:19099"))
    return erreur("indisponible", 404);
  const agent = await verifyAuth(req, montoir ? { staffOnly: true } : { adminOnly: true });
  if (agent instanceof NextResponse) return agent;
  if ((planning || montoir) &&
      (agent.email_verified !== true || (agent.admin !== true && !(montoir && agent.moniteur === true))))
    return erreur("interdit", 403);
  const detail: Record<string, string | boolean> = {};
  if (planning || montoir) {
    const source = meta?.paymentSource;
    if (["forfait", "card", "rattrapage", "offert", "institutionnel"].includes(source)) detail.paymentSource = source;
    if (source === "institutionnel") detail.institutional = true;
    if (estId(meta?.cardId)) detail.cardId = meta.cardId;
    if (estId(meta?.forfaitId)) detail.forfaitId = meta.forfaitId;
    if (planning && typeof meta?.stageKey === "string" && meta.stageKey.length <= 200)
      detail.stageKey = meta.stageKey;
    if (planning && meta?.preinscription === true) detail.preinscription = true;
  }
  if (!estId(creneauId) || !estId(childId) || !estId(familyId))
    return erreur("demande_invalide", 400);

  const creneaux = adminDb.collection("creneaux");
  const cible = creneaux.doc(creneauId);
  try {
    const resultat = await adminDb.runTransaction(async tx => {
      const [slot, famille] = await tx.getAll(cible, adminDb.collection("families").doc(familyId));
      const data = slot.data();
      if (!data || typeof data.date !== "string" || data.date < toParisDateString() ||
          !/^\d{4}-\d{2}-\d{2}$/.test(data.date) ||
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(data.startTime) ||
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(data.endTime) || data.startTime >= data.endTime ||
          data.annule === true || data.cancelled === true ||
          (data.status != null && data.status !== "planned")) return "creneau_indisponible";

      const enfants: unknown = famille.get("children");
      const enfant = Array.isArray(enfants) ? enfants.find(e => e?.id === childId) : null;
      const childName = [enfant?.firstName, enfant?.lastName]
        .filter(n => typeof n === "string").join(" ").trim();
      if (!famille.exists || famille.get("status") === "merged" || !enfant || !childName)
        return "cavalier_introuvable";

      const enrolled: unknown = data.enrolled ?? [];
      if (!Array.isArray(enrolled) || (data.enrolledCount != null && data.enrolledCount !== enrolled.length))
        return "capacite_a_verifier";
      const existante = enrolled.find(e => e?.childId === childId);
      if (existante && !((planning || montoir) && existante.preinscription === true && detail.preinscription !== true))
        return "deja_inscrit";
      const reste = existante ? enrolled.filter(e => e?.childId !== childId) : enrolled;
      const occupations = await lireOccupationsBureau(adminDb, tx, childId);
      if (occupations.some(o => o.id === creneauId || chevauche(o, data))) return "conflit";
      const capacite = data.maxPlaces ?? 8;
      if (!Number.isSafeInteger(capacite) || capacite < 1) return "capacite_a_verifier";
      if (!planning && reste.length >= capacite) return "complet";

      const memeJour = await tx.get(creneaux.where("date", "==", data.date).limit(301));
      const horaires: CreneauHoraire[] = memeJour.docs.map(s => ({ ...s.data(), id: s.id }));
      if (memeJour.size >= 301) return "verification_indisponible";
      if (creneauxEnConflit(childId, { ...data, id: slot.id }, horaires).length) return "conflit";

      const parent = famille.get("parentName");
      const entree = { ...detail, childId, familyId, childName,
        familyName: typeof parent === "string" ? parent : "", enrolledAt: new Date().toISOString() };
      tx.update(cible, { enrolled: [...reste, entree], enrolledCount: reste.length + 1 });
      return "inscrit";
    });
    return resultat === "inscrit" ? NextResponse.json({ ok: true }, { headers }) : erreur(resultat);
  } catch {
    return erreur("verification_indisponible", 503);
  }
}

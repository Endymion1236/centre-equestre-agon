import { FieldValue, type DocumentSnapshot, type Firestore, type Transaction } from "firebase-admin/firestore";
import { refOccupationBureau } from "./assistant-occupation-bureau";

const idValide = (valeur: unknown): valeur is string =>
  typeof valeur === "string" && /^[-_a-zA-Z0-9]{1,128}$/.test(valeur);
const lotValide = (valeur: unknown): valeur is string[] =>
  Array.isArray(valeur) && valeur.length === 4 && valeur.every(idValide) && new Set(valeur).size === 4;
export const DUREE_RETENUE_BUREAU_MS = 30 * 60 * 1000;

export async function relireLotBureau(
  db: Firestore, tx: Transaction, dossier: DocumentSnapshot, seances: DocumentSnapshot[],
) {
  const enfant: unknown = dossier.get("childId"), ids: unknown = dossier.get("creneauIds");
  const marqueurs: unknown = dossier.get("marqueurs");
  if (!idValide(enfant) || !lotValide(ids) || !lotValide(marqueurs) ||
      seances.length !== ids.length || seances.some((s, i) => s.id !== ids[i])) return null;
  const indexRef = refOccupationBureau(db, enfant);
  const index = await tx.get(indexRef), places: unknown = index.get("places");
  if (index.get("dossierId") !== dossier.id || !Array.isArray(places) || places.length !== 4 ||
      !places.every((p, i) => p?.id === ids[i] && p.marqueur === marqueurs[i])) return null;
  const restants: unknown[][] = [];
  for (const [i, s] of seances.entries()) {
    const liste: unknown = s.get("enrolled");
    if (!Array.isArray(liste) || s.get("enrolledCount") !== liste.length ||
        liste.filter(e => e?.occupationBureau === marqueurs[i]).length !== 1) return null;
    restants.push(liste.filter(e => e?.occupationBureau !== marqueurs[i]));
  }
  return { indexRef, marqueurs, restants };
}

export async function libererLotBureauSansCommande(
  db: Firestore, tx: Transaction, dossier: DocumentSnapshot, seances: DocumentSnapshot[],
  lot: NonNullable<Awaited<ReturnType<typeof relireLotBureau>>>, raison: "manuelle" | "expiree",
): Promise<boolean> {
  const prefix = "assistant-bureau-" + dossier.id;
  const traces = await tx.getAll(db.collection("payments").doc(prefix),
    ...seances.map((_, i) => db.collection("reservations").doc(prefix + "-" + i)),
    ...lot.marqueurs.map(m => db.collection("assistant-planning-inscrits").doc(m)));
  if (traces.some(d => d.exists)) return false;
  seances.forEach((s, i) => tx.update(s.ref, { enrolled: lot.restants[i], enrolledCount: lot.restants[i].length }));
  tx.delete(lot.indexRef);
  tx.update(dossier.ref, { statutInscription:"aucune_place_reservee", marqueurs:FieldValue.delete(),
    expireRetenueMs:FieldValue.delete(), libereLe:FieldValue.serverTimestamp(), motifLiberation:raison });
  return true;
}

async function firestoreDeRecette() {
  if (process.env.ASSISTANT_BUREAU_PILOTE !== "1" || process.env.ASSISTANT_BUREAU_RESERVATION_TEST !== "1" ||
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== "demo-club-assistant" ||
      process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:18080" ||
      process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:19099") return null;
  const { adminAuth, adminDb } = await import("./firebase-admin");
  return adminAuth.app.options.projectId === "demo-club-assistant" ? adminDb : null;
}

/** Point d’entrée serveur de recette, indépendant de la durée d’un accès opérateur.
 * Pas de cron ni d’exécution en production depuis ce module. */
export async function expirerRetenueBureauRecette(cle: string, maintenant = new Date()) {
  const db = await firestoreDeRecette();
  if (!db) return "indisponible";
  const heure = maintenant.getTime();
  if (!/^[a-f0-9]{64}$/.test(cle) || !Number.isSafeInteger(heure)) return "a_verifier";
  return db.runTransaction(async tx => {
    const dossier = await tx.get(db.collection("assistant-bureau-dossiers").doc(cle));
    if (dossier.get("statutInscription") !== "places_retenues") return "sans_action";
    const e = dossier.get("expireRetenueMs"), ids: unknown = dossier.get("creneauIds");
    if (!Number.isSafeInteger(e) || e <= 0 || !lotValide(ids)) return "a_verifier";
    if (heure < e) return "encore_active";
    const seances = await tx.getAll(...ids.map(i => db.collection("creneaux").doc(i)));
    const lot = await relireLotBureau(db, tx, dossier, seances);
    if (!lot || !await libererLotBureauSansCommande(db, tx, dossier, seances, lot, "expiree"))
      return "a_verifier";
    return "liberee";
  });
}


/** Dans l’émulateur : repère les lots échus puis chaque transaction refait
 * toutes les lectures. Renvoie les références à vérifier, sans les effacer. */
export async function balayerRetenuesBureauRecette(maintenant = new Date()) {
  const db = await firestoreDeRecette();
  const heure = maintenant.getTime();
  if (!db || !Number.isSafeInteger(heure)) return null;
  const lots = await db.collection("assistant-bureau-dossiers")
    .where("expireRetenueMs", "<=", heure).orderBy("expireRetenueMs").limit(100).get();
  const bilan = { examinees: lots.size, liberees: 0, aVerifier: [] as string[] };
  for (const lot of lots.docs) {
    try {
      const r = await expirerRetenueBureauRecette(lot.id, maintenant);
      if (r === "liberee") bilan.liberees++;
      if (r === "a_verifier" || r === "indisponible") bilan.aVerifier.push(lot.id);
    } catch {
      bilan.aVerifier.push(lot.id);
    }
  }
  return bilan;
}

import { FieldValue, Timestamp, type Firestore, type Transaction, type DocumentReference } from "firebase-admin/firestore";
import { hashCloture, hashEncaissement, verifyEncaissementHash } from "./compta-hash";
import { debutPremiereSeanceStage } from "./assistant-debut-stage";
import { calculerSyntheseCloture } from "../app/admin/comptabilite/cloture-journaliere/cloture-utils";

const isoJour = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", dateStyle: "short" });
export const jourCaisseParis = (date: Date) => isoJour.format(date);
export const refJournalAtelier = (db: Firestore) => db.collection("assistant-journal-technique").doc("caisse");
export class RefusJournalAtelier extends Error {
  constructor(public readonly raison: "jour_clos" | "apercu_modifie" | "journal_a_verifier" | "atelier_inactif" | "date_invalide") {
    super(raison);
  }
}
function bornes(jour: string) {
  const d = debutPremiereSeanceStage([{ date: jour, startTime: "00:00" }]);
  if (d === undefined) throw new RefusJournalAtelier("date_invalide");
  const minuitUtc = Date.parse(jour + "T00:00:00Z");
  const demain = new Date(minuitUtc + 86400000).toISOString().slice(0, 10);
  const fin = debutPremiereSeanceStage([{ date: demain, startTime: "00:00" }]);
  if (fin === undefined) throw new RefusJournalAtelier("date_invalide");
  return [Timestamp.fromMillis(d), Timestamp.fromMillis(fin)] as const;
}

export async function preparerEcritureJournalAtelier(
  db: Firestore, tx: Transaction, ref: DocumentReference, data: Parameters<typeof hashEncaissement>[0] & Record<string, unknown>, date: Date,
) {
  const verrou = refJournalAtelier(db);
  const tete = (await tx.get(verrou)).data();
  if (tete?.actif !== true) throw new RefusJournalAtelier("atelier_inactif");
  const jour = jourCaisseParis(date);
  const z = await tx.get(db.collection("cloturesJournalieres").where("date", "==", jour).limit(1));
  if (!z.empty) throw new RefusJournalAtelier("jour_clos");
  const position = tete.position ?? 0;
  const previousHash = tete.hash ?? null;
  if (!Number.isSafeInteger(position) || position < 0 || !Number.isSafeInteger(position + 1) ||
      (position === 0 ? previousHash !== null : typeof previousHash !== "string" || !/^[a-f0-9]{64}$/.test(previousHash))) {
    throw new RefusJournalAtelier("journal_a_verifier");
  }
  // Aucun vieux journal n'est repris sans établir et auditer son point de départ.
  if (!position && !(await tx.get(db.collection("encaissements").limit(1))).empty) {
    throw new RefusJournalAtelier("journal_a_verifier");
  }
  const hash = await hashEncaissement({ ...data, previousHash: previousHash ?? undefined });
  return () => {
    tx.create(ref, { ...data, date: Timestamp.fromDate(date), hash, previousHash, positionJournalAtelier: position + 1 });
    tx.update(verrou, { hash, position: position + 1, dernierId: ref.id });
  };
}

export async function cloreJournalAtelier(
  db: Firestore, jour: string, idsVus: string[], acteur: { uid: string; email?: string },
  maintenant = new Date(),
) {
  const [debut, fin] = bornes(jour);
  if (jour > jourCaisseParis(maintenant)) throw new RefusJournalAtelier("date_invalide");
  const verrou = refJournalAtelier(db);
  const clotures = db.collection("cloturesJournalieres");
  return db.runTransaction(async tx => {
    const tete = (await tx.get(verrou)).data();
    if (tete?.actif !== true) throw new RefusJournalAtelier("atelier_inactif");
    if (!(await tx.get(clotures.where("date", "==", jour).limit(1))).empty) throw new RefusJournalAtelier("jour_clos");
    const derniere = (await tx.get(clotures.orderBy("numero", "desc").limit(1))).docs[0]?.data();
    const snap = await tx.get(db.collection("encaissements").where("date", ">=", debut).where("date", "<", fin).limit(501));
    if (snap.size > 500) throw new RefusJournalAtelier("journal_a_verifier");
    const ids = snap.docs.map(d => d.id);
    if (JSON.stringify([...ids].sort()) !== JSON.stringify([...idsVus].sort())) throw new RefusJournalAtelier("apercu_modifie");
    const lignes = snap.docs.map(d => d.data());
    for (const e of lignes) {
      if (!Number.isSafeInteger(e.positionJournalAtelier) || !Number.isFinite(e.montant) ||
          typeof e.hash !== "string" || !(await verifyEncaissementHash(e as Parameters<typeof hashEncaissement>[0], e.hash))) {
        throw new RefusJournalAtelier("journal_a_verifier");
      }
    }
    const s = calculerSyntheseCloture(lignes);
    const numero = (derniere?.numero ?? 0) + 1;
    const previousClotureHash = derniere?.hash ?? null;
    if (!Number.isSafeInteger(numero) || numero < 1 || (derniere && typeof previousClotureHash !== "string")) {
      throw new RefusJournalAtelier("journal_a_verifier");
    }
    const encaissementHashes: string[] = lignes.map(e => e.hash);
    const payload = { date: jour, numero, totauxParMode: s.totauxParMode, totalGeneral: s.totalGeneral, encaissementHashes };
    const hash = await hashCloture({ ...payload, previousClotureHash: previousClotureHash ?? undefined });
    tx.create(clotures.doc("atelier_" + jour), { ...payload, hash, previousClotureHash,
      clotureParUid: acteur.uid, clotureParEmail: acteur.email ?? "", createdAt: FieldValue.serverTimestamp(),
      encaissementIds: ids, nbOperations: s.recettesDuJour.length, nbMouvementsTresorerie: s.mouvementsTresorerie.length,
      totalTresorerie: s.totalTresorerie, positionJournalAtelier: tete.position ?? 0 });
    tx.update(verrou, { derniereCloture: jour });
    return { numero };
  });
}

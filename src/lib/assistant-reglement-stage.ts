import { FieldValue, type Firestore, type Transaction } from "firebase-admin/firestore";
import { CGV_STAGES_VERSION } from "./cgv-clauses";
import { DEMANDES_STAGE_ASSISTANT } from "./assistant-inscription-stage";

const refValide = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const paiementAssistant = /^asst_[a-f0-9]{64}$/;
const centimes = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) : NaN;
type Refus = "commande_non_autorisee" | "montant_incorrect" | "places_absentes" | "place_expiree" | "encaissement_non_confirme";
type Erreur = { ok: false; raison: Refus };
const refus = (raison: Refus): Erreur => ({ ok: false, raison });

/** Lit la même commande, la demande attestée et tous ses créneaux sous un seul snapshot. */
async function lireDossier(db: Firestore, tx: Transaction, paiementId: string, familyId?: string) {
  const ref = db.collection("payments").doc(paiementId);
  const p = (await tx.get(ref)).data();
  if (!p || p.source !== "assistant-stage" || !refValide(p.familyId) ||
    (familyId !== undefined && p.familyId !== familyId) ||
    !refValide(p.assistantDemandeId) || typeof p.assistantEmpreinte !== "string" ||
    !Array.isArray(p.items) || p.items.length !== 1) return null;
  const item = p.items[0];
  const ids = item?.creneauIds;
  if (!refValide(item?.childId) || item?.activityType !== "stage" ||
    !Array.isArray(ids) || !ids.length || ids.length > 7 || !ids.every(refValide) || new Set(ids).size !== ids.length) return null;
  const d = (await tx.get(db.collection(DEMANDES_STAGE_ASSISTANT).doc(p.assistantDemandeId))).data();
  if (!d || d.qualification !== "inscription-explicite-verifiee" || d.familyId !== p.familyId ||
    d.childId !== item.childId || d.resultat?.paiementId !== ref.id || d.resultat.empreinte !== p.assistantEmpreinte ||
    !Array.isArray(d.creneauIds) || d.creneauIds.length !== ids.length || !d.creneauIds.every(refValide) ||
    [...d.creneauIds].sort().join(",") !== [...ids].sort().join(",") ||
    !Number.isSafeInteger(d.prixTtcCentimes) || d.prixTtcCentimes <= 0 ||
    d.cgvVersion !== CGV_STAGES_VERSION || p.cgvVersion !== d.cgvVersion ||
    p.cgvAnnulationAcceptee !== true || p.cgvAnnulationAccepteeAt !== d.accepteeLe ||
    !Array.isArray(d.joursAcceptes) || d.joursAcceptes.length !== ids.length ||
    !Array.isArray(item.stageDates) || item.stageDates.length !== ids.length ||
    centimes(p.totalTTC) !== d.prixTtcCentimes || centimes(item.priceTTC) !== d.prixTtcCentimes) return null;
  const expireLe = typeof d.resultat.expireLe === "string" ? d.resultat.expireLe : "";
  if (!Number.isFinite(Date.parse(expireLe))) return null;

  const places = (await tx.getAll(...ids.map(id => db.collection("creneaux").doc(id)))).map(snap => {
    const c = snap.data();
    const list: unknown[] = Array.isArray(c?.enrolled) ? c.enrolled : [];
    const liees = list.filter((e: any) => e?.childId === item.childId && e?.familyId === p.familyId &&
      e?.assistantDemandeId === p.assistantDemandeId && e?.assistantPaiementId === ref.id);
    const entree: any = liees.length === 1 ? liees[0] : null;
    const consignes = d.joursAcceptes.filter((j: any) => j?.id === snap.id);
    // stageDates est aligné sur creneauIds, et les deux doivent encore
    // correspondre à ce que le foyer a approuvé au dépôt de la demande.
    const j = consignes.length === 1 ? consignes[0] : null;
    const dateFacturee = item.stageDates[ids.indexOf(snap.id)];
    const active = c && j && dateFacturee && c.activityType === "stage" &&
      c.stageGroupId === d.stageGroupId && c.activityId === d.activiteId && c.activityTitle === d.titreAccepte &&
      c.annule !== true && c.cancelled !== true && c.surDemande !== true &&
      c.date === j.date && c.startTime === j.startTime && c.endTime === j.endTime &&
      dateFacturee.date === j.date && dateFacturee.startTime === j.startTime && dateFacturee.endTime === j.endTime;
    return { ref: snap.ref, list, entree: active ? entree : null };
  });
  return { ref, p, d, expireLe, places };
}

/**
 * Contrôle serveur avant tout règlement d'une commande assistant.
 * Ne lance aucun checkout. L'appelant devra garantir que la session du
 * prestataire ne peut pas encaisser au-delà de la retenue (y compris les
 * paiements en vol). Jamais d'appel direct depuis un navigateur.
 */
export async function verifierReglementStageAssistant(
  db: Firestore, paiementId: string, familyIdAuthentifie: string, montantCentimes: number, maintenant = new Date(),
): Promise<Erreur | { ok: true; montantCentimes: number; expireLe: string }> {
  if (!paiementAssistant.test(paiementId) || !refValide(familyIdAuthentifie)) return refus("commande_non_autorisee");
  return db.runTransaction(async tx => {
    const f = await lireDossier(db, tx, paiementId, familyIdAuthentifie);
    if (!f || f.p.status !== "pending" || f.p.paidAmount !== 0) return refus("commande_non_autorisee");
    if (f.d.prixTtcCentimes !== montantCentimes) return refus("montant_incorrect");
    if (!(Date.parse(f.expireLe) > maintenant.getTime())) return refus("place_expiree");
    if (f.places.some(c => c.entree?.pending !== true || c.entree.holdUntil !== f.expireLe)) return refus("places_absentes");
    return { ok: true, montantCentimes: f.d.prixTtcCentimes, expireLe: f.expireLe };
  });
}

/**
 * Finalise seulement un encaissement déjà authentifié et enregistré par le
 * futur parcours de règlement. Cette fonction ne mesure ni ne réalise un
 * encaissement ; paidAmount est lu à la source, pas de l'appelant.
 * Ne recrée aucune place et n'envoie aucun message.
 */
export async function confirmerReglementStageAssistant(
  db: Firestore, paiementId: string, maintenant = new Date(),
): Promise<Erreur | { ok: true; confirmees: number; rejoue: boolean }> {
  if (!paiementAssistant.test(paiementId)) return refus("commande_non_autorisee");
  return db.runTransaction(async tx => {
    const f = await lireDossier(db, tx, paiementId);
    if (!f) return refus("commande_non_autorisee");
    // Pas d'acompte dans le premier périmètre : ne jamais confirmer sur une fraction du prix.
    if (f.p.status !== "paid" || centimes(f.p.paidAmount) !== f.d.prixTtcCentimes) return refus("encaissement_non_confirme");
    if (f.p.assistantPlacesConfirmeesLe) {
      return f.places.every(c => c.entree && c.entree.pending !== true)
        ? { ok: true, confirmees: f.places.length, rejoue: true }
        : refus("places_absentes");
    }
    if (!(Date.parse(f.expireLe) > maintenant.getTime())) return refus("place_expiree");
    if (f.places.some(c => c.entree?.pending !== true || c.entree.holdUntil !== f.expireLe)) return refus("places_absentes");
    for (const c of f.places) {
      tx.update(c.ref, { enrolled: c.list.map(e => {
        if (e !== c.entree) return e;
        const { pending, holdUntil, ...confirmee } = c.entree;
        return confirmee;
      }) });
    }
    tx.update(f.ref, { assistantPlacesConfirmeesLe: FieldValue.serverTimestamp() });
    tx.create(db.collection("assistant-journal").doc(f.ref.id + "_confirmee"), {
      action: "reservation-stage-confirmee", demandeId: f.p.assistantDemandeId, nombre: f.places.length, date: FieldValue.serverTimestamp(),
    });
    return { ok: true, confirmees: f.places.length, rejoue: false };
  });
}

/** Après enregistrement comptable : conserve l'argent reçu et signale tout refus au bureau. */
export async function traiterReglementStageAssistant(
  db: Firestore, paiementId: string, maintenant = new Date(),
): Promise<Erreur | { ok: true; confirmees: number; rejoue: boolean }> {
  let decision: Awaited<ReturnType<typeof confirmerReglementStageAssistant>>;
  try {
    decision = await confirmerReglementStageAssistant(db, paiementId, maintenant);
  } catch {
    // Une erreur de lecture/écriture ne doit ni confirmer la réservation, ni
    // annuler un encaissement que le prestataire a déjà attesté.
    decision = refus("commande_non_autorisee");
  }
  if (decision.ok) return decision;
  const raison = decision.raison;
  const ref = db.collection("payments").doc(paiementId);
  await db.runTransaction(async tx => {
    const d = (await tx.get(ref)).data();
    if (!d || d.source !== "assistant-stage" || d.assistantPlacesConfirmeesLe ||
      (d.needsReview === true && d.assistantRevueMotif === raison)) return;
    tx.update(ref, { needsReview: true, assistantRevueMotif: raison, assistantRevueLe: FieldValue.serverTimestamp() });
  });
  return decision;
}

import type { Auth } from "firebase-admin/auth";
import { FieldValue, Timestamp, type Firestore, type Transaction } from "firebase-admin/firestore";
import { preparerFactureCheque } from "./invoice-number";
import { preparerEcritureJournalAtelier, RefusJournalAtelier } from "./assistant-journal-transaction";
import { atelierJournalCaisseServeur } from "./assistant-atelier-serveur";
import { hashEncaissement } from "./compta-hash";
import { debutPremiereSeanceStage } from "./assistant-debut-stage";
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
  const premierDebut = debutPremiereSeanceStage(d.joursAcceptes);
  if (!Number.isFinite(Date.parse(expireLe)) || premierDebut === undefined) return null;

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
  return { ref, p, d, expireLe, premierDebut, places };
}

type Dossier = NonNullable<Awaited<ReturnType<typeof lireDossier>>>;

function decisionPlaces(f: Dossier, maintenant: Date): "place_expiree" | "places_absentes" | null {
  if (!(Math.min(Date.parse(f.expireLe), f.premierDebut) > maintenant.getTime())) return "place_expiree";
  if (f.places.some(c => c.entree?.pending !== true || c.entree.holdUntil !== f.expireLe)) return "places_absentes";
  return null;
}

function confirmerPlaces(tx: Transaction, f: Dossier) {
  for (const c of f.places) {
    tx.update(c.ref, { enrolled: c.list.map(e => {
      if (e !== c.entree) return e;
      const { pending, holdUntil, ...confirmee } = c.entree;
      return confirmee;
    }) });
  }
}

type DecisionCheque = "confirme" | "a_verifier";
type MotifCheque = "montant_incorrect" | "place_expiree" | "places_absentes" | null;
type RetourCheque =
  | { ok: true; decision: DecisionCheque; motif: MotifCheque; encaissementId: string; invoiceNumber: string | null; rejoue: boolean }
  | { ok: false; raison: "interdit" | "saisie_invalide" | "commande_non_autorisee" | "recu_a_verifier" | "jour_clos" | "journal_a_verifier" };

export async function verifierGestionnaireChequeStageAssistant(auth: Auth, jeton: string) {
  const agent = await auth.verifyIdToken(jeton, true).catch(() => null);
  return agent && refValide(agent.uid) && agent.admin === true && agent.email_verified === true &&
    !agent.assistantDedie && !agent.moniteur && !agent.service && agent.firebase.sign_in_provider !== "anonymous" ? agent : null;
}

/**
 * Réception bureau, raccordée uniquement dans l’atelier local. « Chèque annoncé » n'appelle jamais
 * cette fonction. Seule l'attestation physique d'un gestionnaire authentifié
 * consigne la réception. Elle n'initie aucune remise bancaire ni aucun email.
 */
export async function consignerChequePhysiqueStageAssistant(
  db: Firestore, auth: Auth, jeton: string, paiementId: string,
  recu: unknown, horloge = () => new Date(),
): Promise<RetourCheque> {
  const agent = await verifierGestionnaireChequeStageAssistant(auth, jeton);
  if (!agent) return { ok: false, raison: "interdit" };
  if (!paiementAssistant.test(paiementId) || !recu || typeof recu !== "object") return { ok: false, raison: "saisie_invalide" };
  const { attesteReceptionPhysique, montantCentimes, reference } = recu as Record<string, unknown>;
  if (attesteReceptionPhysique !== true || typeof montantCentimes !== "number" || !Number.isSafeInteger(montantCentimes) ||
      montantCentimes <= 0 ||
      typeof reference !== "string" || !/^[A-Z0-9][A-Z0-9 _.-]{0,39}$/i.test(reference.trim())) {
    return { ok: false, raison: "saisie_invalide" };
  }
  const referenceCheque = reference.trim().toUpperCase();
  const ledger = db.collection("encaissements");
  // Une seule réception pilotée par pro forma ; une correction ou un deuxième
  // chèque se traite au bureau, pas par un second clic.
  const recuRef = ledger.doc(`asst_cheque_${paiementId.slice(5)}`);
  return db.runTransaction<RetourCheque>(async tx => {
    const maintenant = horloge();
    if (!Number.isFinite(maintenant.getTime())) return { ok: false, raison: "saisie_invalide" };
    const f = await lireDossier(db, tx, paiementId);
    if (!f || f.d.moyen !== "cheque") return { ok: false, raison: "commande_non_autorisee" };
    const existant = (await tx.get(recuRef)).data();
    const recuCommande = f.p.assistantReceptionCheque;
    if (existant || recuCommande) {
      if (recuCommande?.id !== recuRef.id || existant?.source !== "assistant-cheque" ||
          existant?.paymentId !== paiementId || existant?.familyId !== f.p.familyId ||
          existant?.ref !== referenceCheque || centimes(existant?.montant) !== montantCentimes ||
          (recuCommande.decision !== "a_verifier" && recuCommande.decision !== "confirme")) {
        return { ok: false, raison: "recu_a_verifier" };
      }
      const invoiceNumber = typeof f.p.invoiceNumber === "string" && f.p.assistantFacture ? f.p.invoiceNumber : null;
      if (recuCommande.decision === "confirme" && !invoiceNumber) return { ok: false, raison: "recu_a_verifier" };
      return { ok: true, decision: recuCommande.decision, motif: recuCommande.motif, encaissementId: recuRef.id, invoiceNumber, rejoue: true };
    }
    if (!["pending", "expired"].includes(f.p.status) || f.p.paidAmount !== 0 || f.p.assistantPlacesConfirmeesLe || f.p.invoiceNumber || f.p.assistantFacture) {
      return { ok: false, raison: "commande_non_autorisee" };
    }
    const motif: MotifCheque = montantCentimes !== f.d.prixTtcCentimes ? "montant_incorrect" :
      f.p.status === "expired" ? "place_expiree" : decisionPlaces(f, maintenant);
    const decision: DecisionCheque = motif ? "a_verifier" : "confirme";

    // Toutes les lectures précèdent les écritures. Comme pour les écritures
    // historiques, le maillon lu est celui de la dernière date du journal.
    const atelierCaisse = atelierJournalCaisseServeur();
    const dernier = atelierCaisse ? undefined : (await tx.get(ledger.orderBy("date", "desc").limit(1))).docs[0]?.get("hash");
    const previousHash = typeof dernier === "string" ? dernier : undefined;
    const dateIso = maintenant.toISOString(), montant = montantCentimes / 100;
    const payload = {
      paymentId: paiementId, familyId: f.p.familyId,
      familyName: typeof f.p.familyName === "string" ? f.p.familyName : "",
      activityTitle: f.d.titreAccepte, montant, mode: "cheque", modeLabel: "Chèque",
      ref: referenceCheque, dateIso,
    };
    const facture = motif ? null : await preparerFactureCheque(db, tx, maintenant, paiementId, agent.uid);
    const fiche = facture ? (await tx.get(db.collection("families").doc(f.p.familyId))).data() : null;
    const nom = [fiche?.civilite, f.p.familyName].filter(s => typeof s === "string" && s.trim()).join(" ").trim();
    const adresse = [fiche?.address, [fiche?.zipCode, fiche?.city].filter(s => typeof s === "string" && s.trim()).join(" ")]
      .filter(s => typeof s === "string" && s.trim()).join("\n");
    const assistantFacture = facture ? {
      emissionIso: dateIso, familyName: nom, familyAddress: adresse,
      familyEmail: typeof f.p.familyEmail === "string" ? f.p.familyEmail : "",
      items: f.p.items, totalTTC: montant, totalHT: centimes(f.p.items[0].priceHT) / 100,
    } : null;
    if (assistantFacture && (!Number.isFinite(assistantFacture.totalHT) || assistantFacture.totalHT <= 0 ||
        assistantFacture.totalHT > montant)) return { ok: false, raison: "commande_non_autorisee" };
    const donnees = { ...payload, source: "assistant-cheque", recuPar: agent.uid };
    let ajouterAuJournal: () => void;
    if (atelierCaisse) {
      try {
        ajouterAuJournal = await preparerEcritureJournalAtelier(db, tx, recuRef, donnees, maintenant);
      } catch (e) {
        if (e instanceof RefusJournalAtelier) return { ok: false, raison: e.raison === "jour_clos" ? "jour_clos" : "journal_a_verifier" };
        throw e;
      }
    } else {
      const hash = await hashEncaissement({ ...payload, previousHash });
      ajouterAuJournal = () => { tx.create(recuRef, { ...donnees, date: Timestamp.fromDate(maintenant), hash, previousHash: previousHash ?? null }); };
    }
    facture?.appliquer();
    ajouterAuJournal();
    tx.update(f.ref, {
      paidAmount: montant, status: montantCentimes >= f.d.prixTtcCentimes ? "paid" : "partial",
      paymentMode: "cheque", paymentRef: referenceCheque, updatedAt: FieldValue.serverTimestamp(),
      assistantReceptionCheque: { id: recuRef.id, decision, motif },
      ...(facture ? { invoiceNumber: facture.invoiceNumber, invoiceDate: Timestamp.fromDate(maintenant), assistantFacture } : {}),
      ...(motif ? { needsReview: true, assistantRevueMotif: motif, assistantRevueLe: FieldValue.serverTimestamp() } :
        { assistantPlacesConfirmeesLe: FieldValue.serverTimestamp() }),
    });
    if (!motif) confirmerPlaces(tx, f);
    tx.create(db.collection("assistant-journal").doc(f.ref.id + "_cheque"), {
      action: "reception-cheque-stage", decision, motif, encaissementId: recuRef.id, invoiceNumber: facture?.invoiceNumber ?? null,
      demandeId: f.p.assistantDemandeId, acteur: agent.uid, date: FieldValue.serverTimestamp(),
    });
    return { ok: true, decision, motif, encaissementId: recuRef.id, invoiceNumber: facture?.invoiceNumber ?? null, rejoue: false };
  });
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
    const motif = decisionPlaces(f, maintenant);
    if (motif) return refus(motif);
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
    const motif = decisionPlaces(f, maintenant);
    if (motif) return refus(motif);
    if (f.p.assistantReceptionCheque) return refus("encaissement_non_confirme");
    confirmerPlaces(tx, f);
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
    if (!d || d.source !== "assistant-stage" || d.assistantPlacesConfirmeesLe || d.assistantReceptionCheque ||
      (d.needsReview === true && d.assistantRevueMotif === raison)) return;
    tx.update(ref, { needsReview: true, assistantRevueMotif: raison, assistantRevueLe: FieldValue.serverTimestamp() });
  });
  return decision;
}

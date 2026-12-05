import { createHash } from "node:crypto";
import { FieldValue, Timestamp, type Firestore } from "firebase-admin/firestore";
import { preparerEcritureJournalAtelier, RefusJournalAtelier } from "./assistant-journal-transaction";

/**
 * Essai isolé de réconciliation d'un débit DÉJÀ attesté. Ne demande jamais
 * un débit, ne détecte pas un débit et ne règle pas un dossier de revue.
 * Aucun appelant HTTP ou fournisseur dans ce brouillon.
 */
export async function consignerCaptureCarteAtelier(
  db: Firestore,
  capture: { paiementId: string; referenceVerifiee: string; montantCentimes: number; dateCapture: Date },
) {
  const { paiementId, referenceVerifiee, montantCentimes, dateCapture } = capture;
  if (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== "demo-club-assistant" ||
      process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:18080" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(paiementId) || !/^[A-Za-z0-9_-]{1,128}$/.test(referenceVerifiee) ||
      !Number.isSafeInteger(montantCentimes) || montantCentimes <= 0 ||
      !Number.isFinite(dateCapture.getTime())) throw new Error("Capture de test invalide.");
  // La référence du prestataire est globale : elle ne peut être attachée deux
  // fois, pas même à une autre commande.
  const id = createHash("sha256").update("cawl:" + referenceVerifiee).digest("hex");
  const recu = db.collection("assistant-captures-a-rapprocher").doc(id);
  const compte = db.collection("payments").doc(paiementId);
  const ligne = db.collection("encaissements").doc("atelier_carte_" + id);
  const montant = montantCentimes / 100;
  const captureIso = dateCapture.toISOString();
  return db.runTransaction(async tx => {
    const [ancienne, paiement] = await tx.getAll(recu, compte);
    const deja = ancienne.data(), p = paiement.data();
    if (deja) {
      if (deja.paiementId !== paiementId || deja.montantCentimes !== montantCentimes ||
          deja.captureIso !== captureIso) throw new Error("Capture contradictoire à vérifier.");
      return { etat: deja.etat as "journalisee" | "a_rapprocher", rejoue: true };
    }
    let ajouter: (() => void) | null = null;
    let motif = "montant_ou_commande_a_verifier";
    // Le montant net et la pièce d'origine doivent encore correspondre au
    // dossier. Une capture hors périmètre reste au registre de rapprochement.
    const centimes = (n: unknown) => typeof n === "number" && Number.isFinite(n) ? Math.round(n * 100) : NaN;
    if (p && p.source !== "assistant-stage" && p.status === "partial" && !p.mitChargedAt && !p.captureAtelierNePasRedebiter &&
        centimes(p.totalTTC) - centimes(p.paidAmount) === montantCentimes) {
      try {
        ajouter = await preparerEcritureJournalAtelier(db, tx, ligne, {
          paymentId: paiementId, familyId: String(p.familyId || ""), familyName: String(p.familyName || ""),
          montant, mode: "cb_online", modeLabel: "Solde carte de test", ref: "CAWL-" + referenceVerifiee,
          source: "atelier-capture-verifiee", dateIso: captureIso,
        }, dateCapture);
      } catch (e) {
        if (!(e instanceof RefusJournalAtelier)) throw e;
        motif = e.raison;
      }
    }
    const etat = ajouter ? "journalisee" as const : "a_rapprocher" as const;
    tx.create(recu, { paiementId, referenceVerifiee, montantCentimes, captureIso,
      captureLe: Timestamp.fromDate(dateCapture), enregistreLe: FieldValue.serverTimestamp(),
      etat, motif: ajouter ? null : motif, encaissementId: ajouter ? ligne.id : null });
    if (ajouter && p) {
      ajouter();
      tx.update(compte, { paidAmount: p.totalTTC, status: "paid", mitChargedAt: FieldValue.serverTimestamp(),
        captureAtelier: { id, etat } });
    } else if (p && p.source !== "assistant-stage" && !p.captureAtelier) {
      tx.update(compte, { captureAtelier: { id, etat }, captureAtelierNePasRedebiter: true });
    }
    return { etat, rejoue: false };
  });
}

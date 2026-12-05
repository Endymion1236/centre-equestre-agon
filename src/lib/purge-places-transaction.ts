import type { DocumentReference, Firestore } from "firebase-admin/firestore";
import { champsNiveauApresRetrait } from "./promenade-niveau";

// La requête de présélection du cron n'est qu'un index de travail : la liste
// écrite doit être celle relue en transaction, jamais sa copie périmée.
export async function purgerPlacesExpireesCreneau(db: Firestore, ref: DocumentReference, maintenant: string) {
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const c = snap.data();
    const list = Array.isArray(c?.enrolled) ? c.enrolled : [];
    const expire = (e: any) => e?.pending && typeof e.holdUntil === "string" && e.holdUntil < maintenant;
    const creneauxExamines = list.some(expire) ? 1 : 0;
    let placesLiberees = 0, placesConfirmees = 0;
    const details: Array<Record<string, unknown>> = [];
    const conserves = [];
    const cacheFamille = new Map<string, Record<string, any>[]>();
    const couvre = (p: Record<string, any>, e: any) => Array.isArray(p.items) && p.items.some((it: any) => {
      if (it?.childId !== e.childId) return false;
      const ids = Array.isArray(it.creneauIds) && it.creneauIds.length ? it.creneauIds : [it.creneauId];
      return ids.includes(ref.id);
    });

    for (const e of list) {
      if (!expire(e)) { conserves.push(e); continue; }
      let regle = false;
      if (e.assistantPaiementId != null) {
        // L'association exacte évite de considérer par erreur le règlement
        // d'une ancienne commande du même cavalier comme le paiement de celle-ci.
        if (typeof e.assistantPaiementId !== "string" || !/^asst_[a-f0-9]{64}$/.test(e.assistantPaiementId)) {
          conserves.push(e); continue;
        }
        const p = (await tx.get(db.collection("payments").doc(e.assistantPaiementId))).data();
        if (!p || p.familyId !== e.familyId || !e.assistantDemandeId || p.assistantDemandeId !== e.assistantDemandeId || !couvre(p, e)) {
          conserves.push(e); continue; // incohérence : ne pas effacer une place sans preuve.
        }
        regle = typeof p.paidAmount === "number" && p.paidAmount > 0;
        // Toute incohérence de statut ou état que cette purge ne connaît pas
        // nécessite un contrôle manuel au lieu de libérer la place.
        if (!regle && (p.status !== "pending" || p.paidAmount !== 0)) { conserves.push(e); continue; }
      } else {
        if (typeof e.familyId !== "string" || !e.familyId) { conserves.push(e); continue; }
        let commandes = cacheFamille.get(e.familyId);
        if (!commandes) {
          const pays = await tx.get(db.collection("payments").where("familyId", "==", e.familyId));
          commandes = pays.docs.map(doc => doc.data());
          cacheFamille.set(e.familyId, commandes);
        }
        regle = commandes.some(p => (p.paidAmount || 0) > 0 && couvre(p, e));
      }
      if (regle) {
        const { pending, holdUntil, preinscription, preinscriptionMode, ...reste } = e;
        conserves.push(reste);
        placesConfirmees++;
      } else {
        if (e.preinscription) {
          const { pending, holdUntil, paymentMethod, ...reste } = e;
          conserves.push(reste);
        }
        placesLiberees++;
        details.push({
          creneauId: ref.id, date: c?.date, activityTitle: c?.activityTitle,
          childName: e.childName, familyName: e.familyName, holdUntil: e.holdUntil,
        });
      }
    }
    if (placesLiberees || placesConfirmees) {
      tx.update(ref, { enrolled: conserves, enrolledCount: conserves.length, ...champsNiveauApresRetrait(c, conserves) });
    }
    return { creneauxExamines, placesLiberees, placesConfirmees, details };
  });
}

// Un autre agent peut avoir proposé la place après la présélection du cron.
export async function purgerPrioriteExpireeCreneau(db: Firestore, ref: DocumentReference, maintenant: string): Promise<boolean> {
  return db.runTransaction(async tx => {
    const hold = (await tx.get(ref)).get("waitlistHold");
    if (!hold) return false;
    let lever = typeof hold.until === "string" && hold.until < maintenant;
    if (!lever && typeof hold.waitlistEntryId === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(hold.waitlistEntryId)) {
      const w = await tx.get(db.collection("waitlist").doc(hold.waitlistEntryId));
      lever = !w.exists || w.get("status") !== "notified";
    }
    if (lever) tx.update(ref, { waitlistHold: null });
    return lever;
  });
}

import { adminDb } from "@/lib/firebase-admin";

/** Les deux routes de proposition se partagent la même décision atomique. */
export function attribuerPrioriteListeAttente(creneauId: string) {
  const ref = adminDb.collection("creneaux").doc(creneauId);
  const candidatures = adminDb.collection("waitlist").where("creneauId", "==", creneauId);
  return adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { ok:false, raison:"Créneau introuvable", statut:404 } as const;
    const c = snap.data()!;
    const maintenant = Date.now();
    const enrolled: unknown = c.enrolled ?? [];
    if (!Array.isArray(enrolled) || !Number.isSafeInteger(c.maxPlaces) ||
        (c.enrolledCount != null && c.enrolledCount !== enrolled.length) ||
        c.status === "cancelled" || c.status === "canceled" || c.status === "completed" ||
        c.maxPlaces <= enrolled.length) {
      return { ok:false, raison:"complet ou indisponible", statut:200 } as const;
    }
    const priorite = c.waitlistHold;
    if (priorite != null) {
      const expiration = Date.parse(priorite.until);
      if (!Number.isFinite(expiration) || expiration > maintenant) {
        return { ok:false, raison:"priorité déjà en cours", statut:200 } as const;
      }
    }
    const inscrits = await tx.get(candidatures);
    const [entree] = inscrits.docs.filter(doc => {
      const w = doc.data();
      return (w.status || "waiting") === "waiting"
        && !(w.isStage && Array.isArray(w.creneauIds) && w.creneauIds.length > 1);
    }).sort((a,b) => {
      const aDate = a.get("createdAt"), bDate = b.get("createdAt");
      return (aDate?.seconds || 0) - (bDate?.seconds || 0)
          || (aDate?.nanoseconds || 0) - (bDate?.nanoseconds || 0)
          || a.id.localeCompare(b.id);
    });
    if (!entree) return { ok:false, raison:"personne en attente", statut:200 } as const;
    const w = entree.data();
    if (typeof w.familyId !== "string" || !w.familyId || typeof w.childId !== "string" || !w.childId) {
      return { ok:false, raison:"entrée de liste à vérifier", statut:200 } as const;
    }
    const until = new Date(maintenant + 24 * 3600 * 1000).toISOString();
    tx.update(entree.ref, {status:"notified", notifiedAt:new Date(maintenant).toISOString(), holdUntil:until, proposedEmailSent:false});
    tx.update(ref, {waitlistHold:{familyId:w.familyId, childId:w.childId, childName:w.childName ?? "", until, waitlistEntryId:entree.id}});
    return {ok:true, c, w, until, id:entree.id} as const;
  });
}

/** Une livraison tardive ne remplace jamais le statut d'une autre proposition. */
export async function marquerPropositionListeAttenteEnvoyee(id: string, until: string) {
  const ref = adminDb.collection("waitlist").doc(id);
  await adminDb.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (snap.exists && snap.get("holdUntil") === until) tx.update(ref, { proposedEmailSent:true });
  });
}

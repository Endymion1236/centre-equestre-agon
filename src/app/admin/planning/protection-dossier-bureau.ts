import { collection, getDocsFromServer, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { commandeReserveeAuBureau } from "@/lib/assistant-bureau-isolation";

export const MESSAGE_DOSSIER_BUREAU = "Ce dossier est géré au bureau. Aucune modification n’a été faite.";

/** Vérifie la donnée actuelle, même quand un ancien écran est encore ouvert. */
export async function verifierActionPlanningOrdinaire(creneauId: string, childId: string): Promise<void> {
  const sources = await getDocsFromServer(query(collection(db, "reservations"),
    where("creneauId", "==", creneauId), where("childId", "==", childId)));
  if (sources.docs.some(d => {
    const data = d.data();
    return data.status !== "cancelled" &&
      (typeof data.dossierBureauSansEncaissement === "string" ||
        commandeReserveeAuBureau({id: data.paymentId}));
  })) throw new Error(MESSAGE_DOSSIER_BUREAU);
}

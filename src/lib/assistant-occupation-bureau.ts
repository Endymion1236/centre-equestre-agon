import { createHash } from "node:crypto";
import type { Firestore, Transaction } from "firebase-admin/firestore";
import type { CreneauHoraire } from "@/lib/conflit-horaire";

export function refOccupationBureau(db: Firestore, childId: string) {
  // Identité globale du cavalier, identique pour sa famille et les comptes liés.
  const cle = createHash("sha256").update(childId).digest("hex");
  return db.collection("assistant-occupations-bureau").doc(cle);
}

/** À lire dans la transaction avant toute écriture. Aucun identifiant n'est exposé à la famille. */
export async function lireOccupationsBureau(
  db: Firestore, tx: Transaction, childId: string,
): Promise<CreneauHoraire[]> {
  const index = await tx.get(refOccupationBureau(db, childId));
  if (!index.exists) return [];
  const places: unknown = index.get("places");
  if (!Array.isArray(places) || !places.length || places.length > 4 ||
      places.some(p => typeof p?.id !== "string" || !p.id || p.id.includes("/") ||
        typeof p.marqueur !== "string" || !p.marqueur) ||
      new Set(places.map(p => p.id)).size !== places.length) {
    throw new Error("Occupation bureau à vérifier");
  }
  const slots = await tx.getAll(...places.map(p => db.collection("creneaux").doc(p.id)));
  return slots.map((snap, i) => {
    const data = snap.data();
    if (!data || !Array.isArray(data.enrolled) ||
        data.enrolled.filter(e => e?.occupationBureau === places[i].marqueur).length !== 1 ||
        typeof data.date !== "string" || typeof data.startTime !== "string" || typeof data.endTime !== "string") {
      throw new Error("Occupation bureau à vérifier");
    }
    return { id: snap.id, date: data.date, startTime: data.startTime, endTime: data.endTime };
  });
}

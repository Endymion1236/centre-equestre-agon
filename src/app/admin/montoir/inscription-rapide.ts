import { collection, addDoc, doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { createReservation, inscrireCreneauSansDepassement, type EnrolledChild } from "@/lib/planning-services";
import { generateOrderId } from "@/lib/utils";

export type SourceMontoir = "forfait" | "carte" | "rattrapage" | "regler" | "offert" | "etablissement";

export async function inscrireCavalierAuMontoir(
  creneau: { id: string; date: string; startTime: string; endTime: string; activityTitle: string; activityType: string; priceTTC?: number; priceHT?: number; tvaTaux?: number },
  sel: Pick<EnrolledChild, "childId" | "childName" | "familyId" | "familyName">,
  source: SourceMontoir,
  options: { cardId?: string; rattrapageId?: string; offertReason: string },
) {
  const base: EnrolledChild & { paymentSource?: string; cardId?: string; institutional?: boolean } = {
    childId: sel.childId, childName: sel.childName,
    familyId: sel.familyId, familyName: sel.familyName,
    enrolledAt: new Date().toISOString(),
  };
  if (source === "forfait") base.paymentSource = "forfait";
  if (source === "carte" && options.cardId) { base.paymentSource = "card"; base.cardId = options.cardId; }
  if (source === "rattrapage") base.paymentSource = "rattrapage";
  if (source === "offert") base.paymentSource = "offert";
  if (source === "etablissement") { base.paymentSource = "institutionnel"; base.institutional = true; }

  const resultat = await inscrireCreneauSansDepassement(creneau.id, base);
  if (resultat !== "inscrit") return resultat;

  if (source === "rattrapage" && options.rattrapageId) {
    await updateDoc(doc(db, "rattrapages", options.rattrapageId), {
      status: "used", usedOnCreneauId: creneau.id, usedOnDate: creneau.date,
    });
  }

  // Inscription offerte → paiement à 0€ avec motif (traçabilité, pas de facturation)
  if (source === "offert") {
    const priceTTC = creneau.priceTTC || (creneau.priceHT || 0) * (1 + (creneau.tvaTaux ?? 5.5) / 100);
    await addDoc(collection(db, "payments"), {
      orderId: generateOrderId(),
      familyId: sel.familyId, familyName: sel.familyName,
      items: [{
        activityTitle: creneau.activityTitle, childId: sel.childId, childName: sel.childName,
        creneauId: creneau.id, activityType: creneau.activityType, date: creneau.date,
        startTime: creneau.startTime, endTime: creneau.endTime,
        priceHT: 0, tva: creneau.tvaTaux ?? 5.5, priceTTC: 0,
        originalPriceTTC: Math.round(priceTTC * 100) / 100,
      }],
      totalTTC: 0, paidAmount: 0,
      paymentMode: "offert", paymentRef: "", status: "paid",
      isFree: true, freeReason: options.offertReason,
      note: `🎁 Offert — ${options.offertReason} (valeur : ${priceTTC.toFixed(2)}€)`,
      date: serverTimestamp(),
    });
  }

  // Inscription établissement → trace institutionnelle (pas isFree, exclue
  // des séances offertes). L'établissement est facturé à part au forfait.
  if (source === "etablissement") {
    const priceTTC = creneau.priceTTC || (creneau.priceHT || 0) * (1 + (creneau.tvaTaux ?? 5.5) / 100);
    await addDoc(collection(db, "payments"), {
      orderId: generateOrderId(),
      familyId: sel.familyId, familyName: sel.familyName,
      items: [{
        activityTitle: creneau.activityTitle, childId: sel.childId, childName: sel.childName,
        creneauId: creneau.id, activityType: creneau.activityType, date: creneau.date,
        startTime: creneau.startTime, endTime: creneau.endTime,
        priceHT: 0, tva: creneau.tvaTaux ?? 5.5, priceTTC: 0,
        originalPriceTTC: Math.round(priceTTC * 100) / 100,
      }],
      totalTTC: 0, paidAmount: 0,
      paymentMode: "institutionnel", paymentRef: "", status: "paid",
      isInstitutional: true, freeReason: "Établissement",
      note: `🏫 Établissement — facturé séparément (valeur indicative : ${priceTTC.toFixed(2)}€)`,
      date: serverTimestamp(),
    });
  }

  try { await createReservation(base, creneau); } catch { /* non bloquant */ }
  return "inscrit" as const;
}

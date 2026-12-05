import type { Firestore, Transaction } from "firebase-admin/firestore";
import { lundiDe } from "./meme-stage";
import { prixPleinStage, tarifSemaineStage } from "./tarif-stage-jours";

type ResultatTarif = { ok: true; centimes: number } |
  { ok: false; raison: "stage_invalide" | "prix_a_verifier" | "reservations_fermees" };

const dateValide = (d: unknown): d is string => {
  if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const ms = Date.parse(d + "T12:00:00Z");
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === d;
};

/**
 * Même règle pour le devis et la prise de place. Partiel = prix par jour sans
 * remise, semaine entière = prix semaine. Le pilote ne devine jamais le rang
 * d'une remise famille : un antécédent potentiel passe au bureau.
 */
export async function tarifStageAssistant(
  db: Firestore, tx: Transaction, familyId: string, groupe: string, activiteId: string, titre: string,
  selection: Array<{ id: string; date: string }>,
): Promise<ResultatTarif> {
  const creneaux = db.collection("creneaux");
  if ((await tx.get(db.collection("settings").doc("reservations"))).get("ouvert") === false) {
    return { ok: false, raison: "reservations_fermees" };
  }
  const semaine = lundiDe(selection[0].date);
  if (selection.some(c => lundiDe(c.date) !== semaine)) return { ok: false, raison: "stage_invalide" };
  const brut = await tx.get(creneaux.where("stageGroupId", "==", groupe).limit(65));
  if (brut.size >= 65 || brut.docs.some(doc => !dateValide(doc.get("date")))) return { ok: false, raison: "stage_invalide" };
  const lot = brut.docs.filter(doc => lundiDe(doc.get("date")) === semaine).map(doc => ({ id: doc.id, c: doc.data() }));
  if (lot.length < selection.length || lot.length > 7 || new Set(lot.map(({ c }) => c.date)).size !== lot.length ||
      lot.some(({ c }) => c.activityId !== activiteId || c.activityTitle !== titre || c.activityType !== "stage" ||
        c.annule === true || c.cancelled === true || c.surDemande === true) ||
      selection.some(s => !lot.some(({ id, c }) => id === s.id && c.date === s.date))) {
    return { ok: false, raison: "stage_invalide" };
  }

  const premier = [...lot].sort((a, b) => a.c.date.localeCompare(b.c.date))[0].c;
  const prixSemaine = tarifSemaineStage(premier, lot.length);
  if (!(Number.isFinite(prixSemaine) && prixSemaine > 0) || lot.some(({ c }) =>
      (c.tvaTaux !== undefined && c.tvaTaux !== 5.5) || prixPleinStage(c) < prixSemaine ||
      tarifSemaineStage(c, lot.length) !== prixSemaine)) return { ok: false, raison: "prix_a_verifier" };
  if (selection.length < lot.length) {
    if (selection.some(s => lot.find(x => x.id === s.id)?.c.allowDayBooking !== true)) return { ok: false, raison: "stage_invalide" };
    const explicites = lot.map(({ c }) => c.priceTTCDay).filter(p => p != null && p !== 0);
    if (explicites.some(p => typeof p !== "number" || !Number.isFinite(p) || p <= 0) ||
        new Set(explicites).size > 1) return { ok: false, raison: "prix_a_verifier" };
    const tarifJour = explicites[0] ?? Math.round(prixSemaine * 100 / lot.length) / 100;
    const centimes = Math.round(tarifJour * selection.length * 100);
    return Number.isSafeInteger(centimes) && centimes > 0
      ? { ok: true, centimes } : { ok: false, raison: "prix_a_verifier" };
  }

  const [commandes, stages] = await Promise.all([
    tx.get(db.collection("payments").where("familyId", "==", familyId).select("source", "items").limit(101)),
    tx.get(creneaux.where("activityType", "in", ["stage", "stage_journee"]).select("enrolled").limit(1001)),
  ]);
  if (commandes.size >= 101 || stages.size >= 1001 ||
      commandes.docs.some(doc => doc.get("source") === "assistant-stage" || (Array.isArray(doc.get("items")) &&
        doc.get("items").some((i: any) => i?.activityType === "stage" || i?.activityType === "stage_journee" || i?.type === "stage"))) ||
      stages.docs.some(doc => Array.isArray(doc.get("enrolled")) && doc.get("enrolled").some((e: any) => e?.familyId === familyId))) {
    // Mieux vaut un devis du bureau qu'un prix familial incomplet ou concurrent.
    return { ok: false, raison: "prix_a_verifier" };
  }
  const centimes = Math.round(prixSemaine * 100);
  return Number.isSafeInteger(centimes) && centimes > 0
    ? { ok: true, centimes } : { ok: false, raison: "prix_a_verifier" };
}

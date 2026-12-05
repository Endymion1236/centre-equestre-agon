import { createHash } from "node:crypto";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { peutLirePlanningAssistant, type IdentiteAssistant } from "./acces-assistant";
import { creneauxEnConflit, type CreneauHoraire } from "./conflit-horaire";
import { lundiDe } from "./meme-stage";
import { prixPleinStage, tarifSemaineStage, type CreneauTarifStage } from "./tarif-stage-jours";

import { dateExpirationHold } from "./places-tenues";
import { formatStageSchedule } from "./format-stage";
import { generateOrderId } from "./utils";

export const DEMANDES_STAGE_ASSISTANT = "assistant-demandes-stage";
const idValide = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);
const heureValide = (h: unknown): h is string => typeof h === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(h);
const jourValide = (j: unknown): j is string => {
  if (typeof j !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(j)) return false;
  const ms = Date.parse(j + "T12:00:00Z");
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === j;
};
const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const euros = (n: number) => Math.round(n * 100) / 100;
const prixCentimes = (n: number) => Math.round(n * 100);
const futurParis = (date: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", dateStyle: "short" }).format(date);
type Moyen = "cb_en_ligne" | "cheque" | "especes";
type Refus = "interdit" | "demande_non_validee" | "famille_invalide" | "stage_invalide" | "eligibilite" |
  "prix_a_verifier" | "priorite_attente" | "complet" | "conflit" | "deja_present" | "rejeu_a_verifier";
type Reponse = { ok: false; raison: Refus } | { ok: true; paiementId: string; prixTTC: number; expireLe: string; rejoue: boolean };
const refuser = (raison: Refus): Reponse => ({ ok: false, raison });

function ageLe(naissance: unknown, date: string): number | undefined {
  const b = typeof naissance === "string" ? naissance.slice(0, 10) : "";
  if (!jourValide(b) || b >= date) return undefined;
  const age = Number(date.slice(0, 4)) - Number(b.slice(0, 4)) - (date.slice(5) < b.slice(5) ? 1 : 0);
  return age >= 0 && age < 120 ? age : undefined;
}

function eligibiliteSimple(criteres: Record<string, unknown>, naissance: unknown, jour: string): boolean {
  // Premier périmètre : ne jamais interpréter automatiquement un critère de niveau ou un texte libre.
  const renseignes = [criteres.galopRequired, criteres.conditionsAcces].some(v => v != null && v !== "" && v !== false);
  if (renseignes) return false;
  const min = criteres.ageMin, max = criteres.ageMax;
  const estAge = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 120;
  if ((min != null && !estAge(min)) || (max != null && !estAge(max)) || (estAge(min) && estAge(max) && min > max)) return false;
  if (min == null && max == null) return true;
  const age = ageLe(naissance, jour);
  return age !== undefined && (!estAge(min) || age >= min) && (!estAge(max) || age <= max);
}

/**
 * Prototype interne : aucun appelant HTTP, aucune commande depuis le navigateur.
 * La demande provient exclusivement d’un document serveur qualifié à partir
 * d’une demande explicite (pas d’un corps de requête). Le producteur de ce
 * document, l’activation gestionnaire et le règlement restent à raccorder.
 */
export async function reserverStageAssistantAtomique(
  db: Firestore,
  identite: IdentiteAssistant,
  demandeId: string,
  horloge: () => Date = () => new Date(),
): Promise<Reponse> {
  const uid = identite.uid;
  if (!idValide(uid) || !idValide(demandeId)) return refuser("interdit");
  const demandes = db.collection(DEMANDES_STAGE_ASSISTANT);
  const creneaux = db.collection("creneaux");
  const paiements = db.collection("payments");
  const demandeRef = demandes.doc(demandeId);
  const paiementRef = paiements.doc("asst_" + hash(demandeId));
  const referenceCommande = generateOrderId();
  return db.runTransaction<Reponse>(async tx => {
    const maintenant = horloge();
    if (!Number.isFinite(maintenant.getTime())) return refuser("demande_non_validee");
    const [grant, source] = await Promise.all([
      tx.get(db.collection("assistant-acces").doc(uid)), tx.get(demandeRef),
    ]);
    const droit = grant.data();
    if (!peutLirePlanningAssistant(identite, droit) || droit?.inscriptionsStage !== true) return refuser("interdit");
    const d = source.data();
    if (!d || d.qualification !== "inscription-explicite-verifiee" || !idValide(d.familyId) ||
      !idValide(d.childId) || !idValide(d.stageGroupId) || !Array.isArray(d.creneauIds) ||
      d.creneauIds.length < 1 || d.creneauIds.length > 7 || !d.creneauIds.every(idValide) ||
      new Set(d.creneauIds).size !== d.creneauIds.length || !Number.isSafeInteger(d.prixTtcCentimes) ||
      d.prixTtcCentimes <= 0 || !["cb_en_ligne", "cheque", "especes"].includes(d.moyen)) {
      return refuser("demande_non_validee");
    }
    const ids = [...d.creneauIds].sort() as string[];
    const empreinte = hash(JSON.stringify([d.familyId, d.childId, d.stageGroupId, ids, d.prixTtcCentimes, d.moyen]));
    const existant = await tx.get(paiementRef);
    if (d.resultat || existant.exists) {
      const p = existant.data();
      if (d.resultat?.paiementId !== paiementRef.id || d.resultat?.empreinte !== empreinte ||
        p?.assistantDemandeId !== demandeId || p.assistantEmpreinte !== empreinte || p.status !== "pending" ||
        p.totalTTC !== d.prixTtcCentimes / 100 || !Number.isFinite(Date.parse(d.resultat.expireLe)) ||
        Date.parse(d.resultat.expireLe) <= maintenant.getTime()) return refuser("rejeu_a_verifier");
      const places = await tx.getAll(...ids.map(id => creneaux.doc(id)));
      if (places.some(place => {
        const list: unknown = place.data()?.enrolled;
        return !Array.isArray(list) || !list.some(e => e?.childId === d.childId && e?.familyId === d.familyId &&
          e?.assistantDemandeId === demandeId && e?.pending === true && e?.holdUntil === d.resultat.expireLe);
      })) return refuser("rejeu_a_verifier");
      return { ok: true, paiementId: paiementRef.id, prixTTC: p.totalTTC, expireLe: d.resultat.expireLe, rejoue: true };
    }

    const snapFamille = await tx.get(db.collection("families").doc(d.familyId));
    const famille = snapFamille.data();
    const enfant = Array.isArray(famille?.children) && famille.children.find(c => c?.id === d.childId);
    const childName = [enfant?.firstName, enfant?.lastName].filter(s => typeof s === "string" && s.trim()).join(" ").trim();
    if (!famille || !enfant || !childName) return refuser("famille_invalide");

    const snaps = await tx.getAll(...ids.map(id => creneaux.doc(id)));
    const jours = snaps.map(s => ({ ...s.data(), id: s.id } as CreneauHoraire & CreneauTarifStage & Record<string, unknown> & { id: string }));
    const first = jours[0];
    const aujourdHui = futurParis(maintenant);
    if (jours.some(c => c.activityType !== "stage" || c.stageGroupId !== d.stageGroupId ||
      !jourValide(c.date) || c.date <= aujourdHui || !heureValide(c.startTime) || !heureValide(c.endTime) ||
      c.startTime >= c.endTime || !idValide(c.activityId) || c.activityId !== first.activityId ||
      c.activityTitle !== first.activityTitle || c.annule === true || c.cancelled === true || c.surDemande === true ||
      !Array.isArray(c.enrolled) || !Number.isSafeInteger(c.maxPlaces) || Number(c.maxPlaces) <= 0) ||
      !first.activityTitle || new Set(jours.map(c => c.date)).size !== jours.length ||
      new Set(jours.map(c => lundiDe(c.date!))).size !== 1) return refuser("stage_invalide");

    const activite = (await tx.get(db.collection("activities").doc(String(first.activityId)))).data();
    if (!activite) return refuser("stage_invalide");
    const semaine = lundiDe(first.date!);
    const lotBrut = await tx.get(creneaux.where("stageGroupId", "==", d.stageGroupId).limit(65));
    if (lotBrut.size >= 65 || lotBrut.docs.some(doc => !jourValide(doc.get("date")))) return refuser("stage_invalide");
    const lot = lotBrut.docs.map(doc => doc.data()).filter(c => lundiDe(c.date) === semaine);
    if (lot.length < jours.length || lot.length > 7 || new Set(lot.map(c => c.date)).size !== lot.length ||
      lot.some(c => c.activityId !== first.activityId || c.activityType !== "stage" || c.annule === true || c.cancelled === true)) {
      return refuser("stage_invalide");
    }
    const nb = jours.length;
    const tarif = (c: Record<string, unknown>): number | null => {
      if (nb === lot.length) return tarifSemaineStage(c, lot.length);
      const configure = c[["", "price1day", "price2days", "price3days", "price4days"][nb]];
      if (typeof configure === "number" && Number.isFinite(configure) && configure > 0) return euros(configure);
      if (typeof c.priceTTCDay === "number" && Number.isFinite(c.priceTTCDay) && c.priceTTCDay > 0) return euros(c.priceTTCDay * nb);
      return null;
    };
    const attendu = d.prixTtcCentimes;
    if (jours.some(c => {
      const prix = tarif(c);
      return prix === null || !Number.isFinite(prix) || prix <= 0 || prixCentimes(prix) !== attendu ||
        prix > prixPleinStage(c) || (c.tvaTaux !== undefined && c.tvaTaux !== 5.5);
    })) return refuser("prix_a_verifier");

    for (const c of jours) {
      if (!eligibiliteSimple(activite, enfant.birthDate, c.date!) || !eligibiliteSimple(c, enfant.birthDate, c.date!)) {
        return refuser("eligibilite");
      }
      const hold = c.waitlistHold;
      if (hold != null) {
        const h = hold as { until?: unknown; familyId?: unknown; childId?: unknown };
        const expire = typeof h.until === "string" ? Date.parse(h.until) : NaN;
        // Hold illisible = pas de prise de place. Seul le bénéficiaire exact est prioritaire.
        if (!Number.isFinite(expire) || (expire > maintenant.getTime() && (h.familyId !== d.familyId || h.childId !== d.childId))) {
          return refuser("priorite_attente");
        }
      }
      const list = c.enrolled!;
      if (list.some(e => e?.childId === d.childId)) return refuser("deja_present");
      // Ne pas se substituer à la purge : elle doit d'abord contrôler les éventuels paiements encaissés.
      if (list.length >= Number(c.maxPlaces)) return refuser("complet");
      const jourBrut = await tx.get(creneaux.where("date", "==", c.date).limit(301));
      if (jourBrut.size >= 301) return refuser("conflit");
      const memeJour = jourBrut.docs.map(s => ({ ...s.data(), id: s.id } as CreneauHoraire));
      const horairesInconnus = memeJour.some(j => j.id !== c.id && Array.isArray(j.enrolled) &&
        j.enrolled.some(e => e?.childId === d.childId) && (!heureValide(j.startTime) || !heureValide(j.endTime)));
      if (horairesInconnus || creneauxEnConflit(d.childId, c, memeJour, ids).length > 0) return refuser("conflit");
    }
    // Aucune écriture avant la fin des vérifications. Transaction unique pour les places et la commande.
    const moyen = d.moyen as Moyen;
    const expireLe = dateExpirationHold(maintenant, moyen);
    const familyName = typeof famille.parentName === "string" ? famille.parentName : "";
    const familyEmail = typeof famille.parentEmail === "string" ? famille.parentEmail : "";
    const prixTTC = attendu / 100;
    const dates = [...jours].sort((a, b) => a.date!.localeCompare(b.date!));
    for (const c of jours) {
      const list = c.enrolled!;
      tx.update(creneaux.doc(c.id), { enrolledCount: list.length + 1, enrolled: [...list, {
        childId: d.childId, childName, familyId: d.familyId, familyName, enrolledAt: maintenant.toISOString(),
        pending: true, holdUntil: expireLe, paymentMethod: moyen, assistantDemandeId: demandeId, assistantPaiementId: paiementRef.id,
      }] });
    }
    const stageDates = dates.map(c => ({ date: c.date!, startTime: c.startTime!, endTime: c.endTime! }));
    tx.create(paiementRef, {
      orderId: referenceCommande, familyId: d.familyId, familyName, familyEmail, status: "pending", paymentMode: "",
      paymentRef: "", paidAmount: 0, totalTTC: prixTTC, source: "assistant-stage", date: FieldValue.serverTimestamp(),
      assistantDemandeId: demandeId, assistantEmpreinte: empreinte, stageDate: dates[0].date, stageTitle: first.activityTitle,
      items: [{
        childId: d.childId, childName, activityTitle: first.activityTitle, activityType: "stage",
        creneauId: dates[0].id, creneauIds: dates.map(c => c.id), priceTTC: prixTTC,
        priceHT: euros(prixTTC / 1.055), tva: 5.5,
        stageDates, stageSchedule: formatStageSchedule(stageDates),
      }],
    });
    tx.update(demandeRef, { resultat: { paiementId: paiementRef.id, empreinte, expireLe } });
    tx.create(db.collection("assistant-journal").doc(paiementRef.id), {
      action: "reservation-stage-provisoire", acteur: uid, demandeId, nombre: jours.length, date: FieldValue.serverTimestamp(),
    });
    return { ok: true, paiementId: paiementRef.id, prixTTC, expireLe, rejoue: false };
  });
}

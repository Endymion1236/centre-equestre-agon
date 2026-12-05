import { createHash } from "node:crypto";
import type { Auth, DecodedIdToken } from "firebase-admin/auth";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { peutLirePlanningAssistant, type IdentiteAssistant } from "./acces-assistant";
import { creneauxEnConflit, type CreneauHoraire } from "./conflit-horaire";
import { estEmailAdmin } from "./admin-emails";
import { CGV_STAGES_VERSION } from "./cgv-clauses";
import { debutPremiereSeanceStage } from "./assistant-debut-stage";
import { tarifStageAssistant } from "./assistant-tarif-stage";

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
const futurParis = (date: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", dateStyle: "short" }).format(date);
type Moyen = "cb_en_ligne" | "cheque" | "especes";
type Refus = "interdit" | "demande_non_validee" | "famille_invalide" | "stage_invalide" | "eligibilite" |
  "prix_a_verifier" | "priorite_attente" | "complet" | "conflit" | "deja_present" | "rejeu_a_verifier" | "reservations_fermees";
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

const SOURCE_FAMILLE = "espace-famille-verifie-v1";
const QUALIFICATION = "inscription-explicite-verifiee";
const DUREE_DEMANDE_MS = 24 * 60 * 60 * 1000;

type JourAccepte = { id: string; date: string; startTime: string; endTime: string };
function lireJoursAcceptes(value: unknown): JourAccepte[] | null {
  if (!Array.isArray(value) || !value.length || value.length > 7 ||
      !value.every(c => c && idValide(c.id) && jourValide(c.date) && heureValide(c.startTime) &&
        heureValide(c.endTime) && c.startTime < c.endTime) ||
      new Set(value.map(c => c.id)).size !== value.length || new Set(value.map(c => c.date)).size !== value.length) return null;
  return value.map(({ id, date, startTime, endTime }) => ({ id, date, startTime, endTime }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

// Projection minimale de la file : aucun nom, contact ou identifiant de famille.
export function resumeDemandeStageAssistant(id: string, d: FirebaseFirestore.DocumentData, maintenant: Date) {
  const jours = lireJoursAcceptes(d.joursAcceptes);
  if (!/^fam_[a-f0-9]{64}$/.test(id) || d.source !== SOURCE_FAMILLE || d.qualification !== QUALIFICATION ||
      d.retraitLe || d.resultat || !(Date.parse(d.valideJusquAu) > maintenant.getTime()) || !jours ||
      !(Number(debutPremiereSeanceStage(jours)) > maintenant.getTime()) ||
      d.moyen !== "cheque" || d.cgvVersion !== CGV_STAGES_VERSION || typeof d.titreAccepte !== "string" ||
      !Number.isSafeInteger(d.prixTtcCentimes) || d.prixTtcCentimes <= 0) return null;
  return { id, titre: d.titreAccepte as string, prixTtcCentimes: d.prixTtcCentimes as number,
    jours: jours.map(({ date, startTime, endTime }) => ({ date, startTime, endTime })) };
}

const identiteCavalier = (enfant: FirebaseFirestore.DocumentData) => hash(JSON.stringify([
  enfant.firstName ?? null, enfant.lastName ?? null, enfant.birthDate ?? null,
]));
const adresse = (email: unknown) => typeof email === "string" ? email.trim().toLowerCase() : "";
function foyerActif(famille: FirebaseFirestore.DocumentData | undefined, uid: string) {
  return famille && famille.status !== "merged" && !famille.mergedInto &&
    famille.authUid === uid && adresse(famille.parentEmail);
}
async function verifierCompteFamille(auth: Auth, jeton: string): Promise<DecodedIdToken | null> {
  try {
    const compte = await auth.verifyIdToken(jeton, true);
    return idValide(compte.uid) && compte.email_verified === true && adresse(compte.email) &&
      !compte.admin && !estEmailAdmin(adresse(compte.email)) && !compte.moniteur && !compte.assistantDedie && compte.firebase.sign_in_provider !== "anonymous"
      ? compte : null;
  } catch {
    return null;
  }
}

/**
 * Devis en lecture seule. La famille pourra lire les dates du serveur, le prix
 * total et le dernier moment possible de réception avant d'accepter.
 */
export async function proposerDevisStageFamille(
  db: Firestore, auth: Auth, jeton: string, choix: unknown, horloge = () => new Date(),
): Promise<{ ok: true; titre: string; jours: JourAccepte[]; prixTtcCentimes: number; auPlusTard: string } |
  { ok: false; raison: "non_autorise" | "stage_invalide" | "prix_a_verifier" | "reservations_fermees" }> {
  const compte = await verifierCompteFamille(auth, jeton);
  if (!compte) return { ok: false, raison: "non_autorise" };
  if (!choix || typeof choix !== "object") return { ok: false, raison: "stage_invalide" };
  const { childId, stageGroupId, creneauIds } = choix as Record<string, unknown>;
  if (!idValide(childId) || !idValide(stageGroupId) || !Array.isArray(creneauIds) ||
      !creneauIds.length || creneauIds.length > 7 || !creneauIds.every(idValide) ||
      new Set(creneauIds).size !== creneauIds.length) return { ok: false, raison: "stage_invalide" };
  return db.runTransaction(async tx => {
    const maintenant = horloge();
    if (!Number.isFinite(maintenant.getTime())) return { ok: false, raison: "stage_invalide" };
    const [foyer, ...creneaux] = await tx.getAll(db.collection("families").doc(compte.uid),
      ...creneauIds.map(id => db.collection("creneaux").doc(id)));
    const famille = foyer.data();
    const enfants = Array.isArray(famille?.children) ? famille.children.filter(c => c?.id === childId) : [];
    if (!foyerActif(famille, compte.uid) || adresse(famille?.parentEmail) !== adresse(compte.email) || enfants.length !== 1) {
      return { ok: false, raison: "non_autorise" };
    }
    const titre = creneaux[0].get("activityTitle"), activiteId = creneaux[0].get("activityId");
    const jours = lireJoursAcceptes(creneaux.map(s => ({ ...s.data(), id: s.id })));
    if (!jours || typeof titre !== "string" || !titre.trim() || titre.length > 200 || !idValide(activiteId) ||
        jours.some(j => j.date <= futurParis(maintenant))) return { ok: false, raison: "stage_invalide" };
    const premier = debutPremiereSeanceStage(jours);
    if (premier === undefined) return { ok: false, raison: "stage_invalide" };
    const tarif = await tarifStageAssistant(db, tx, compte.uid, stageGroupId, activiteId, titre, jours);
    if (!tarif.ok) return tarif;
    return { ok: true, titre, jours, prixTtcCentimes: tarif.centimes,
      auPlusTard: new Date(premier).toISOString() };
  });
}

/**
 * Prototype serveur. Seule une confirmation explicite dans une
 * session familiale vérifiée peut produire la demande. Les passages par mail,
 * les enfants rattachés à d'autres foyers et le paiement en ligne restent hors pilote.
 * Cette opération ne prend aucune place et n'envoie rien.
 */
export async function consignerDemandeStageFamille(
  db: Firestore, auth: Auth, jeton: string, choix: unknown, horloge = () => new Date(),
): Promise<{ ok: true; demandeId: string; rejoue: boolean } | { ok: false; raison: "non_autorise" | "demande_invalide" | "horaires_modifies" | "demande_close" | "prix_a_verifier" | "reservations_fermees" }> {
  const compte = await verifierCompteFamille(auth, jeton);
  if (!compte) return { ok: false, raison: "non_autorise" };
  if (!choix || typeof choix !== "object") return { ok: false, raison: "demande_invalide" };
  const { action, childId, stageGroupId, titre, jours, prixTtcCentimes, moyen, cgvVersion, cgvAcceptees } = choix as Record<string, unknown>;
  const selection = lireJoursAcceptes(jours);
  if (action !== "demander-inscription" || !idValide(childId) || !idValide(stageGroupId) ||
      typeof titre !== "string" || !titre.trim() || titre.length > 200 ||
      cgvVersion !== CGV_STAGES_VERSION || cgvAcceptees !== true ||
      !selection || !Number.isSafeInteger(prixTtcCentimes) || Number(prixTtcCentimes) <= 0 ||
      (moyen !== "cheque" && moyen !== "especes")) return { ok: false, raison: "demande_invalide" };

  const familyId = compte.uid;
  const creneauIds = selection.map(c => c.id);
  const demandeId = "fam_" + hash(JSON.stringify([familyId, childId, stageGroupId, creneauIds]));
  return db.runTransaction(async tx => {
    const maintenant = horloge();
    if (!Number.isFinite(maintenant.getTime()) || selection.some(c => c.date <= futurParis(maintenant))) {
      return { ok: false, raison: "demande_invalide" };
    }
    const debut = debutPremiereSeanceStage(selection);
    if (debut === undefined) return { ok: false, raison: "demande_invalide" };
    const foyerRef = db.collection("families").doc(familyId);
    const demandeRef = db.collection(DEMANDES_STAGE_ASSISTANT).doc(demandeId);
    const [foyer, ancienne, ...creneaux] = await tx.getAll(foyerRef, demandeRef, ...creneauIds.map(id => db.collection("creneaux").doc(id)));
    const famille = foyer.data();
    const enfants = Array.isArray(famille?.children) ? famille.children.filter(c => c?.id === childId) : [];
    if (!foyerActif(famille, familyId) || adresse(famille?.parentEmail) !== adresse(compte.email) || enfants.length !== 1) {
      return { ok: false, raison: "non_autorise" };
    }
    const activiteId = creneaux[0].get("activityId");
    if (!idValide(activiteId) || creneaux.some((snap, i) => {
      const c = snap.data(), j = selection[i];
      return !c || c.activityType !== "stage" || c.stageGroupId !== stageGroupId || c.activityId !== activiteId || c.activityTitle !== titre ||
        c.date !== j.date || c.startTime !== j.startTime || c.endTime !== j.endTime ||
        c.annule === true || c.cancelled === true || c.surDemande === true;
    })) return { ok: false, raison: "horaires_modifies" };

    const tarif = await tarifStageAssistant(db, tx, familyId, stageGroupId, activiteId, titre, selection);
    if (!tarif.ok) return { ok: false, raison: tarif.raison === "stage_invalide" ? "horaires_modifies" : tarif.raison };
    if (tarif.centimes !== prixTtcCentimes) return { ok: false, raison: "prix_a_verifier" };

    const empreinteFoyer = hash(adresse(compte.email));
    const empreinteCavalier = identiteCavalier(enfants[0]);
    const d = ancienne.data();
    if (d) {
      if (d.source !== SOURCE_FAMILLE || d.qualification !== QUALIFICATION || d.retraitLe || d.resultat ||
          !(Date.parse(d.valideJusquAu) > maintenant.getTime()) || d.empreinteFoyer !== empreinteFoyer ||
          d.empreinteCavalier !== empreinteCavalier || d.activiteId !== activiteId ||
          d.cgvVersion !== CGV_STAGES_VERSION || d.prixTtcCentimes !== prixTtcCentimes || d.moyen !== moyen || d.titreAccepte !== titre ||
          JSON.stringify(lireJoursAcceptes(d.joursAcceptes)) !== JSON.stringify(selection)) {
        return { ok: false, raison: "demande_close" };
      }
      return { ok: true, demandeId, rejoue: true };
    }
    tx.create(demandeRef, {
      source: SOURCE_FAMILLE, qualification: QUALIFICATION, familyId, childId, stageGroupId, creneauIds,
      titreAccepte: titre, joursAcceptes: selection, empreinteFoyer, empreinteCavalier, activiteId, prixTtcCentimes, moyen,
      cgvVersion: CGV_STAGES_VERSION, accepteeLe: maintenant.toISOString(),
      recueLe: FieldValue.serverTimestamp(), valideJusquAu: new Date(maintenant.getTime() + DUREE_DEMANDE_MS).toISOString(),
    });
    return { ok: true, demandeId, rejoue: false };
  });
}

/** Retrouver la réponse de ce même foyer à ce choix, sans créer de demande. */
export async function relireDemandeStageFamille(db: Firestore, auth: Auth, jeton: string, choix: unknown) {
  const compte = await verifierCompteFamille(auth, jeton);
  if (!compte || !choix || typeof choix !== "object") return null;
  const { childId, stageGroupId, creneauIds } = choix as Record<string, unknown>;
  if (!idValide(childId) || !idValide(stageGroupId) || !Array.isArray(creneauIds) ||
      !creneauIds.length || creneauIds.length > 7 || !creneauIds.every(idValide) ||
      new Set(creneauIds).size !== creneauIds.length) return null;
  const ids = [...creneauIds].sort((a, b) => a.localeCompare(b));
  const demandeId = "fam_" + hash(JSON.stringify([compte.uid, childId, stageGroupId, ids]));
  return db.runTransaction(async tx => {
    const [foyer, demande] = await tx.getAll(db.collection("families").doc(compte.uid),
      db.collection(DEMANDES_STAGE_ASSISTANT).doc(demandeId));
    const f = foyer.data();
    const enfants = Array.isArray(f?.children) ? f.children.filter(c => c?.id === childId) : [];
    if (!foyerActif(f, compte.uid) || adresse(f?.parentEmail) !== adresse(compte.email) ||
        enfants.length !== 1) return null;
    const d = demande.data();
    if (!d) return { etat: "absente" as const };
    if (d.familyId !== compte.uid || d.childId !== childId || d.stageGroupId !== stageGroupId ||
        d.source !== SOURCE_FAMILLE || d.qualification !== QUALIFICATION ||
        d.empreinteFoyer !== hash(adresse(compte.email)) || d.empreinteCavalier !== identiteCavalier(enfants[0])) return null;
    if (d.retraitLe) return { etat: "retiree" as const };
    if (d.resultat) return { etat: "traitee" as const };
    if (!(Date.parse(d.valideJusquAu) > Date.now())) return { etat: "expiree" as const };
    return { etat: "ouverte" as const, demandeId };
  });
}

/** Retrait par le même foyer, seulement avant la prise de place. */
export async function retirerDemandeStageFamille(db: Firestore, auth: Auth, jeton: string, demandeId: string) {
  const compte = await verifierCompteFamille(auth, jeton);
  if (!compte || !idValide(demandeId)) return false;
  return db.runTransaction(async tx => {
    const ref = db.collection(DEMANDES_STAGE_ASSISTANT).doc(demandeId);
    const [demande, foyer] = await tx.getAll(ref, db.collection("families").doc(compte.uid));
    const d = demande.data(), f = foyer.data();
    if (!d || d.source !== SOURCE_FAMILLE || d.qualification !== QUALIFICATION || d.familyId !== compte.uid ||
        !foyerActif(f, compte.uid) || adresse(f?.parentEmail) !== adresse(compte.email) ||
        d.empreinteFoyer !== hash(adresse(compte.email)) || d.resultat) return false;
    if (!d.retraitLe) tx.update(ref, { retraitLe: FieldValue.serverTimestamp() });
    return true;
  });
}

/**
 * Prototype interne : aucun appelant HTTP, aucune commande depuis le navigateur.
 * La demande provient exclusivement d’un document serveur qualifié à partir
 * d’une demande explicite (pas d’un corps de requête). Aucun parcours public
 * ni droit d’écriture en production ne sont activés par ce module.
 */
export async function reserverStageAssistantAtomique(
  db: Firestore,
  identite: IdentiteAssistant,
  demandeId: string,
  horloge: () => Date = () => new Date(),
  moyenRequis?: Moyen,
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
    const acceptes = lireJoursAcceptes(d?.joursAcceptes);
    if (!d || d.source !== SOURCE_FAMILLE || d.qualification !== QUALIFICATION || d.retraitLe ||
      !acceptes || typeof d.titreAccepte !== "string" || !idValide(d.activiteId) || !idValide(d.familyId) ||
      d.cgvVersion !== CGV_STAGES_VERSION || !Number.isFinite(Date.parse(d.accepteeLe)) ||
      Date.parse(d.accepteeLe) > maintenant.getTime() ||
      !idValide(d.childId) || !idValide(d.stageGroupId) || !Array.isArray(d.creneauIds) ||
      d.creneauIds.length < 1 || d.creneauIds.length > 7 || !d.creneauIds.every(idValide) ||
      new Set(d.creneauIds).size !== d.creneauIds.length || !Number.isSafeInteger(d.prixTtcCentimes) ||
      d.prixTtcCentimes <= 0 || !["cb_en_ligne", "cheque", "especes"].includes(d.moyen) ||
      (moyenRequis !== undefined && d.moyen !== moyenRequis)) {
      return refuser("demande_non_validee");
    }
    const premierDebut = debutPremiereSeanceStage(acceptes);
    if (premierDebut === undefined) return refuser("stage_invalide");
    const ids = [...d.creneauIds].sort() as string[];
    if (JSON.stringify([...acceptes.map(c => c.id)].sort()) !== JSON.stringify(ids)) return refuser("demande_non_validee");
    const empreinte = hash(JSON.stringify([d.familyId, d.childId, d.stageGroupId, acceptes, d.titreAccepte,
      d.prixTtcCentimes, d.moyen, d.empreinteFoyer, d.empreinteCavalier, d.activiteId, d.cgvVersion, d.accepteeLe]));
    const existant = await tx.get(paiementRef);
    if (d.resultat || existant.exists) {
      const p = existant.data();
      if (d.resultat?.paiementId !== paiementRef.id || d.resultat?.empreinte !== empreinte ||
        p?.assistantDemandeId !== demandeId || p.assistantEmpreinte !== empreinte || p.status !== "pending" ||
        p.totalTTC !== d.prixTtcCentimes / 100 || !Number.isFinite(Date.parse(d.resultat.expireLe)) ||
        Date.parse(d.resultat.expireLe) <= maintenant.getTime() || premierDebut <= maintenant.getTime()) return refuser("rejeu_a_verifier");
      const places = await tx.getAll(...ids.map(id => creneaux.doc(id)));
      if (places.some(place => {
        const c = place.data(), j = acceptes.find(a => a.id === place.id);
        const list: unknown = c?.enrolled;
        return !c || !j || c.date !== j.date || c.startTime !== j.startTime || c.endTime !== j.endTime ||
          c.stageGroupId !== d.stageGroupId || c.activityId !== d.activiteId || c.activityTitle !== d.titreAccepte ||
          c.annule === true || c.cancelled === true || c.surDemande === true || !Array.isArray(list) || !list.some(e => e?.childId === d.childId && e?.familyId === d.familyId &&
          e?.assistantDemandeId === demandeId && e?.pending === true && e?.holdUntil === d.resultat.expireLe);
      })) return refuser("rejeu_a_verifier");
      return { ok: true, paiementId: paiementRef.id, prixTTC: p.totalTTC, expireLe: d.resultat.expireLe, rejoue: true };
    }

    if (!(Date.parse(d.valideJusquAu) > maintenant.getTime())) return refuser("demande_non_validee");
    const snapFamille = await tx.get(db.collection("families").doc(d.familyId));
    const famille = snapFamille.data();
    const enfants = Array.isArray(famille?.children) ? famille.children.filter(c => c?.id === d.childId) : [];
    const enfant = enfants.length === 1 ? enfants[0] : undefined;
    const childName = [enfant?.firstName, enfant?.lastName].filter(s => typeof s === "string" && s.trim()).join(" ").trim();
    if (!famille || !foyerActif(famille, d.familyId) || d.empreinteFoyer !== hash(adresse(famille.parentEmail)) || !enfant || d.empreinteCavalier !== identiteCavalier(enfant) || !childName) return refuser("famille_invalide");

    const snaps = await tx.getAll(...ids.map(id => creneaux.doc(id)));
    const jours = snaps.map(s => ({ ...s.data(), id: s.id } as CreneauHoraire & Record<string, unknown> & { id: string }));
    const horaires = lireJoursAcceptes(jours);
    if (!horaires || JSON.stringify(horaires) !== JSON.stringify(acceptes) ||
        jours.some(c => c.activityTitle !== d.titreAccepte || c.activityId !== d.activiteId)) return refuser("stage_invalide");
    const first = jours[0];
    const aujourdHui = futurParis(maintenant);
    if (jours.some(c => c.activityType !== "stage" || c.stageGroupId !== d.stageGroupId ||
      !jourValide(c.date) || c.date <= aujourdHui || !heureValide(c.startTime) || !heureValide(c.endTime) ||
      c.startTime >= c.endTime || !idValide(c.activityId) || c.activityId !== first.activityId ||
      c.activityTitle !== first.activityTitle || c.annule === true || c.cancelled === true || c.surDemande === true ||
      !Array.isArray(c.enrolled) || !Number.isSafeInteger(c.maxPlaces) || Number(c.maxPlaces) <= 0) ||
      !first.activityTitle || new Set(jours.map(c => c.date)).size !== jours.length) return refuser("stage_invalide");

    const activite = (await tx.get(db.collection("activities").doc(String(first.activityId)))).data();
    if (!activite) return refuser("stage_invalide");
    const tarif = await tarifStageAssistant(db, tx, d.familyId, d.stageGroupId, d.activiteId, d.titreAccepte, acceptes);
    if (!tarif.ok) return refuser(tarif.raison);
    const attendu = d.prixTtcCentimes;
    if (tarif.centimes !== attendu) return refuser("prix_a_verifier");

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
    const holdInitial = Date.parse(dateExpirationHold(maintenant, moyen));
    const expireLe = new Date(Math.min(holdInitial, premierDebut)).toISOString();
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
      paymentRef: "", paidAmount: 0, totalTTC: prixTTC,
      cgvVersion: d.cgvVersion, cgvAnnulationAcceptee: true, cgvAnnulationAccepteeAt: d.accepteeLe, source: "assistant-stage", date: FieldValue.serverTimestamp(),
      assistantDemandeId: demandeId, assistantEmpreinte: empreinte, assistantModePrevu: moyen, assistantRetenueJusquAu: expireLe, stageDate: dates[0].date, stageTitle: first.activityTitle,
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

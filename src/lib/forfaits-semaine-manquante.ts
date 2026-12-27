/**
 * src/lib/forfaits-semaine-manquante.ts
 *
 * Remettre les cavaliers au forfait sur une semaine de cours ajoutée après coup.
 *
 * Le cas (27/12/2026) : la saison avait été générée sans la première semaine
 * de janvier, alors qu'il y a cours. Les créneaux se recréent en deux clics
 * (Planning → « Dupliquer »), mais ils arrivent VIDES : la duplication ne
 * recopie jamais les inscrits. Il fallait ensuite rouvrir chaque cours et
 * réinscrire chaque cavalier à la main.
 *
 * Ici on calcule, pour chaque cours de la semaine visée, qui doit y être :
 * les cavaliers inscrits AU FORFAIT sur le même cours (même jour, même heure,
 * même activité) dans les semaines qui SUIVENT. On regarde après et non avant :
 * un cavalier qui a arrêté en cours d'année a été retiré des séances à venir,
 * mais il figure toujours sur les séances passées — le prendre comme modèle
 * le réinscrirait.
 *
 * Aucune commande, aucune ligne, aucun encaissement : une inscription au
 * forfait n'est qu'une place sur le créneau (`paymentSource: "forfait"`), le
 * forfait ayant déjà été facturé pour l'année. La fiche forfait n'est pas
 * modifiée non plus.
 *
 * Fonctions PURES, sans Firestore ni horloge : la route
 * `api/admin/forfaits-semaine-manquante` lit, ce module décide.
 */

import { isForfaitActif } from "./forfaits";
import { estQuinzaine, estSemaineAttendue, numeroSemaineISO } from "./rythme";
import { creneauxEnConflit, libelleConflit } from "./conflit-horaire";

/** Fenêtre de référence : les cinq semaines qui suivent le cours visé. */
export const JOURS_DE_REFERENCE = 35;

export interface InscritSemaine {
  childId?: string;
  childName?: string;
  familyId?: string;
  familyName?: string;
  paymentSource?: string;
  forfaitId?: string | null;
  rythme?: string | null;
  semainePaire?: boolean | null;
  preinscription?: boolean;
}

export interface CreneauSemaine {
  id: string;
  date: string;
  startTime?: string;
  endTime?: string;
  activityId?: string;
  activityTitle?: string;
  activityType?: string;
  maxPlaces?: number;
  status?: string;
  annule?: boolean;
  cancelled?: boolean;
  enrolled?: InscritSemaine[] | null;
}

export interface ForfaitSemaine {
  id: string;
  childId?: string;
  status?: string | null;
  activityTitle?: string;
  startTime?: string;
  rythme?: string | null;
  semainePaire?: boolean | null;
  arretMedical?: { debut?: string; fin?: string } | null;
}

/** L'inscription à poser — sans `enrolledAt`, que la route date elle-même. */
export interface InscriptionAPoser {
  childId: string;
  childName: string;
  familyId: string;
  familyName: string;
  paymentSource: "forfait";
  forfaitId?: string;
  rythme?: "quinzaine";
  semainePaire?: boolean;
}

export interface CavalierEcarte {
  childId: string;
  childName: string;
  raison: string;
}

export interface PlanCours {
  creneauId: string;
  date: string;
  startTime: string;
  endTime: string;
  activityTitle: string;
  /** Aucun cours identique dans les semaines suivantes : rien à recopier. */
  sansReference: boolean;
  /** Dates des séances qui ont servi de modèle. */
  referenceDates: string[];
  dejaInscrits: number;
  aInscrire: InscriptionAPoser[];
  ecartes: CavalierEcarte[];
}

const normaliser = (s?: string) =>
  (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();

/** Midi, pour ne pas changer de jour avec le fuseau ou le changement d'heure. */
const aMidi = (date: string) => new Date(`${date.slice(0, 10)}T12:00:00`);
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function ajouterJours(date: string, jours: number): string {
  const d = aMidi(date);
  d.setDate(d.getDate() + jours);
  return iso(d);
}

/** Le lundi de la semaine qui contient cette date. */
export function lundiDe(date: string): string {
  const d = aMidi(date);
  return ajouterJours(date, -((d.getDay() + 6) % 7));
}

/**
 * Écart en semaines entières entre la semaine d'une date et celle d'une autre,
 * de lundi à lundi : 3 du 14/12/2026 au 04/01/2027, négatif vers le passé.
 */
export function semainesEntre(source: string, cible: string): number {
  const jours = (aMidi(lundiDe(cible)).getTime() - aMidi(lundiDe(source)).getTime()) / 86400000;
  return Math.round(jours / 7);
}

const estStage = (c: CreneauSemaine) => c.activityType === "stage" || c.activityType === "stage_journee";
const estAnnule = (c: CreneauSemaine) => c.annule === true || c.cancelled === true || c.status === "cancelled";

/** Même cours d'une semaine sur l'autre : même jour, même heure, même activité. */
export function memeCours(a: CreneauSemaine, b: CreneauSemaine): boolean {
  if (!a.date || !b.date || !a.startTime || a.startTime !== b.startTime) return false;
  if (aMidi(a.date).getDay() !== aMidi(b.date).getDay()) return false;
  if (a.activityId && b.activityId && a.activityId === b.activityId) return true;
  return normaliser(a.activityTitle) !== "" && normaliser(a.activityTitle) === normaliser(b.activityTitle);
}

/** La fiche forfait qui couvre ce cavalier sur ce cours, s'il y en a une. */
function ficheDuCours(forfaits: ForfaitSemaine[], inscrit: InscritSemaine, cours: CreneauSemaine): ForfaitSemaine | null {
  const duCavalier = forfaits.filter((f) => f.childId === inscrit.childId);
  if (inscrit.forfaitId) {
    const parId = duCavalier.find((f) => f.id === inscrit.forfaitId);
    if (parId) return parId;
  }
  const surCeCours = duCavalier.filter((f) =>
    normaliser(f.activityTitle) === normaliser(cours.activityTitle) && (!f.startTime || f.startTime === cours.startTime));
  // Une fiche active d'abord : un forfait arrêté puis repris laisse deux fiches.
  return surCeCours.find((f) => isForfaitActif(f.status)) || surCeCours[0] || null;
}

const parite = (date: string) => numeroSemaineISO(date) % 2;

/**
 * Qui remettre sur chaque cours de la semaine visée.
 *
 * @param cible     cours de la semaine à remplir
 * @param reference créneaux des semaines suivantes (le tri est fait ici)
 * @param semaine   tous les créneaux de la semaine visée, stages compris : un
 *                  cavalier déjà pris ailleurs à la même heure n'est pas posé
 * @param forfaits  fiches forfait (toutes : arrêtées comprises)
 */
export function planRemiseForfaits(params: {
  cible: CreneauSemaine[];
  reference: CreneauSemaine[];
  semaine?: CreneauSemaine[];
  forfaits: ForfaitSemaine[];
}): PlanCours[] {
  const { cible, reference, forfaits } = params;
  // Copie de travail : chaque cavalier posé compte pour les conflits suivants.
  const semaine: CreneauSemaine[] = (params.semaine || cible).map((c) => ({ ...c, enrolled: [...(c.enrolled || [])] }));

  const plans: PlanCours[] = [];
  const cours = cible
    .filter((c) => !estStage(c) && !estAnnule(c) && c.status !== "closed")
    .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));

  for (const c of cours) {
    const finFenetre = ajouterJours(c.date, JOURS_DE_REFERENCE);
    const modeles = reference
      .filter((r) => !estAnnule(r) && r.date > c.date && r.date <= finFenetre && memeCours(c, r))
      .sort((a, b) => a.date.localeCompare(b.date));

    const plan: PlanCours = {
      creneauId: c.id, date: c.date, startTime: c.startTime || "", endTime: c.endTime || "",
      activityTitle: c.activityTitle || "",
      sansReference: modeles.length === 0,
      referenceDates: modeles.map((m) => m.date),
      dejaInscrits: (c.enrolled || []).length,
      aInscrire: [], ecartes: [],
    };
    plans.push(plan);
    if (modeles.length === 0) continue;

    // Les deux parités sont-elles visibles dans les modèles ? Sans cela, on ne
    // peut pas déduire une quinzaine de la seule présence.
    const paritesVues = new Set(modeles.map((m) => parite(m.date)));

    // Cavaliers au forfait vus sur les modèles, avec les semaines où ils y sont.
    const vus = new Map<string, { inscrit: InscritSemaine; parites: Set<number> }>();
    for (const m of modeles) {
      for (const e of m.enrolled || []) {
        if (!e?.childId || e.preinscription === true) continue;
        const fiche = ficheDuCours(forfaits, e, c);
        const auForfait = e.paymentSource === "forfait" || (!!fiche && isForfaitActif(fiche.status));
        if (!auForfait) continue;
        const deja = vus.get(e.childId);
        if (deja) deja.parites.add(parite(m.date));
        else vus.set(e.childId, { inscrit: e, parites: new Set([parite(m.date)]) });
      }
    }

    const cavaliers = [...vus.values()].sort((a, b) =>
      (a.inscrit.childName || "").localeCompare(b.inscrit.childName || "", "fr"));
    const capacite = Number(c.maxPlaces) > 0 ? Number(c.maxPlaces) : 99;
    const cibleDeTravail = semaine.find((s) => s.id === c.id);
    let occupes = (c.enrolled || []).length;

    for (const { inscrit, parites } of cavaliers) {
      const childId = inscrit.childId as string;
      const childName = inscrit.childName || "—";
      const ecarter = (raison: string) => plan.ecartes.push({ childId, childName, raison });

      if ((c.enrolled || []).some((e) => e?.childId === childId)) continue; // déjà là : rien à faire

      const fiche = ficheDuCours(forfaits, inscrit, c);
      if (fiche && !isForfaitActif(fiche.status)) { ecarter("forfait arrêté"); continue; }

      const arret = fiche?.arretMedical;
      if (arret?.debut && arret?.fin && c.date >= arret.debut && c.date <= arret.fin) {
        ecarter(`arrêt médical du ${arret.debut} au ${arret.fin}`);
        continue;
      }

      // Rythme : celui de l'inscription, sinon celui de la fiche ; à défaut,
      // déduit de la présence (une semaine sur deux seulement).
      const porteur = estQuinzaine(inscrit) ? inscrit : estQuinzaine(fiche) ? fiche : null;
      if (porteur) {
        if (!estSemaineAttendue(c.date, porteur)) { ecarter("une semaine sur deux : pas attendu cette semaine"); continue; }
      } else if (paritesVues.size === 2 && parites.size === 1 && !parites.has(parite(c.date))) {
        ecarter("présent une semaine sur deux dans les semaines suivantes : pas attendu cette semaine");
        continue;
      }

      const conflits = creneauxEnConflit(childId, c, semaine);
      if (conflits.length > 0) { ecarter(`déjà inscrit à la même heure : ${libelleConflit(conflits[0])}`); continue; }

      if (occupes >= capacite) { ecarter(`cours complet (${capacite} places)`); continue; }

      const entree: InscriptionAPoser = {
        childId, childName,
        familyId: inscrit.familyId || "", familyName: inscrit.familyName || "",
        paymentSource: "forfait",
        ...(fiche?.id || inscrit.forfaitId ? { forfaitId: (fiche?.id || inscrit.forfaitId) as string } : {}),
        ...(porteur ? { rythme: "quinzaine" as const, semainePaire: porteur.semainePaire !== false } : {}),
      };
      plan.aInscrire.push(entree);
      occupes++;
      cibleDeTravail?.enrolled?.push({ childId, childName });
    }
  }
  return plans;
}

/** Les chiffres de l'aperçu. */
export function resumePlan(plans: PlanCours[]): { cours: number; inscriptions: number; cavaliers: number; ecartes: number; sansReference: number } {
  const cavaliers = new Set<string>();
  for (const p of plans) for (const e of p.aInscrire) cavaliers.add(e.childId);
  return {
    cours: plans.length,
    inscriptions: plans.reduce((s, p) => s + p.aInscrire.length, 0),
    cavaliers: cavaliers.size,
    ecartes: plans.reduce((s, p) => s + p.ecartes.length, 0),
    sansReference: plans.filter((p) => p.sansReference).length,
  };
}

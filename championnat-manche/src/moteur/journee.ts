/**
 * « Ma journée » d'un club et feuille de table du club qui accueille, à partir
 * des horaires publiés.
 *
 * Pour chaque passage d'une équipe du club : préparation, échauffement (détente),
 * passage ; rôles par passage (responsable d'échauffement, coach, facteur) et
 * par session (juge et placeur : règlement p. 4, « tous les clubs s'engagent à
 * fournir un placeur de matériel ainsi qu'un juge pour chaque session à laquelle
 * ils participent », 2 points par jeu perdus sinon). Une personne n'est jamais
 * attendue à deux endroits à la fois.
 *
 * Aucun import d'application : testé par tests/unit/championnat-journee.test.ts.
 */
import { enHeure, enMinutes, type MancheHoraire } from "./horaires";
import type { Engagement } from "./preparation";

export interface RolesPassage { echauffement?: string; coach?: string; facteur?: string }
export interface RolesSession { juge?: string; placeur?: string }

/** Ce que le club range (document concours/{id}/journees/{clubId}). */
export interface Journee {
  clubId: string;
  /** Minutes de préparation (pansage, harnachement) avant l'échauffement. */
  prepaMin: number;
  /**
   * Clé : `${idEquipe}|t${tour}` (`clePassage`). Les noms suivent l'équipe et non la
   * manche : un nouveau calcul qui change la composition des manches les garde.
   */
  passages: Record<string, RolesPassage>;
  /** Clé : `cleSession` (les passages du club dans la session), même raison. */
  sessions: Record<string, RolesSession>;
}

export const PREPA_PAR_DEFAUT = 30;

/** Un passage = une équipe du club à un tour donné (une équipe ne court qu'une manche par tour). */
export const clePassage = (idEquipe: string, tour: number) => `${idEquipe}|t${tour}`;
/** Une session du club = ses passages dedans (le premier dans l'ordre alphabétique suffit à la nommer). */
export const cleSession = (idsEquipes: string[], tour: number) => `s:${clePassage([...idsEquipes].sort()[0], tour)}`;

export const journeeVide = (clubId: string): Journee => ({ clubId, prepaMin: PREPA_PAR_DEFAUT, passages: {}, sessions: {} });

export interface LignePassage {
  cle: string;
  mancheId: string;
  equipeId: string;
  equipe: string;
  epreuveIds: string[];
  tour: number;
  piste: number;
  prepa: string;
  echauffement: string;
  debut: string;
  fin: string;
  cavaliers: string[];
  poneys: string[];
}

export interface LigneSession {
  mancheId: string;
  /** Clé des rôles de la session (juge, placeur) dans `Journee.sessions`. */
  cle: string;
  debut: string;
  fin: string;
  piste: number;
  epreuveIds: string[];
  tour: number;
  passages: LignePassage[];
}

/** Les sessions du club, dans l'ordre, avec ses passages et leurs heures de préparation et d'échauffement. */
export function lignesJournee(manches: MancheHoraire[], engagement: Engagement, echauffementMin: number, prepaMin: number): LigneSession[] {
  const equipes = new Map(engagement.equipes.map((q) => [`${engagement.clubId}/${q.id}`, q]));
  return [...manches]
    .sort((a, b) => a.debut.localeCompare(b.debut) || a.piste - b.piste)
    .filter((m) => m.equipeIds.some((id) => equipes.has(id)))
    .map((m) => {
      const d = enMinutes(m.debut) ?? 0;
      const passages = m.equipeIds.filter((id) => equipes.has(id)).map((id) => {
        const q = equipes.get(id)!;
        return {
          cle: clePassage(q.id, m.tour), mancheId: m.id, equipeId: q.id, equipe: q.nom, epreuveIds: m.categorieIds, tour: m.tour, piste: m.piste,
          prepa: enHeure(d - echauffementMin - prepaMin), echauffement: enHeure(d - echauffementMin), debut: m.debut, fin: m.fin,
          cavaliers: q.cavaliers.map((c) => c.nom.trim()).filter(Boolean), poneys: q.poneys.map((p) => p.trim()),
        };
      });
      return { mancheId: m.id, cle: cleSession(passages.map((p) => p.equipeId), m.tour), debut: m.debut, fin: m.fin, piste: m.piste, epreuveIds: m.categorieIds, tour: m.tour, passages };
    });
}

const cle = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

export interface Occupation {
  personne: string;
  debut: string;
  fin: string;
  quoi: string;
  /** Passage concerné (le facteur et les cavaliers d'un même passage ne se gênent pas). */
  passage?: string;
  role: "cavalier" | "echauffement" | "coach" | "facteur" | "juge" | "placeur";
}

/** Tout ce que chaque personne a à faire, avec les heures (cavaliers compris, de l'échauffement à la fin du passage). */
export function occupations(sessions: LigneSession[], journee: Journee): Occupation[] {
  const res: Occupation[] = [];
  const ajoute = (personne: string | undefined, o: Omit<Occupation, "personne">) => { if (personne?.trim()) res.push({ personne: personne.trim(), ...o }); };
  for (const s of sessions) {
    const r = journee.sessions[s.cle] || {};
    ajoute(r.juge, { debut: s.debut, fin: s.fin, quoi: `juge à ${s.debut}`, role: "juge" });
    ajoute(r.placeur, { debut: s.debut, fin: s.fin, quoi: `placeur à ${s.debut}`, role: "placeur" });
    for (const p of s.passages) {
      for (const c of p.cavaliers) ajoute(c, { debut: p.echauffement, fin: p.fin, quoi: `cavalier « ${p.equipe} » (échauffement ${p.echauffement}, passage ${p.debut})`, passage: p.cle, role: "cavalier" });
      const rp = journee.passages[p.cle] || {};
      ajoute(rp.echauffement, { debut: p.echauffement, fin: p.debut, quoi: `échauffement « ${p.equipe} » à ${p.echauffement}`, passage: p.cle, role: "echauffement" });
      ajoute(rp.coach, { debut: p.debut, fin: p.fin, quoi: `coach « ${p.equipe} » à ${p.debut}`, passage: p.cle, role: "coach" });
      ajoute(rp.facteur, { debut: p.debut, fin: p.fin, quoi: `facteur « ${p.equipe} » à ${p.debut}`, passage: p.cle, role: "facteur" });
    }
  }
  return res;
}

/** Une personne par ligne, ses tâches dans l'ordre (« qui fait quoi à quelle heure »). */
export function parPersonne(occ: Occupation[]): { personne: string; taches: Occupation[] }[] {
  const m = new Map<string, { personne: string; taches: Occupation[] }>();
  for (const o of occ) {
    const k = cle(o.personne);
    if (!m.has(k)) m.set(k, { personne: o.personne, taches: [] });
    m.get(k)!.taches.push(o);
  }
  return [...m.values()]
    .map((p) => ({ ...p, taches: p.taches.sort((a, b) => a.debut.localeCompare(b.debut)) }))
    .sort((a, b) => a.taches[0].debut.localeCompare(b.taches[0].debut) || a.personne.localeCompare(b.personne, "fr"));
}

export interface AlerteJournee { niveau: "bloquant" | "attention"; message: string }

/** Personne attendue à deux endroits, juge ou placeur manquant. */
export function verifierJournee(sessions: LigneSession[], journee: Journee): AlerteJournee[] {
  const alertes: AlerteJournee[] = [];
  for (const s of sessions) {
    const r = journee.sessions[s.cle] || {};
    const manque = [!r.juge?.trim() && "juge", !r.placeur?.trim() && "placeur"].filter(Boolean);
    if (manque.length) alertes.push({ niveau: "attention", message: `Session de ${s.debut} : ${manque.join(" et ")} à nommer (2 points par jeu perdus tant qu'ils ne sont pas à la table).` });
  }
  const occ = occupations(sessions, journee);
  const vus = new Set<string>();
  for (let i = 0; i < occ.length; i++) for (let j = i + 1; j < occ.length; j++) {
    const a = occ[i], b = occ[j];
    if (cle(a.personne) !== cle(b.personne)) continue;
    // Le facteur est souvent le 5ᵉ cavalier de l'équipe : pas de conflit dans son propre passage.
    if (a.passage && a.passage === b.passage && [a.role, b.role].includes("facteur") && [a.role, b.role].includes("cavalier")) continue;
    if (a.role === "cavalier" && b.role === "cavalier" && a.passage === b.passage) continue;
    const da = enMinutes(a.debut) ?? 0, fa = enMinutes(a.fin) ?? 0, db = enMinutes(b.debut) ?? 0, fb = enMinutes(b.fin) ?? 0;
    if (!(da < fb && db < fa)) continue;
    const k = [cle(a.personne), a.quoi, b.quoi].sort().join("|");
    if (vus.has(k)) continue;
    vus.add(k);
    alertes.push({ niveau: "bloquant", message: `${a.personne} est attendu(e) à deux endroits : ${a.quoi} et ${b.quoi}.` });
  }
  return alertes;
}

export interface LigneTable {
  mancheId: string;
  debut: string;
  fin: string;
  piste: number;
  epreuveIds: string[];
  tour: number;
  clubs: { clubId: string; juge: string; placeur: string }[];
}

/** Feuille de table du club qui accueille : pour chaque session, le juge et le placeur de chaque club qui y court. */
export function feuilleTable(manches: MancheHoraire[], journees: Journee[]): LigneTable[] {
  const parClub = new Map(journees.map((j) => [j.clubId, j]));
  return [...manches]
    .sort((a, b) => a.debut.localeCompare(b.debut) || a.piste - b.piste)
    .map((m) => {
      const clubs = [...new Set(m.equipeIds.map((id) => id.split("/")[0]))];
      const equipesDu = (clubId: string) => m.equipeIds.filter((id) => id.split("/")[0] === clubId).map((id) => id.slice(clubId.length + 1));
      return {
        mancheId: m.id, debut: m.debut, fin: m.fin, piste: m.piste, epreuveIds: m.categorieIds, tour: m.tour,
        clubs: clubs.map((clubId) => {
          const r = parClub.get(clubId)?.sessions[cleSession(equipesDu(clubId), m.tour)] || {};
          return { clubId, juge: r.juge?.trim() || "", placeur: r.placeur?.trim() || "" };
        }),
      };
    });
}

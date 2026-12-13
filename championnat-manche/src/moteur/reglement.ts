/**
 * Règlement du championnat de la Manche de Pony Games, saison 2026-2027
 * (document transmis par Nicolas le 13/12/2026) : épreuves, années de
 * naissance, surclassement, participations d'un cavalier dans la journée.
 *
 * Ce qui n'est pas écrit dans le règlement est marqué « à confirmer » et reste
 * réglable dans l'application (durées des manches surtout).
 *
 * Aucun import : testé par tests/unit/championnat-horaires.test.ts.
 */

export type Indice = 3 | 2 | 1 | "elite";
export type Format = "equipe" | "paire";
/** Tranches d'âge, de la plus jeune à la plus âgée. */
export type Tranche = "s5" | "u9" | "poussins" | "benjamins" | "minimes" | "cadets" | "juniors" | "club";

export interface EpreuveReglement {
  id: string;
  nom: string;
  format: Format;
  indice: Indice;
  /** Tranches admises sans surclassement ; vide = toutes les tranches (épreuve « tous âges »). */
  tranches: Tranche[];
  /** Jeux au programme (minimum du règlement). */
  jeux: number;
  /** Cavaliers par équipe : titulaires, et remplaçant autorisé. */
  cavaliers: { titulaires: number; remplacants: number };
  /** Durée d'une manche en minutes (validées par Nicolas le 13/12/2026), réglable par concours. */
  dureeMin: number;
  /** Classement à la vitesse (la Série 5 classe premiers tous ceux qui ont rempli leurs contrats). */
  classement: boolean;
  /** Pas de surclassement possible (Série 5 : 4-7 ans tenus en main). */
  sansSurclassement?: boolean;
}

/** Années de naissance de chaque tranche, saison 2026-2027 (règlement, p. 2). */
export const ANNEES_TRANCHES_2026_2027: Record<Exclude<Tranche, "club" | "s5" | "u9">, [number, number]> = {
  poussins: [2017, 2018],
  benjamins: [2015, 2016],
  minimes: [2013, 2014],
  cadets: [2011, 2012],
  juniors: [2009, 2010],
};
/**
 * Les âges du règlement se comptent en fin de saison : 2027 pour 2026-2027
 * (poussins nés en 2017-2018 = 9-10 ans). Une saison suivante décale tout d'un an.
 */
export const ANNEE_AGE_2026_2027 = 2027;

const ORDRE_TRANCHES: Tranche[] = ["s5", "u9", "poussins", "benjamins", "minimes", "cadets", "juniors", "club"];

/**
 * Tranche d'âge d'après l'année de naissance : les cinq tranches du règlement ;
 * « club » au-delà des juniors (adultes) ; « s5 » de 4 à 7 ans (Série 5) ;
 * « u9 » pour 8 ans, entre la Série 5 et les poussins (surclassement seulement).
 */
export function trancheDeNaissance(annee: number, anneeAge = ANNEE_AGE_2026_2027): Tranche | null {
  const decalage = anneeAge - ANNEE_AGE_2026_2027;
  for (const [t, [a, b]] of Object.entries(ANNEES_TRANCHES_2026_2027))
    if (annee - decalage >= a && annee - decalage <= b) return t as Tranche;
  const age = anneeAge - annee;
  if (age >= 19) return "club";
  if (age === 8) return "u9";
  if (age >= 4 && age <= 7) return "s5";
  return null;
}

const EQUIPE = { titulaires: 4, remplacants: 1 };
const PAIRE = { titulaires: 2, remplacants: 0 };
const PAIRE_DECOUVERTE = { titulaires: 2, remplacants: 1 };

/** Épreuves du championnat 2026-2027 (règlement, p. 1). Durées validées par Nicolas le 13/12/2026 : paire 30 min, équipe 45 min, paire élite 35 min. */
export const EPREUVES_2026_2027: EpreuveReglement[] = [
  // Découverte (indice 3) : un remplaçant possible, donc 3 cavaliers ; deux coachs autorisés.
  { id: "serie5", nom: "Série 5 (4-7 ans, tenus en main)", format: "paire", indice: 3, tranches: ["s5"], jeux: 5, cavaliers: PAIRE_DECOUVERTE, dureeMin: 30, classement: false, sansSurclassement: true },
  { id: "serie4", nom: "Série 4 (découverte)", format: "paire", indice: 3, tranches: [], jeux: 6, cavaliers: PAIRE_DECOUVERTE, dureeMin: 30, classement: true },
  // Équipes par âge (indice 2).
  { id: "poussins", nom: "Poussins", format: "equipe", indice: 2, tranches: ["poussins"], jeux: 6, cavaliers: EQUIPE, dureeMin: 45, classement: true },
  { id: "benjamins", nom: "Benjamins", format: "equipe", indice: 2, tranches: ["benjamins"], jeux: 6, cavaliers: EQUIPE, dureeMin: 45, classement: true },
  { id: "minimes", nom: "Minimes", format: "equipe", indice: 2, tranches: ["minimes"], jeux: 6, cavaliers: EQUIPE, dureeMin: 45, classement: true },
  { id: "cadets", nom: "Cadets", format: "equipe", indice: 2, tranches: ["cadets"], jeux: 6, cavaliers: EQUIPE, dureeMin: 45, classement: true },
  { id: "juniors", nom: "Juniors", format: "equipe", indice: 2, tranches: ["juniors"], jeux: 6, cavaliers: EQUIPE, dureeMin: 45, classement: true },
  { id: "club", nom: "Club (dès 15 ans)", format: "equipe", indice: 2, tranches: ["cadets", "juniors", "club"], jeux: 6, cavaliers: EQUIPE, dureeMin: 45, classement: true },
  // Indice 1 en équipe : une seule épreuve, tous âges confondus (challenge de la Manche).
  { id: "indice1", nom: "Indice 1 (tous âges)", format: "equipe", indice: 1, tranches: [], jeux: 8, cavaliers: EQUIPE, dureeMin: 45, classement: true },
  // Paires.
  { id: "paire-p2", nom: "Paire Poussins 2", format: "paire", indice: 2, tranches: ["poussins"], jeux: 6, cavaliers: PAIRE, dureeMin: 30, classement: true },
  { id: "paire-bm2", nom: "Paire BM2 (benjamins-minimes)", format: "paire", indice: 2, tranches: ["benjamins", "minimes"], jeux: 6, cavaliers: PAIRE, dureeMin: 30, classement: true },
  { id: "paire-cjc2", nom: "Paire CJC2 (cadets-juniors-club)", format: "paire", indice: 2, tranches: ["cadets", "juniors", "club"], jeux: 6, cavaliers: PAIRE, dureeMin: 30, classement: true },
  { id: "paire-i1", nom: "Paire indice 1 (tous âges)", format: "paire", indice: 1, tranches: [], jeux: 8, cavaliers: PAIRE, dureeMin: 30, classement: true },
  { id: "paire-elite", nom: "Paire élite (tous âges)", format: "paire", indice: "elite", tranches: [], jeux: 8, cavaliers: PAIRE, dureeMin: 35, classement: true },
];

/**
 * Âge et niveau de chaque épreuve, de 0 (les plus jeunes) à 1 (les grands) :
 * les plus jeunes vont de préférence sur les plus petites pistes (demande de
 * Nicolas du 13/12/2026). Une épreuve absente compte au milieu.
 */
export const MATURITE_EPREUVES: Record<string, number> = {
  serie5: 0, poussins: 0.15, "paire-p2": 0.15, serie4: 0.3, benjamins: 0.35, "paire-bm2": 0.45, minimes: 0.5,
  cadets: 0.7, "paire-cjc2": 0.75, juniors: 0.8, club: 0.85, indice1: 0.9, "paire-i1": 0.9, "paire-elite": 1,
};

/** Lignes (couloirs) de la remorque du COREN : 5. */
export const LIGNES_PAR_DEFAUT = 5;

/** Engagements et reversement à l'organisateur de la finale (règlement, p. 4). */
export const TARIFS_2026_2027 = {
  engagement: { equipe: 55, paire: 30 },
  reversementFinale: { equipe: 5, paire: 3 },
  /** TVA 5,5 % (droit d'utilisation des installations, « animation pony-games »). */
  tauxTva: 5.5,
};

/** Points au classement du championnat par place (p. 3) : 10, 8, 7, 6, 5, 4… */
export function pointsChampionnat(place: number): number {
  if (place < 1) return 0;
  if (place === 1) return 10;
  return Math.max(0, 10 - place);
}

/** Participations d'un cavalier dans la journée : 3 (organisateurs, 13/12/2026 ; le règlement écrit 2). Réglable par concours. */
export const MAX_PARTICIPATIONS_PAR_DEFAUT = 3;

const RANG_INDICE: Record<string, number> = { "3": 0, "2": 1, "1": 2, elite: 3 };

/** Une tranche peut-elle courir une épreuve (surclassement de 2 catégories au plus, jamais vers le bas) ? */
export function trancheAdmise(t: Tranche, e: EpreuveReglement): boolean {
  if (!e.tranches.length) return true;
  if (e.tranches.includes(t)) return true;
  if (e.sansSurclassement) return false;
  const r = ORDRE_TRANCHES.indexOf(t);
  return e.tranches.some((x) => { const cible = ORDRE_TRANCHES.indexOf(x); return cible > r && cible - r <= 2; });
}

export interface AlerteEngagement { niveau: "bloquant" | "attention"; message: string }

/**
 * Engagements d'une journée au regard du règlement :
 *  - `maxParticipations` par cavalier (3 par défaut : choix des organisateurs du
 *    13/12/2026, le règlement écrit 2), jamais dans la même épreuve ;
 *  - indices différents : niveaux consécutifs (au plus un niveau d'écart) ;
 *  - âge admis dans l'épreuve (surclassement de 2 catégories au plus) ;
 *  - nombre de cavaliers de l'équipe.
 * `naissances` : année de naissance par nom de cavalier (même écriture que dans les équipes).
 */
export function verifierEngagements(
  equipes: { id: string; nom: string; categorieId: string; cavaliers: string[] }[],
  epreuves: EpreuveReglement[],
  naissances: Record<string, number | undefined>,
  maxParticipations = MAX_PARTICIPATIONS_PAR_DEFAUT,
): AlerteEngagement[] {
  const alertes: AlerteEngagement[] = [];
  const ep = new Map(epreuves.map((e) => [e.id, e]));
  const participations = new Map<string, EpreuveReglement[]>();
  for (const q of equipes) {
    const e = ep.get(q.categorieId);
    if (!e) { alertes.push({ niveau: "bloquant", message: `« ${q.nom} » : épreuve inconnue.` }); continue; }
    const n = new Set(q.cavaliers.map((c) => c.trim()).filter(Boolean)).size;
    const max = e.cavaliers.titulaires + e.cavaliers.remplacants;
    if (n < e.cavaliers.titulaires || n > max)
      alertes.push({ niveau: "bloquant", message: `« ${q.nom} » (${e.nom}) : ${n} cavalier(s), il en faut ${e.cavaliers.titulaires}${e.cavaliers.remplacants ? ` à ${max} (remplaçant compris)` : ""}.` });
    for (const c of new Set(q.cavaliers.map((x) => x.trim()).filter(Boolean))) {
      (participations.get(c) || participations.set(c, []).get(c)!).push(e);
      const annee = naissances[c];
      if (!annee) { if (e.tranches.length) alertes.push({ niveau: "attention", message: `${c} : année de naissance manquante, âge non vérifié pour ${e.nom}.` }); continue; }
      const t = trancheDeNaissance(annee);
      if (!t) alertes.push({ niveau: "attention", message: `${c} (né en ${annee}) : âge hors des tranches du championnat.` });
      else if (!trancheAdmise(t, e)) alertes.push({ niveau: "bloquant", message: `${c} (né en ${annee}) ne peut pas courir en ${e.nom} : surclassement de 2 catégories au plus.` });
    }
  }
  for (const [c, liste] of participations) {
    if (liste.length > maxParticipations) alertes.push({ niveau: "bloquant", message: `${c} est engagé ${liste.length} fois : ${maxParticipations} participations au plus dans la journée.` });
    const ids = liste.map((e) => e.id);
    if (new Set(ids).size < ids.length) alertes.push({ niveau: "bloquant", message: `${c} est engagé deux fois dans la même épreuve.` });
    const rangs = liste.map((e) => RANG_INDICE[String(e.indice)]);
    if (rangs.length > 1 && Math.max(...rangs) - Math.min(...rangs) > 1)
      alertes.push({ niveau: "bloquant", message: `${c} : indices non consécutifs (${liste.map((e) => e.nom).join(", ")}).` });
  }
  return alertes;
}

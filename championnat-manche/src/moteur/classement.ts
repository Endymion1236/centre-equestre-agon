/**
 * Résultats d'un concours et classement du championnat (demande du 13/12/2026).
 * Le club qui accueille saisit la place de chaque équipe dans son épreuve ; les
 * points du règlement s'en déduisent (10, 8, 7… `pointsChampionnat`) ; le
 * classement de la saison additionne les points de chaque équipe, épreuve par
 * épreuve, sur les concours dont les résultats sont publiés.
 *
 * Une équipe se reconnaît d'un concours à l'autre à son club, son épreuve et son
 * nom (sans accents ni majuscules).
 *
 * Aucun import d'application : testé par tests/unit/championnat-classement.test.ts.
 */
import { pointsChampionnat } from "./reglement";

export interface LigneResultat {
  equipeId: string;
  epreuveId: string;
  clubId: string;
  equipe: string;
  /** Place dans l'épreuve (1 = premier) ; null = pas classée (abandon, non partante). */
  place: number | null;
}

/** Document resultats/{concoursId}. */
export interface ResultatsConcours {
  concoursId: string;
  nom: string;
  date: string;
  publie: boolean;
  lignes: LigneResultat[];
  /** Noms des clubs (page publique du classement, sans connexion). */
  nomsClubs?: Record<string, string>;
}

const cle = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
export const cleEquipe = (l: Pick<LigneResultat, "clubId" | "epreuveId" | "equipe">) => `${l.clubId}|${l.epreuveId}|${cle(l.equipe)}`;

export const pointsDeLigne = (l: LigneResultat) => (l.place ? pointsChampionnat(l.place) : 0);

/** Lignes d'une épreuve triées par place (non classées à la fin). */
export function lignesTriees(lignes: LigneResultat[], epreuveId: string): LigneResultat[] {
  return lignes.filter((l) => l.epreuveId === epreuveId)
    .sort((a, b) => (a.place ?? 999) - (b.place ?? 999) || a.equipe.localeCompare(b.equipe, "fr"));
}

/** Contrôle de la saisie : places manquantes, places sautées, places au-delà du nombre d'équipes. */
export function verifierPlaces(lignes: LigneResultat[]): string[] {
  const res: string[] = [];
  for (const ep of [...new Set(lignes.map((l) => l.epreuveId))]) {
    const ls = lignes.filter((l) => l.epreuveId === ep);
    const manque = ls.filter((l) => l.place == null).length;
    if (manque) res.push(`${ep} : ${manque} équipe(s) sans place (non classées, 0 point).`);
    const places = ls.map((l) => l.place).filter((p): p is number => p != null);
    if (places.some((p) => p > ls.length)) res.push(`${ep} : une place dépasse le nombre d'équipes (${ls.length}).`);
    const vues = [...new Set(places)].sort((a, b) => a - b);
    // Ex aequo permis (deux 3es, puis 5e) ; un trou sans ex aequo est sans doute une erreur.
    let attendu = 1;
    for (const p of vues) {
      const n = places.filter((x) => x === p).length;
      if (p > attendu) { res.push(`${ep} : place ${attendu} absente (après ex aequo, sauter une place est normal).`); break; }
      attendu = p + n;
    }
  }
  return res;
}

export interface LigneClassement {
  cle: string;
  clubId: string;
  equipe: string;
  /** Points par concours (id → points), absents = pas couru. */
  parConcours: Record<string, number>;
  total: number;
  rang: number;
}

/** Classement de la saison par épreuve, sur les résultats publiés. */
export function classementSaison(resultats: ResultatsConcours[]): Record<string, LigneClassement[]> {
  const parEpreuve: Record<string, Map<string, LigneClassement>> = {};
  for (const r of resultats.filter((x) => x.publie)) for (const l of r.lignes) {
    const m = (parEpreuve[l.epreuveId] ||= new Map());
    const k = cleEquipe(l);
    const ligne = m.get(k) || { cle: k, clubId: l.clubId, equipe: l.equipe, parConcours: {}, total: 0, rang: 0 };
    ligne.parConcours[r.concoursId] = pointsDeLigne(l);
    ligne.total = Object.values(ligne.parConcours).reduce((a, b) => a + b, 0);
    m.set(k, ligne);
  }
  const res: Record<string, LigneClassement[]> = {};
  for (const [ep, m] of Object.entries(parEpreuve)) {
    const ls = [...m.values()].sort((a, b) => b.total - a.total || a.equipe.localeCompare(b.equipe, "fr"));
    ls.forEach((l, i) => { l.rang = i > 0 && l.total === ls[i - 1].total ? ls[i - 1].rang : i + 1; });
    res[ep] = ls;
  }
  return res;
}

/**
 * Le jour J : retards annoncés par le club qui accueille (demande du 13/12/2026).
 * « +10 min à partir de 10:30 » décale toutes les manches qui n'ont pas encore
 * commencé à cette heure ; chaque club voit aussitôt les nouvelles heures
 * (et « Ma journée » se recalcule : préparation, échauffement).
 *
 * Aucun import d'application : testé par tests/unit/championnat-direct.test.ts.
 */
import { enHeure, enMinutes, type MancheHoraire } from "./horaires";

export interface Retard {
  /** Heure à partir de laquelle les manches sont décalées (« 10:30 »). */
  aPartirDe: string;
  /** Minutes ajoutées (négatif = on rattrape du temps). */
  minutes: number;
  /** Quand le décalage a été annoncé (ISO). */
  le: string;
}

/** Décale les manches qui commencent à `aPartirDe` ou plus tard. Une manche n'est jamais avancée avant `aPartirDe`. */
export function decalerManches(manches: MancheHoraire[], aPartirDe: string, minutes: number): MancheHoraire[] {
  const seuil = enMinutes(aPartirDe);
  if (seuil == null || !minutes) return manches;
  // Même décalage pour toutes (l'ordre et les écarts restent) ; en rattrapant, la
  // première manche concernée ne part pas avant l'heure annoncée.
  const concernees = manches.map((m) => enMinutes(m.debut)).filter((d): d is number => d != null && d >= seuil);
  if (!concernees.length) return manches;
  const decal = Math.max(minutes, seuil - Math.min(...concernees));
  if (!decal) return manches;
  return manches.map((m) => {
    const d = enMinutes(m.debut), f = enMinutes(m.fin);
    if (d == null || f == null || d < seuil) return m;
    return { ...m, debut: enHeure(d + decal), fin: enHeure(f + decal) };
  });
}

/** Retard cumulé annoncé (somme des décalages), pour l'affichage « +15 min ». */
export function retardTotal(retards: Retard[] | undefined): number {
  return (retards || []).reduce((n, r) => n + r.minutes, 0);
}

/** Phrase pour les clubs et les familles. */
export function phraseRetard(retards: Retard[] | undefined): string | null {
  const t = retardTotal(retards);
  if (!retards?.length || !t) return null;
  const dernier = retards[retards.length - 1];
  return t > 0
    ? `Retard de ${t} min sur le programme : les heures ci-dessous sont à jour (dernière annonce à ${dernier.aPartirDe}).`
    : `Avance de ${-t} min sur le programme : les heures ci-dessous sont à jour.`;
}

/** Heure de maintenant, arrondie au pas de 5 min (« 10:35 »). */
export function heureCourante(maintenant: Date = new Date()): string {
  const m = maintenant.getHours() * 60 + maintenant.getMinutes();
  return enHeure(Math.floor(m / 5) * 5);
}

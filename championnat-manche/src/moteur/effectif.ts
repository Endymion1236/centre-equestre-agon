/**
 * Mémoire d'un club d'un concours à l'autre (demande de Nicolas du 13/12/2026) :
 * ses cavaliers et leur année de naissance, ses poneys et ses équipes. Elle se
 * remplit seule à chaque enregistrement des engagements ; pour un nouveau
 * concours, le club reprend une équipe en un geste et l'année de naissance se
 * complète d'elle-même.
 *
 * Rangée dans effectifs/{clubId}, lue et écrite par le club seul (et la
 * coordination). Aucun import d'application : testé par
 * tests/unit/championnat-effectif.test.ts.
 */
import type { CavalierSaisi, Engagement, EquipeSaisie } from "./preparation";

export interface EquipeMemorisee {
  epreuveId: string;
  nom: string;
  cavaliers: CavalierSaisi[];
  poneys: string[];
  /** AAAA-MM-JJ du dernier concours où elle a été engagée. */
  vueLe?: string;
}

export interface Effectif {
  clubId: string;
  cavaliers: { nom: string; naissance?: number | null }[];
  poneys: string[];
  equipes: EquipeMemorisee[];
}

export const effectifVide = (clubId: string): Effectif => ({ clubId, cavaliers: [], poneys: [], equipes: [] });

const cle = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const LIMITE = 400;

/**
 * Ajoute à la mémoire ce qui vient d'être engagé : nouveaux cavaliers (l'année
 * saisie remplace l'ancienne, une case vide ne l'efface pas), nouveaux poneys,
 * équipes (même nom et même épreuve = la même, remplacée par sa dernière version).
 */
export function fusionnerEffectif(effectif: Effectif, engagement: Engagement, date: string): Effectif {
  const cav = new Map(effectif.cavaliers.map((c) => [cle(c.nom), { ...c }]));
  const pon = new Map(effectif.poneys.map((p) => [cle(p), p]));
  const eqs = new Map(effectif.equipes.map((q) => [`${q.epreuveId}|${cle(q.nom)}`, q]));
  for (const q of engagement.equipes) {
    for (const c of q.cavaliers) {
      const nom = c.nom.trim(); if (!nom) continue;
      const deja = cav.get(cle(nom));
      cav.set(cle(nom), { nom: deja?.nom || nom, naissance: c.naissance ?? deja?.naissance ?? null });
    }
    for (const p of q.poneys) { const n = p.trim(); if (n && !pon.has(cle(n))) pon.set(cle(n), n); }
    if (!q.nom.trim() || !q.cavaliers.some((c) => c.nom.trim())) continue;
    eqs.set(`${q.epreuveId}|${cle(q.nom)}`, {
      epreuveId: q.epreuveId, nom: q.nom.trim(), vueLe: date,
      cavaliers: q.cavaliers.map((c) => ({ nom: c.nom.trim(), naissance: c.naissance ?? null })),
      poneys: q.poneys.map((p) => p.trim()),
    });
  }
  return {
    clubId: effectif.clubId,
    cavaliers: [...cav.values()].sort((a, b) => a.nom.localeCompare(b.nom, "fr")).slice(0, LIMITE),
    poneys: [...pon.values()].sort((a, b) => a.localeCompare(b, "fr")).slice(0, LIMITE),
    equipes: [...eqs.values()].sort((a, b) => (b.vueLe || "").localeCompare(a.vueLe || "") || a.nom.localeCompare(b.nom, "fr")).slice(0, 120),
  };
}

/** Année de naissance connue d'un cavalier (nom écrit avec ou sans accents ni majuscules). */
export function naissanceConnue(effectif: Effectif | null, nom: string): number | null {
  if (!effectif || !nom.trim()) return null;
  return effectif.cavaliers.find((c) => cle(c.nom) === cle(nom))?.naissance ?? null;
}

/** Équipes de la mémoire qu'on peut reprendre : épreuve ouverte, pas déjà engagée sous ce nom. */
export function equipesAReprendre(effectif: Effectif | null, ouvertes: string[], deja: EquipeSaisie[]): EquipeMemorisee[] {
  if (!effectif) return [];
  const pris = new Set(deja.map((q) => `${q.epreuveId}|${cle(q.nom)}`));
  return effectif.equipes.filter((q) => ouvertes.includes(q.epreuveId) && !pris.has(`${q.epreuveId}|${cle(q.nom)}`));
}

/** Copie d'une équipe mémorisée pour le concours en cours, années de naissance à jour. */
export function reprendreEquipe(q: EquipeMemorisee, id: string, effectif: Effectif): EquipeSaisie {
  return {
    id, epreuveId: q.epreuveId, nom: q.nom,
    cavaliers: q.cavaliers.map((c) => ({ nom: c.nom, naissance: naissanceConnue(effectif, c.nom) ?? c.naissance ?? null })),
    poneys: [...q.poneys],
  };
}

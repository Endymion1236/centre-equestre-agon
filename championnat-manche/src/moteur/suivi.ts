/**
 * Suivi des engagements d'un concours (club qui accueille, coordination) : qui a
 * engagé, combien d'équipes et de paires, le montant dû, réglé ou non, le
 * reversement pour la finale, et les clubs qui n'ont encore rien engagé.
 *
 * Aucun import d'application : testé par tests/unit/championnat-suivi.test.ts.
 */
import { montantsClub, type Club, type Engagement } from "./preparation";

export interface Paiements { clubs: Record<string, { paye: boolean; le?: string | null }> }

export interface LigneSuivi { clubId: string; nom: string; equipes: number; paires: number; total: number; reversement: number; paye: boolean }

export function suiviEngagements(clubs: Club[], engagements: Engagement[], paiements: Paiements | null) {
  const parClub = new Map(engagements.filter((e) => e.equipes.length).map((e) => [e.clubId, e]));
  const lignes: LigneSuivi[] = [...parClub.values()].map((e) => {
    const m = montantsClub(e);
    return { clubId: e.clubId, nom: clubs.find((c) => c.id === e.clubId)?.nom || e.clubId, equipes: m.equipes, paires: m.paires, total: m.total, reversement: m.reversementFinale, paye: !!paiements?.clubs?.[e.clubId]?.paye };
  }).sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  const sansEngagement = clubs.filter((c) => !parClub.has(c.id)).map((c) => c.nom).sort((a, b) => a.localeCompare(b, "fr"));
  const somme = (f: (l: LigneSuivi) => number) => lignes.reduce((n, l) => n + f(l), 0);
  return {
    lignes, sansEngagement,
    totaux: { equipes: somme((l) => l.equipes), paires: somme((l) => l.paires), du: somme((l) => l.total), regle: somme((l) => (l.paye ? l.total : 0)), reversement: somme((l) => l.reversement) },
  };
}

/** Jeux d'une épreuve saisis un par ligne (« 1. Slalom » ou « Slalom ») : liste propre. */
export function listeJeux(texte: string | undefined): string[] {
  return (texte || "").split(/\r?\n/).map((l) => l.replace(/^\s*\d+[.)-]?\s*/, "").trim()).filter(Boolean);
}

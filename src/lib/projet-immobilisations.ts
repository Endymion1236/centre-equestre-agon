/**
 * src/lib/projet-immobilisations.ts — les achats durables déjà faits, lus
 * dans Dépenses, pour le projet à trois ans.
 *
 * Demande de Nicolas (30/11/2026) : « cette année j'ai déjà acheté une
 * imprimante 3D à 1 000 € à amortir et un poney à 2 600 €, ça se voit où ? »
 * Une ligne de Dépenses classée « Immobilisation — à amortir » devient un
 * investissement du projet : payé comptant à la date du débit, amorti selon
 * son compte, aux durées que le cabinet applique dans le bilan 2026
 * (chevaux et poneys 3 ans, informatique et machines 5 ans, matériel
 * agricole 4 ans, véhicules 5 ans, aménagements 10 ans).
 *
 * Montant amorti : le HT lu sur la facture quand il y en a une (la TVA d'une
 * immobilisation se récupère), sinon le montant payé (achat à un particulier,
 * sans TVA). Pur (tests/unit/projet-trois-ans.test.ts).
 */
import { ventilerDepense, COMPTES } from "./plan-comptable-achats";
import type { Investissement } from "./projet-trois-ans";

export const CATEGORIE_IMMOBILISATION_PROJET = "Immobilisation — à amortir";

/** Durée d'amortissement (années) selon le compte, d'après le bilan 2026. */
export function dureeParCompte(compte: string): number {
  if (/^2431/.test(compte)) return 3;
  if (/^2154/.test(compte)) return 4;
  if (/^2121|^213/.test(compte)) return 10;
  return 5;
}

export interface LigneImmobilisation {
  id: string;
  fournisseur?: string;
  note?: string;
  montant: number;
  dateOperation?: string;
  mois?: string;
  poste?: string;
  immobilisation?: boolean;
  rapprochementExclu?: boolean;
  doublonProbable?: boolean;
  depensePersonnelle?: boolean;
  extraction?: { ht?: unknown; devise?: unknown; fournisseur?: unknown } | null;
}

export function estImmobilisation(l: LigneImmobilisation): boolean {
  return (!!l.immobilisation || l.poste === CATEGORIE_IMMOBILISATION_PROJET) && !l.rapprochementExclu && !l.doublonProbable && !l.depensePersonnelle && l.montant > 0;
}

/** Lignes de Dépenses → investissements du projet (lecture seule, `source: "depenses"`). */
export function immobilisationsDesDepenses(lignes: LigneImmobilisation[]): Investissement[] {
  return lignes.filter(estImmobilisation).map((l) => {
    const v = ventilerDepense({ poste: CATEGORIE_IMMOBILISATION_PROJET, fournisseur: [l.fournisseur, l.note, l.extraction?.fournisseur].filter(Boolean).join(" "), immobilisation: true });
    const ht = Number(l.extraction?.ht);
    const montant = Number.isFinite(ht) && ht > 0 && ht <= l.montant + 0.01 && (!l.extraction?.devise || l.extraction.devise === "EUR") ? ht : l.montant;
    const date = /^\d{4}-\d{2}/.test(l.dateOperation || "") ? l.dateOperation!.slice(0, 7) : (l.mois || "2026-07");
    return {
      id: `dep-${l.id}`,
      libelle: [l.fournisseur || "Achat", l.note].filter(Boolean).join(" — ").slice(0, 80),
      montant: Math.round(montant * 100) / 100,
      date,
      dureeAmortissement: dureeParCompte(v.compte),
      financement: "comptant" as const,
      tauxEmprunt: 0,
      dureeEmprunt: 1,
      source: "depenses" as const,
      compte: v.compte ? `${v.compte} ${COMPTES[v.compte] || ""}`.trim() : "compte à préciser",
    };
  });
}

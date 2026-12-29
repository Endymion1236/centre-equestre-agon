/**
 * Changement de RIB d'une famille en prélèvement (question du 29/12/2026 :
 * « je change le RIB seulement ? »). Le nouveau compte = un nouveau mandat,
 * l'ancien est révoqué ; mais les prélèvements À VENIR gardaient l'ancien
 * mandat, et la remise suivante aurait prélevé l'ancien compte (rejet, frais).
 *
 * Pur, sans import (tests/unit/sepa-changement-rib.test.ts).
 */

export interface EcheanceRib { id: string; familyId?: string; mandatId?: string; status?: string }
export interface MandatRib { mandatId: string; status?: string; familyName?: string; familyId?: string }

/** Échéances encore à prélever de la famille, portées par un mandat remplacé. */
export function echeancesAReporter(echeances: EcheanceRib[], familyId: string, mandatsRemplaces: string[]): string[] {
  const anciens = new Set(mandatsRemplaces.filter(Boolean));
  return echeances
    .filter((e) => e.familyId === familyId && e.status === "pending" && anciens.has(String(e.mandatId || "")))
    .map((e) => e.id);
}

/**
 * Avant une remise : échéances dont le mandat n'est plus actif (révoqué,
 * introuvable). Elles ne doivent pas partir : la banque les rejetterait.
 */
export function echeancesSansMandatActif<E extends { mandatId?: string; familyName?: string }>(echeances: E[], mandats: MandatRib[]): E[] {
  const actifs = new Set(mandats.filter((m) => m.status === "active").map((m) => m.mandatId));
  return echeances.filter((e) => !actifs.has(String(e.mandatId || "")));
}

/**
 * Réparation : le mandat actif qui remplace celui d'une échéance, quand la
 * famille en a exactement UN (RIB changé avant le 29/12/2026, échéances
 * restées sur l'ancien mandat). Deux mandats actifs (père et mère) : on ne
 * choisit pas à la place du gérant.
 */
export function mandatDeRemplacement(e: { familyId?: string }, mandats: MandatRib[]): string | null {
  const actifs = mandats.filter((m) => m.status === "active" && m.familyId === e.familyId);
  return actifs.length === 1 ? actifs[0].mandatId : null;
}

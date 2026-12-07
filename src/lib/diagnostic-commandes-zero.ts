type Signal = { status?: unknown; totalTTC?: unknown; paidAmount?: unknown; paymentMode?: unknown;
  paymentRef?: unknown; isFree?: unknown; isInstitutional?: unknown; };
/** Aide à la lecture : un statut 'paid' peut représenter un suivi administratif.
 * Ne filtre ni ne modifie les entrées du diagnostic en ligne. */
export function natureCommandeSansLien(c: Signal) {
  if (c.status !== "paid" || c.totalTTC !== 0 || c.paidAmount !== 0 ||
      (c.paymentRef !== "" && c.paymentRef !== null && c.paymentRef !== undefined)) return "a_verifier";
  if (c.paymentMode === "offert" && c.isFree === true &&
      (c.isInstitutional === false || c.isInstitutional == null)) return "offert";
  if (c.paymentMode === "institutionnel" && c.isInstitutional === true &&
      (c.isFree === false || c.isFree == null)) return "institutionnel_facturation_separee";
  return "a_verifier";
}

export function resumerCommandesSansLien(commandes: readonly Signal[]) {
  const bilan = { offertes: 0, institutionnelles: 0, aVerifier: 0 };
  for (const commande of commandes) {
    switch (natureCommandeSansLien(commande)) {
      case "offert": bilan.offertes++; break;
      case "institutionnel_facturation_separee": bilan.institutionnelles++; break;
      default: bilan.aVerifier++;
    }
  }
  return bilan;
}

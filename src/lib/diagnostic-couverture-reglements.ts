/** Comparaison agrégée, jamais une preuve d’encaissement ni un FEC. */
type Commande = { id: string; date?: Date; status?: unknown; paidAmount?: unknown };
type Ligne = {
  paymentId?: unknown; montant?: unknown; mode?: unknown;
  correctionDe?: unknown; retablitDe?: unknown;
  isAvoir?: unknown; isApportCaisse?: unknown; isVersementBanque?: unknown;
};
const calendrier = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit" });
export const moisCouvertureValide = /^\d{4}-(0[1-9]|1[0-2])$/;
export const PLAFOND_COUVERTURE = 5000;
function enCentimes(v: unknown) {
  if (typeof v !== "number") return null;
  const n = Math.round(v * 100);
  return Number.isSafeInteger(n) && Math.abs(v * 100 - n) < 1e-6 ? n : null;
}
function lignePositiveInitiale(l: Ligne) {
  const centimes = enCentimes(l.montant);
  return centimes !== null && centimes > 0 && typeof l.mode === "string" && l.mode.trim() !== "" &&
    l.mode !== "avoir" && !l.isAvoir && !l.isApportCaisse && !l.isVersementBanque &&
    !l.correctionDe && !l.retablitDe && !l.mode.startsWith("remboursement_");
}

export function commandeDansCouverture(c: Commande, mois: string) {
  return commandeADateValide(c) && calendrier.format(c.date) === mois && commandeSignaleeReglee(c);
}
function commandeADateValide(c: Commande): c is Commande & { date: Date } {
  return c.date instanceof Date && Number.isFinite(c.date.getTime());
}
function commandeSignaleeReglee(c: Commande) {
  return c.status !== "cancelled" && (c.status === "paid" ||
    (typeof c.paidAmount === "number" && c.paidAmount > 0));
}

export function mesurerCouvertureReglements(
  mois: string, commandes: readonly Commande[], journal: readonly Ligne[], complet: boolean,
) {
  const blocage = { etat: "controle_indisponible", autoriseProduction: false } as const;
  if (!moisCouvertureValide.test(mois) || !complet || commandes.length > PLAFOND_COUVERTURE || journal.length > PLAFOND_COUVERTURE) return blocage;
  const liens = new Map<string, boolean>();
  for (const l of journal) {
    if (typeof l.paymentId !== "string" || !l.paymentId.trim()) continue;
    liens.set(l.paymentId, (liens.get(l.paymentId) ?? false) || lignePositiveInitiale(l));
  }
  const ids = new Set<string>();
  let examinees = 0, liees = 0, sansLien = 0, avecLienSansLignePositiveInitiale = 0;
  let sansDate = 0, montantNonExploitable = 0, montantMarquePayeSansLienCentimes = 0;
  for (const c of commandes) {
    if (!c.id || ids.has(c.id)) return blocage;
    ids.add(c.id);
    // Reprend le périmètre du signal écran, pas son repli sur le total facturé.
    const centimes = enCentimes(c.paidAmount);
    if (!commandeSignaleeReglee(c)) continue;
    if (!commandeADateValide(c)) { sansDate++; continue; }
    if (!commandeDansCouverture(c, mois)) continue;
    examinees++;
    if (centimes === null || centimes <= 0) montantNonExploitable++;
    if (!liens.has(c.id)) {
      sansLien++;
      if (centimes !== null && centimes > 0) montantMarquePayeSansLienCentimes += centimes;
      if (!Number.isSafeInteger(montantMarquePayeSansLienCentimes)) return blocage;
    } else if (liens.get(c.id)) liees++;
    else avecLienSansLignePositiveInitiale++;
  }
  return { etat: "controle_disponible", autoriseProduction: false, mois, commandesExaminees: examinees,
    liees, sansLien, avecLienSansLignePositiveInitiale, sansDate, montantNonExploitable,
    montantMarquePayeSansLienCentimes } as const;
}

import { natureDiagnosticReprise } from "./diagnostic-reprise-nature";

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

const typesLien = { avoirOuBon: 1, correctionOuRemboursement: 2, tresorerie: 4, aVerifier: 8 } as const;

function natureLien(l: Ligne) {
  const centimes = enCentimes(l.montant);
  const anterieures = [l.correctionDe,l.retablitDe];
  if (centimes === null || centimes === 0 || anterieures.some(v=>v != null && typeof v !== "string"))
    return typesLien.aVerifier;
  const nature = natureDiagnosticReprise(l);
  if (nature === "a_classer") return typesLien.aVerifier;
  if (anterieures.some(v=>typeof v==="string" && v.trim()) || nature === "remboursement")
    return typesLien.correctionOuRemboursement;
  if (nature === "avoir_ou_bon") return typesLien.avoirOuBon;
  if (nature === "apport_caisse" || nature === "versement_banque") return typesLien.tresorerie;
  return typesLien.aVerifier;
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
  const liens = new Map<string, { positive: boolean; types: number }>();
  for (const l of journal) {
    if (typeof l.paymentId !== "string" || !l.paymentId.trim()) continue;
    const ancien = liens.get(l.paymentId);
    const positive = ancien?.positive || lignePositiveInitiale(l);
    liens.set(l.paymentId, { positive, types: positive ? 0 : (ancien?.types ?? 0) | natureLien(l) });
  }
  const natureLiensSansInitiale = { avoirOuBon: 0, correctionOuRemboursement: 0, tresorerie: 0, mixtes: 0, aVerifier: 0 };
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
    const lien = liens.get(c.id);
    if (!lien) {
      sansLien++;
      if (centimes !== null && centimes > 0) montantMarquePayeSansLienCentimes += centimes;
      if (!Number.isSafeInteger(montantMarquePayeSansLienCentimes)) return blocage;
    } else if (lien.positive) liees++;
    else {
      avecLienSansLignePositiveInitiale++;
      if ((lien.types & typesLien.aVerifier) || lien.types===0) natureLiensSansInitiale.aVerifier++;
      else if (lien.types===typesLien.avoirOuBon) natureLiensSansInitiale.avoirOuBon++;
      else if (lien.types===typesLien.correctionOuRemboursement) natureLiensSansInitiale.correctionOuRemboursement++;
      else if (lien.types===typesLien.tresorerie) natureLiensSansInitiale.tresorerie++;
      else natureLiensSansInitiale.mixtes++;
    }
  }
  return { etat: "controle_disponible", autoriseProduction: false, mois, commandesExaminees: examinees,
    liees, sansLien, avecLienSansLignePositiveInitiale, sansDate, montantNonExploitable,
    montantMarquePayeSansLienCentimes, natureLiensSansInitiale } as const;
}

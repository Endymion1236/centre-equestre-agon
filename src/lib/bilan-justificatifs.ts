/**
 * src/lib/bilan-justificatifs.ts
 *
 * Trois lectures d'un mois du tableau des opérations, sans Firestore ni écran :
 *   - la complétude des justificatifs, en nombre ET en euros ;
 *   - la TVA du mois : ce qui est déductible parce qu'une pièce le prouve,
 *     ce qui reste à vérifier, ce qui est sans TVA ;
 *   - les exports CSV correspondants pour la comptable.
 *
 * Périmètre : les dépenses suivies (pas les simples mouvements bancaires),
 * hors lignes exclues du rapprochement et hors dépenses personnelles. Une
 * immobilisation reste dans le périmètre des justificatifs et de la TVA
 * (sa TVA se récupère aussi), mais pas dans les charges.
 */

import { comptesProposes } from "./ventilation-achats";
import { COMPTE_REPAS_SANS_TVA, ventilerDepense } from "./plan-comptable-achats";

/** Repas seul (625600) : TVA jamais déduite, règle du cabinet du 05/11/2026. */
export const tvaExclueParNature = (l: LigneMois) => ventilerDepense(l as any).compte === COMPTE_REPAS_SANS_TVA;

export interface ExtractionMin { naturesAliments?: unknown;
  typeDocument?: string | null; devise?: string | null; numero?: string | null; date?: string | null;
  ht?: number | null; tva?: number | null; ttc?: number | null;
}
export interface LigneMois {
  id: string;
  dateOperation?: string; mois?: string; fournisseur?: string; poste?: string; montant: number; source?: string; compte?: string; note?: string; compteBanqueConfirme?: string | null;
  suivie?: boolean; rapprochementExclu?: boolean; depensePersonnelle?: boolean; immobilisation?: boolean; avanceFfe?: boolean;
  /** Foin, paille, copeaux, aliments : choisi à la main dans Dépenses (aliments-natures). */
  natureAliment?: string | null;
  statutTVA?: string; justificatifReleve?: boolean; referenceJustificatifReleve?: string | null;
  /** Pièce déclarée perdue par le gérant, relevé conservé : le cas est traité, pas justifié. */
  piecePerdue?: { motif: string; declareeLe?: string } | null;
  origineBancaire?: string; dernierReleveBancaire?: { nom: string };
  /** Justifiée par un autre écran (Masse salariale) : { type, detail }. */
  justifieeVia?: { type: string; detail: string } | null;
  /** Même débit présent deux fois ce mois (calculé, jamais stocké). */
  doublonProbable?: boolean;
  /**
   * Toutes les pièces d'un règlement groupé (plusieurs factures soldées par
   * ce seul débit). `piece` en désigne la première, pour tout le code qui
   * n'en attend qu'une ; le total de TVA, lui, les additionne.
   */
  piecesGroupe?: { extraction?: ExtractionMin | null }[];
  piece?: { id?: string; nom?: string; retire?: boolean; modeRattachement?: string | null; paiementsAssocies?: { id: string; montant: number }[]; extraction?: ExtractionMin | null; associationDevise?: { deviseFacture: string; montantFacture: number; montantDebiteEUR: number } | null; associationEcart?: { type: string; taux: number; montant: number } | null; associationTropPaye?: { montant: number } | null } | null;
}

const c = (n: number) => Math.round(n * 100) / 100;
export const dansPerimetre = (l: LigneMois) => l.suivie !== false && !l.rapprochementExclu && !l.depensePersonnelle;
export const estJustifiee = (l: LigneMois) => !!(l.piece || l.justificatifReleve || l.justifieeVia);
/** Déclarée perdue et toujours sans pièce : signalée à part, ni justifiée ni « manquante ». */
export const estDeclareePerdue = (l: LigneMois) => !!l.piecePerdue && !estJustifiee(l);
export const natureLigne = (l: LigneMois) => l.depensePersonnelle ? "personnel" : l.immobilisation ? "immobilisation" : l.avanceFfe ? "avance compte FFE" : l.suivie === false ? "hors charges" : "charge";

export function completudeJustificatifs(lignes: LigneMois[]) {
  const base = lignes.filter(dansPerimetre);
  const perdues = base.filter(estDeclareePerdue);
  const sans = base.filter(l => !estJustifiee(l) && !estDeclareePerdue(l));
  const justifies = base.length - sans.length - perdues.length;
  return {
    total: base.length,
    justifies,
    sansPiece: sans.length,
    montantSansPiece: c(sans.reduce((s, l) => s + (l.montant || 0), 0)),
    /** Pièces déclarées perdues (relevé conservé) : traitées, mais pas justifiées. */
    perdues: perdues.length,
    montantPerdues: c(perdues.reduce((s, l) => s + (l.montant || 0), 0)),
    pourcent: base.length ? Math.round((justifies / base.length) * 100) : 100,
  };
}

/** Motif de contrôle : aucune règle fiscale d'exigibilité n'est déduite du paiement. */
export function motifControleTva(l: LigneMois): string | null {
  if (l.statutTVA === "sans-tva" || l.statutTVA === "non-recuperee" || l.depensePersonnelle || l.avanceFfe || tvaExclueParNature(l)) return null;
  const p = l.piece;
  if (!p) return null;
  if (p.modeRattachement === "echeance" || (p.paiementsAssocies?.length || 0) > 0) return "Paiement fractionné ou rattachement multiple : TVA de la facture non cumulable, période et montant à vérifier.";
  if (p.associationEcart) return "Écart de règlement : TVA à vérifier sur la facture et l’escompte.";
  // Dans un règlement groupé, aucune facture ne couvre le débit à elle seule :
  // c'est leur SOMME qui doit y tomber, et elle est vérifiée à l'association.
  // Comparer la première pièce au débit y signalerait un écart systématique.
  if ((l.piecesGroupe?.length || 0) > 1) return null;
  // Paiement SUPÉRIEUR à la facture : elle est réglée en entier, sa TVA vaut ;
  // le surplus règle une dette antérieure, signalée dans le FEC (« réclamer la
  // facture », règle du cabinet du 05/11/2026). Inférieur : acompte ou
  // paiement partiel, la TVA de la facture entière ne se déduit pas d'un coup.
  if (p.extraction?.devise === "EUR" && p.extraction.ttc != null && Math.round(l.montant * 100) < Math.round(p.extraction.ttc * 100)) return "Le paiement est inférieur au TTC de la facture (acompte ou paiement partiel) : TVA à vérifier.";
  return null;
}

/** TVA documentée d'un paiement unique ; ne vaut pas validation de déductibilité. */
export function tvaJustifiee(l: LigneMois): number | null {
  const e = l.piece?.extraction;
  if (!dansPerimetre(l) || l.avanceFfe || l.piece?.retire || tvaExclueParNature(l) || motifControleTva(l)) return null;
  // Règlement groupé : chaque facture n'est payée qu'une fois, donc chacune
  // apporte sa TVA sans risque de double compte — à la différence d'un
  // paiement fractionné, où la TVA d'une même facture serait comptée à chaque
  // échéance. Une seule TVA manquante et le total perd son sens : on
  // s'abstient plutôt que d'annoncer une somme incomplète.
  if ((l.piecesGroupe?.length || 0) > 1) {
    let somme = 0;
    for (const p of l.piecesGroupe!) {
      const x = p.extraction;
      if (!x || x.typeDocument !== "achat" || x.devise !== "EUR" || typeof x.tva !== "number" || !Number.isFinite(x.tva) || x.tva < 0) return null;
      somme += x.tva;
    }
    return somme > 0 ? c(somme) : null;
  }
  if (!e || e.typeDocument !== "achat" || e.devise !== "EUR") return null;
  if (typeof e.tva !== "number" || !Number.isFinite(e.tva) || e.tva <= 0) return null;
  if (l.statutTVA === "sans-tva" || l.statutTVA === "non-recuperee") return null;
  return c(e.tva);
}

/** Le même résultat alimente le tableau, le total et le CSV. Une pièce partagée
 * sans métadonnées d'échéances reste à vérifier, jamais comptée deux fois. */
function lignesTva(lignes: LigneMois[]) {
  const occurrences = new Map<string, number>();
  for (const l of lignes) if (l.piece?.id) occurrences.set(l.piece.id, (occurrences.get(l.piece.id) || 0) + 1);
  return lignes.filter(dansPerimetre).map(l => {
    const doublon = l.piece?.id && (occurrences.get(l.piece.id) || 0) > 1;
    const motif = motifControleTva(l) || (doublon ? "Même facture liée à plusieurs lignes : TVA non cumulable, à vérifier." : null);
    return { ligne: l, tva: motif ? null : tvaJustifiee(l), motif };
  });
}

export function bilanTvaMois(lignes: LigneMois[]) {
  const base = lignesTva(lignes);
  const r = { deductibleJustifiee: 0, nbJustifiees: 0, aVerifier: { nb: 0, ttc: 0 }, sansTva: { nb: 0, ttc: 0 }, nonRecuperee: { nb: 0, ttc: 0 }, pieceSansTva: { nb: 0, ttc: 0 } };
  for (const { ligne: l, tva, motif } of base) {
    if (tva !== null) { r.deductibleJustifiee += tva; r.nbJustifiees++; continue; }
    // Salaires, cotisations : justifiés par la Masse salariale, et sans TVA par nature.
    if ((l.justifieeVia || l.avanceFfe) && (l.statutTVA || "a-verifier") === "a-verifier") { r.sansTva.nb++; r.sansTva.ttc += l.montant || 0; continue; }
    const statut = l.statutTVA || (tvaExclueParNature(l) ? "non-recuperee" : "a-verifier");
    const cible = statut === "sans-tva" ? r.sansTva : statut === "non-recuperee" ? r.nonRecuperee : motif ? r.aVerifier : l.piece ? r.pieceSansTva : r.aVerifier;
    cible.nb++; cible.ttc += l.montant || 0;
  }
  r.deductibleJustifiee = c(r.deductibleJustifiee);
  for (const k of ["aVerifier", "sansTva", "nonRecuperee", "pieceSansTva"] as const) r[k].ttc = c(r[k].ttc);
  return r;
}

/**
 * La même TVA déductible justifiée que `bilanTvaMois`, séparée comme la
 * déclaration CA3 la demande : les immobilisations (ligne 19) d'un côté, les
 * autres biens et services (ligne 20) de l'autre.
 */
export function deductibleParNature(lignes: LigneMois[]) {
  let immobilisations = 0, autresBiensServices = 0;
  for (const { ligne: l, tva } of lignesTva(lignes)) {
    if (tva === null) continue;
    if (l.immobilisation || comptesProposes(l).imputation.compte.startsWith("2")) immobilisations += tva;
    else autresBiensServices += tva;
  }
  return { immobilisations: c(immobilisations), autresBiensServices: c(autresBiensServices) };
}

const SEP = ";";
const champ = (v: unknown) => { const t = v == null ? "" : String(v); return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const fr = (d?: string | null) => d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.split("-").reverse().join("/") : "";
const num = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? "" : n.toFixed(2);
const libelleStatutTva: Record<string, string> = { "a-verifier": "À vérifier", "sans-tva": "Sans TVA", "non-recuperee": "TVA non récupérée" };
export const etatJustificatif = (l: LigneMois) =>
  l.piece ? "Pièce associée" : l.justificatifReleve ? `Relevé bancaire${l.referenceJustificatifReleve ? ` (${l.referenceJustificatifReleve})` : ""}` : l.justifieeVia ? `Justifiée ailleurs : ${l.justifieeVia.detail}` : l.piecePerdue ? `Pièce perdue, relevé conservé : ${l.piecePerdue.motif}` : "Manquant";

/** Une ligne par dépense du mois : justificatif, pièce, HT/TVA lus, écart devise ou escompte. */
export function construireExportJustificatifs(lignes: LigneMois[]) {
  const tete = ["Date", "Fournisseur", "Catégorie", "Nature", "Montant débité", "Justificatif", "Pièce", "N° facture", "Date facture", "HT total facture (non cumulable)", "TVA totale facture (non cumulable)", "TTC total facture (non cumulable)", "Devise pièce", "Écart", "Statut TVA", "Compte bancaire source", "Compte d’imputation proposé", "Compte fournisseur reconnu", "Compte banque proposé", "État ventilation", "Points à vérifier"];
  const rows = [...lignes].filter(l => l.suivie !== false && !l.rapprochementExclu).sort((a, b) => (a.dateOperation || "").localeCompare(b.dateOperation || "") || (a.fournisseur || "").localeCompare(b.fournisseur || "")).map(l => {
    const e = l.piece?.extraction;
    const comptes = comptesProposes(l);
    const ecart = l.piece?.associationDevise ? `Devise : ${l.piece.associationDevise.montantFacture.toFixed(2)} ${l.piece.associationDevise.deviseFacture} facturés`
      : l.piece?.associationEcart ? `${l.piece.associationEcart.type} ${l.piece.associationEcart.taux.toFixed(2)} % (${l.piece.associationEcart.montant.toFixed(2)} €)` : "";
    return [fr(l.dateOperation), l.fournisseur || "", l.poste || "", natureLigne(l), num(l.montant), etatJustificatif(l), l.piece?.nom || "", e?.numero || "", fr(e?.date), num(e?.ht), num(e?.tva), num(e?.ttc), e?.devise || "", ecart, libelleStatutTva[l.statutTVA || "a-verifier"] || l.statutTVA || "", l.compte || "", comptes.imputation.compte, comptes.fournisseur.compte, comptes.banque.compte, comptes.aVentiler ? "À ventiler" : "Proposition à valider", comptes.controles.join(" ")].map(champ).join(SEP);
  });
  return [tete.join(SEP), ...rows].join("\n") + "\n";
}

/** Préparation du contrôle TVA : les échéances restent hors total automatique. */
export function construireExportTva(lignes: LigneMois[]) {
  const tete = ["Date", "Fournisseur", "Catégorie", "Nature", "Montant TTC débité", "HT total facture (non cumulable)", "TVA totale facture (non cumulable)", "TVA documentée (paiement unique)", "Statut TVA", "Justificatif", "N° facture", "Contrôle TVA", "Identifiant pièce"];
  const rows = lignesTva(lignes).sort((a, b) => (a.ligne.dateOperation || "").localeCompare(b.ligne.dateOperation || "")).map(({ ligne: l, tva, motif }) => {
    const e = l.piece?.extraction;
    return [fr(l.dateOperation), l.fournisseur || "", l.poste || "", natureLigne(l), num(l.montant), num(e?.ht), num(e?.tva), num(tva), libelleStatutTva[l.statutTVA || "a-verifier"] || l.statutTVA || "", etatJustificatif(l), e?.numero || "", motif || "", l.piece?.id || ""].map(champ).join(SEP);
  });
  const b = bilanTvaMois(lignes);
  rows.push(["", "TOTAL", "", "", "", "", "", num(b.deductibleJustifiee), `${b.aVerifier.nb} ligne(s) à vérifier pour ${num(b.aVerifier.ttc)} € TTC`, "", "", "", ""].map(champ).join(SEP));
  return [tete.join(SEP), ...rows].join("\n") + "\n";
}

import { nettoyerNatures, type PartNature } from "./aliments-natures";
/** Matching indicatif : aucune décision comptable ni écriture de paiement. */
export interface PieceExtraite {
  /**
   * Facture reçue par la plateforme agréée (Super PDP) : montant et dates
   * exacts, sans lecture. Le rapprochement automatique lui accorde une
   * fenêtre plus large (02/12/2026 : Engie prélevé à l'échéance, Leasecom
   * avant sa facture).
   */
  factureElectronique?: boolean;
  /** Date d'échéance de la facture (AAAA-MM-JJ), quand elle est connue. */
  echeance?: string;
  devise?: string;
  typeDocument?: "achat" | "vente" | "paie" | "autre" | "inconnu";
  salarie?: string;
  employeur?: string;
  moisPaie?: string;
  brut?: number | null;
  netAPayer?: number | null;
  cotisationsSalariales?: number | null;
  cotisationsPatronales?: number | null;
  prelevementSource?: number | null;
  fournisseur: string;
  numero: string;
  date: string;
  debutPeriode: string;
  finPeriode: string;
  ht: number | null;
  tva: number | null;
  ttc: number | null;
  /**
   * TTC « escompte déduit » annoncé par la facture elle-même, quand le
   * fournisseur accorde un escompte pour paiement à l'échéance (la clinique
   * vétérinaire : « Total TTC 422,20 € — escompte déduit 413,76 €, prélevé le
   * 25/07 »). C'est ce montant que la banque débite ; le rapprochement et la
   * recherche par montant doivent le connaître.
   */
  ttcEscompte: number | null;
  /**
   * Fichier qui contient plusieurs factures d'un même paiement (commande
   * Amazon facturée par plusieurs vendeurs, 20/11/2026) : le détail de
   * chacune ; les montants ci-dessus en sont la somme.
   */
  factures?: { fournisseur: string; numero: string; date: string; ht: number | null; tva: number | null; ttc: number | null }[];
  /**
   * Facture d'alimentation ou de litière : HT par nature (foin, paille,
   * copeaux, aliments), lu sur les lignes de la facture (aliments-natures).
   */
  naturesAliments?: PartNature[];
}
export interface DepenseCandidate {
  id: string;
  fournisseur: string;
  montant: number;
  dateOperation?: string;
  source?: string;
  mois?: string;
  note?: string;
  compte?: string;
  operationsDistinctesDe?: string[];
  /** Pièce rattachée : son numéro de facture distingue deux débits jumeaux. */
  piece?: { extraction?: { numero?: unknown } | null } | null;
}
const texte = (v: unknown) => typeof v === "string" ? v.trim().slice(0, 180) : "";
export function dateValide(v: unknown): string {
  const s = texte(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
  const d = new Date(s + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : "";
}
const montant = (v: unknown) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e9 ? Math.round(v * 100) / 100 : null;
export const DEVISES_PIECES = ["EUR", "USD", "GBP", "CHF", "CAD", "AUD"] as const;
export const deviseEtrangere = (p: PieceExtraite) => !!p.devise && p.devise !== "EUR" && (DEVISES_PIECES as readonly string[]).includes(p.devise);
export function nettoyerPiece(v: Record<string, unknown>): PieceExtraite {
  const typeDocument = ["achat", "vente", "paie", "autre"].includes(String(v.typeDocument)) ? v.typeDocument as PieceExtraite["typeDocument"] : "inconnu";
  const paie = typeDocument === "paie";
  return { devise: (DEVISES_PIECES as readonly string[]).includes(texte(v.devise).toUpperCase()) ? texte(v.devise).toUpperCase() : "", typeDocument,
    salarie: paie ? texte(v.salarie) : "", employeur: paie ? texte(v.employeur) : "", moisPaie: paie && /^\d{4}-(0[1-9]|1[0-2])$/.test(texte(v.moisPaie)) ? texte(v.moisPaie) : "",
    brut: paie ? montant(v.brut) : null, netAPayer: paie ? montant(v.netAPayer) : null,
    cotisationsSalariales: paie ? montant(v.cotisationsSalariales) : null, cotisationsPatronales: paie ? montant(v.cotisationsPatronales) : null, prelevementSource: paie ? montant(v.prelevementSource) : null,
    fournisseur: texte(v.fournisseur), numero: texte(v.numero), date: dateValide(v.date),
    debutPeriode: dateValide(v.debutPeriode), finPeriode: dateValide(v.finPeriode),
    ht: paie ? null : montant(v.ht), tva: paie ? null : montant(v.tva), ttc: paie ? null : montant(v.ttc),
    ttcEscompte: paie ? null : ttcEscompteValide(montant(v.ttcEscompte), montant(v.ttc)),
    ...(!paie && nettoyerNatures(v.naturesAliments).length ? { naturesAliments: nettoyerNatures(v.naturesAliments) } : {}) };
}
/**
 * Plusieurs factures lues dans un seul fichier → une pièce, somme des montants.
 *
 * Amazon met dans un même PDF une facture par vendeur (et parfois une page
 * sans montant) pour une commande que la banque prélève en une fois. Avant
 * le 20/11/2026 la lecture refusait ces fichiers (« une seule pièce par
 * fichier »). Ici : les pages « autre » sont écartées ; des factures d'achat
 * dans une même devise sont réunies (fournisseurs et numéros mis bout à
 * bout, date la plus récente, HT et TVA additionnés seulement s'ils sont
 * tous lus) ; des bulletins de paie, des ventes ou des devises mêlées restent
 * refusés, avec la raison. Renvoie un message d'erreur ou la pièce réunie.
 */
export function reunirFactures(liste: unknown[]): PieceExtraite | string {
  const lues = liste.filter(v => v && typeof v === "object" && !Array.isArray(v)).map(v => nettoyerPiece(v as Record<string, unknown>));
  const utiles = lues.filter(p => p.typeDocument !== "autre");
  if (!utiles.length) return "Aucune facture lisible dans ce fichier : vérifiez le document ou saisissez les montants à la main.";
  if (utiles.length === 1) return utiles[0];
  if (utiles.length > 20) return "Trop de factures dans ce fichier (plus de 20) : déposez-les séparément.";
  if (utiles.some(p => p.typeDocument === "paie")) return "Ce fichier contient plusieurs bulletins de paie : déposez un bulletin par fichier.";
  if (utiles.some(p => p.typeDocument === "vente")) return "Ce fichier mêle plusieurs pièces dont une vente : déposez une facture par fichier.";
  const devises = [...new Set(utiles.map(p => p.devise).filter(Boolean))];
  if (devises.length > 1) return "Ce fichier contient des factures en devises différentes : déposez-les séparément.";
  const somme = (cle: "ht" | "tva" | "ttc") => utiles.every(p => p[cle] !== null)
    ? Math.round(utiles.reduce((s, p) => s + Math.round((p[cle] as number) * 100), 0)) / 100 : null;
  const noms: string[] = [];
  for (const p of utiles) if (p.fournisseur && !noms.some(n => normaliser(n) === normaliser(p.fournisseur))) noms.push(p.fournisseur);
  const dates = utiles.map(p => p.date).filter(Boolean).sort();
  const debuts = utiles.map(p => p.debutPeriode), fins = utiles.map(p => p.finPeriode);
  return {
    devise: devises[0] || "", typeDocument: utiles.every(p => p.typeDocument === "achat") ? "achat" : "inconnu",
    salarie: "", employeur: "", moisPaie: "", brut: null, netAPayer: null, cotisationsSalariales: null, cotisationsPatronales: null, prelevementSource: null,
    fournisseur: noms.join(" / ").slice(0, 180), numero: utiles.map(p => p.numero).filter(Boolean).join(" + ").slice(0, 180),
    date: dates[dates.length - 1] || "",
    debutPeriode: debuts.every(Boolean) ? [...debuts].sort()[0] : "", finPeriode: fins.every(Boolean) ? [...fins].sort()[fins.length - 1] : "",
    ht: somme("ht"), tva: somme("tva"), ttc: somme("ttc"), ttcEscompte: null,
    factures: utiles.map(p => ({ fournisseur: p.fournisseur, numero: p.numero, date: p.date, ht: p.ht, tva: p.tva, ttc: p.ttc })),
    ...(nettoyerNatures(utiles.flatMap(p => p.naturesAliments || [])).length ? { naturesAliments: nettoyerNatures(utiles.flatMap(p => p.naturesAliments || [])) } : {}),
  };
}
/** Un TTC escompte déduit n'a de sens que positif et inférieur au TTC. */
const ttcEscompteValide = (e: number | null, ttc: number | null) => e !== null && ttc !== null && e > 0 && e < ttc ? e : null;
/**
 * Libellés des deux alertes qui ne gênent QUE la ventilation comptable.
 *
 * Un ticket de caisse à plusieurs taux de TVA se lit souvent avec un HT
 * partiel : HT + TVA ne retombe pas sur le TTC. C'est un vrai défaut pour la
 * déclaration de TVA, mais le TTC — le montant réellement payé, celui qui
 * figure au relevé — reste juste. Bloquer le rapprochement là-dessus revenait
 * à refuser d'identifier un paiement parfaitement identifiable.
 */
export const ALERTE_TVA = "HT + TVA ne correspond pas au TTC.";
export const ALERTE_PERIODE = "Période inversée.";

export function alertesPiece(p: PieceExtraite): string[] {
  const alerts: string[] = [];
  if (p.typeDocument === "paie") {
    if (!p.salarie || !p.moisPaie || p.netAPayer == null) alerts.push("Salarié, mois ou net à payer à compléter sur le bulletin.");
    if (!p.devise) alerts.push("Devise à vérifier sur le bulletin.");
    return alerts;
  }
  if (p.typeDocument === "autre") return ["Document hors facture ou bulletin : vous pouvez l’exclure."];
  if (!p.devise) alerts.push("Devise à vérifier sur la facture.");
  if (!p.fournisseur || !p.date || p.ttc === null) alerts.push("Fournisseur, date ou TTC à compléter.");
  if (p.ht !== null && p.tva !== null && p.ttc !== null && Math.abs(Math.round(p.ht * 100) + Math.round(p.tva * 100) - Math.round(p.ttc * 100)) > 1) alerts.push(ALERTE_TVA);
  if (p.debutPeriode && p.finPeriode && p.debutPeriode > p.finPeriode) alerts.push(ALERTE_PERIODE);
  if (p.ttc !== null && p.ttc <= 0) alerts.push("Avoir ou montant nul : traitement manuel nécessaire.");
  return alerts;
}
/**
 * Ce qui empêche vraiment de dire QUEL paiement cette pièce justifie.
 *
 * `alertesPiece` liste tout ce qui mérite un coup d'œil ; ici on ne garde que
 * ce qui rend l'identification du paiement impossible : type de document,
 * devise, fournisseur/date/TTC manquants, avoir. Un écart de ventilation TVA
 * ou une période inversée n'empêchent pas de reconnaître un débit de
 * 47,32 € du 12 août : ils restent à corriger, la pièce reste rapprochable.
 */
export function alertesIdentification(p: PieceExtraite): string[] {
  return alertesPiece(p).filter(a => a !== ALERTE_TVA && a !== ALERTE_PERIODE);
}

const normaliser = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Escompte pour paiement à l'échéance : débit inférieur au TTC de 0,5 % à 3 %, même fournisseur. */
export const ESCOMPTE_MIN = 0.005, ESCOMPTE_MAX = 0.03;
export interface EcartAssociation { type: "escompte" | "arrondi"; taux: number; montant: number; /** La facture annonce elle-même ce montant escompte déduit. */ annonce?: boolean }
export type Proposition = DepenseCandidate & { score: number; raisons: string[]; ecart?: EcartAssociation };

// « paiement », « carte », « prlv » ne désignent aucun fournisseur : ce sont
// les mots que la banque met devant tous ses libellés. Les compter comme
// significatifs rapprochait deux commerçants n'ayant que ce jargon en commun.
const MOTS_VIDES = new Set(["sarl", "sas", "sasu", "eurl", "earl", "scea", "gaec", "societe", "cabinet", "clinique", "centre", "france", "paris", "des", "les", "the",
  "paiement", "paiements", "carte", "cartes", "achat", "achats", "virement", "virements", "prelevement", "prelevements", "prlv", "vir", "sepa", "facture", "factures"]);
const mots = (s: string) => s.split(" ").filter(m => m.length >= 3 && !MOTS_VIDES.has(m) && !/^\d+$/.test(m));
/**
 * Fournisseur « proche » : les libellés bancaires abrègent (« CLINIQUE VET
 * DES POMMIERS » pour « Clinique Vétérinaire des Pommiers »). Deux mots
 * significatifs en commun, ou le premier mot significatif identique, suffisent
 * à ouvrir la règle d'escompte — qui reste à confirmer à la main.
 */
export function fournisseurProche(a: string, b: string): boolean {
  const ma = mots(normaliser(a)), mb = mots(normaliser(b));
  if (!ma.length || !mb.length) return false;
  // « vet » abrège « veterinaire » : un mot de 3 lettres au moins, préfixe d'un mot de 6 lettres au moins.
  const communs = ma.filter(m => mb.some(n => n === m || (Math.max(m.length, n.length) >= 6 && (m.startsWith(n) || n.startsWith(m)))));
  return communs.length >= 2 || (communs.length === 1 && communs[0].length >= 6);
}

export function proposerAssociations(p: PieceExtraite, depenses: DepenseCandidate[]): Proposition[] {
  if (["paie", "autre", "vente"].includes(p.typeDocument || "") || p.devise !== "EUR" || p.ttc === null || p.ttc <= 0) return [];
  const nom = normaliser(p.fournisseur);
  const ttc = Math.round(p.ttc * 100);
  const props: Proposition[] = [];
  for (const d of depenses) {
    if (d.source !== "releve-bancaire" || !Number.isFinite(d.montant)) continue;
    const debit = Math.round(d.montant * 100);
    const autre = normaliser(d.fournisseur);
    const fournisseur = nom.length >= 4 && autre.length >= 4 && (nom === autre || nom.includes(autre) || autre.includes(nom));
    const exact = debit === ttc;
    // L'escompte n'est proposé que sur un fournisseur concordant : un autre
    // débit à 2 % près n'est qu'une coïncidence.
    const manque = ttc - debit;
    const proche = !fournisseur && fournisseurProche(p.fournisseur, d.fournisseur);
    // La facture annonce un montant escompte déduit, et c'est lui qui a été
    // débité : aussi sûr qu'un TTC identique, quel que soit le libellé bancaire
    // (la clinique facture sous un nom, la banque prélève sous un autre).
    const annonce = !exact && p.ttcEscompte !== null && Math.round(p.ttcEscompte * 100) === debit;
    const escompte = annonce || (!exact && (fournisseur || proche) && manque > 0 && manque >= ttc * ESCOMPTE_MIN && manque <= ttc * ESCOMPTE_MAX);
    if (!exact && !escompte) continue;
    const date = dateValide(d.dateOperation);
    const jours = p.date && date ? (Date.parse(date) - Date.parse(p.date)) / 86400000 : null;
    const dansLesDelais = jours !== null && jours >= 0 && jours <= 90;
    const taux = Math.round((manque / ttc) * 10000) / 100;
    props.push({ ...d,
      // Le TTC identique passe toujours devant un escompte, à fournisseur égal.
      score: (exact || annonce ? 40 : 30) + (fournisseur ? 40 : proche ? 30 : 0) + (dansLesDelais ? 20 : 0),
      raisons: [exact ? "TTC identique"
        : annonce ? `TTC escompte déduit identique (${p.ttc.toFixed(2)} € facturés, ${d.montant.toFixed(2)} € prélevés, escompte ${taux.toFixed(2).replace(".", ",")} % annoncé par la facture)`
        : `Escompte ${taux.toFixed(2).replace(".", ",")} % (${p.ttc.toFixed(2)} € facturés, ${d.montant.toFixed(2)} € débités)`,
        ...(fournisseur ? ["Fournisseur concordant"] : proche ? ["Fournisseur proche"] : []), ...(dansLesDelais ? ["Paiement dans les 90 jours suivants"] : [])],
      ...(escompte ? { ecart: { type: "escompte" as const, taux, montant: Math.round(manque) / 100, ...(annonce ? { annonce: true } : {}) } } : {}) });
  }
  return props.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
/** Association manuelle explicite : conserve les montants, aucune conversion comptable. */
export function validerLienDevise(p: PieceExtraite, d: DepenseCandidate, confirme: unknown) {
  if (!deviseEtrangere(p) || ["vente", "paie", "autre"].includes(p.typeDocument || "") || !p.date || !p.fournisseur || p.ttc === null || p.ttc <= 0 || d.source !== "releve-bancaire" || !Number.isFinite(d.montant) || d.montant <= 0 || confirme !== true)
    throw new Error("Vérifiez la devise, les montants et confirmez explicitement le débit en euros.");
  return { deviseFacture: p.devise!, montantFacture: p.ttc, montantDebiteEUR: d.montant };
}

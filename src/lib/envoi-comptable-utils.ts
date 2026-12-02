/**
 * src/lib/envoi-comptable-utils.ts — le colis mensuel pour la comptable,
 * sans réseau ni base : on lui donne les documents du mois, il rend les
 * pièces jointes (hors PDF, rendu à part) et le résumé du message.
 *
 * Nicolas veut, au début de chaque mois, envoyer à sa comptable toutes les
 * écritures du mois qui vient de se boucler. Le colis réunit ce qu'elle
 * saisissait à la main depuis les exports téléchargés un par un :
 *   - factures_AAAA-MM.csv      : une ligne par facture numérotée ;
 *   - ventes_AAAA-MM.csv        : le détail par article avec HT / TVA / TTC ;
 *   - encaissements_AAAA-MM.csv : le journal NF525 du mois ;
 *   - depenses_AAAA-MM.csv      : les dépenses saisies par poste ;
 *   - FEC_AAAAMM.txt            : le fichier des écritures de ventes ;
 *   - synthese-compta-AAAA-MM.pdf (ajouté par le serveur).
 */

import { tvaAvoirsDuMois, type AvoirFournisseur } from "@/lib/avoir-fournisseur";
import { remboursementsDuJournal } from "@/lib/remboursement-famille";
import {
  construireExportComptable,
  construireExportDepenses,
  construireExportEncaissements,
  construireExportFactures,
} from "@/app/admin/comptabilite/exports-csv-utils";
import { lignesAuTotal } from "@/lib/lignes-facture";
import { controlerStructureFec } from "@/lib/controle-fec";
import { construireFecCeleris, construireFecComplet, nomFichierFec, type CompteFec } from "@/lib/fec-complet";
import { construireAchatsBanque, type CreditBancaireFec } from "@/lib/fec-achats-banque";
import type { ReglesVentilation } from "@/lib/ventilation-comptable";
import { bilanTvaMois, completudeJustificatifs, construireExportJustificatifs, construireExportTva, type LigneMois } from "@/lib/bilan-justificatifs";
import { casParticuliersAchats, construireExportCasParticuliers, phraseCas } from "@/lib/cas-particuliers-achats";

import { bilanVentilationAchats, construireExportVentilationAchats } from "@/lib/ventilation-achats";
import { rejetsDuJournal } from "@/lib/rejet-prelevement";
import { toParisDateString } from "@/lib/date-local";
import { pieceDuColis } from "@/lib/colis-comptable-contenu";

export interface PieceJointe {
  filename: string;
  contenu: string;
  contentType: string;
}

export interface ResumeColis {
  /** Contrôle de banque du mois (relevé face au 512 du FEC), joint au colis depuis le 02/12/2026. */
  controleBanque?: { totalReleve: number; totalFec: number; ecart: number; apparies: number; releveSeul: number; fecSeul: number; aExpliquer: number; resteInexplique?: number };
  nbFactures: number;
  totalTTC: number;
  totalHT: number;
  nbEncaissements: number;
  totalEncaisse: number;
  nbDepenses: number;
  totalDepenses: number;
  /** Présents quand les lignes du tableau des opérations ont été fournies. */
  completude?: { total: number; justifies: number; sansPiece: number; montantSansPiece: number; perdues?: number; montantPerdues?: number; pourcent: number };
  tvaDeductibleJustifiee?: number;
  tvaAVerifier?: { nb: number; ttc: number };
  ventilationAchats?: { total: number; aVentiler: number; montantAVentiler: number };
  /** Achats hors de l'ordinaire (plusieurs fois, escompte, devise…), lib/cas-particuliers-achats. */
  casParticuliers?: { nb: number; lignes: string[] };
  /**
   * Mois tenu dans Céleris (juillet–août 2026) : les ventes ne sont pas dans
   * l'application, elles sont dans les écritures importées. Montants en euros.
   */
  celeris?: { nombre: number; ht: number; tva: number; ttc: number };
  /** Le FEC joint : ventes (VE) et règlements clients (RG). */
  fec?: { fichier: string; source: "application" | "celeris"; ecrituresVentes: number; ecrituresReglements: number; ecrituresOd?: number; ecrituresAchats?: number; ecrituresBanque?: number; anomalies: string[]; nbAnomalies: number; comptesAConfirmer: { compte: string; libelle: string }[]; bloquants: string[] };
}

/** Une écriture importée de Céleris, montants en centimes (lib/import-comptable-celeris). */
export interface EcritureCelerisColis {
  journal: string; compte: string; piece: string; date: string;
  debit: number; credit: number; libelle: string; libelleCompte: string;
}

/** CSV des écritures Céleris du mois, montants en euros, même séparateur que les autres pièces. */
export function construireExportCeleris(lignes: EcritureCelerisColis[]): string {
  const champ = (v: unknown) => { const t = v == null ? "" : String(v); return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const eur = (c: number) => (c / 100).toFixed(2);
  const lignesCsv = lignes.map((l) => [l.journal, l.compte, l.piece, l.date, eur(l.debit), eur(l.credit), l.libelle, l.libelleCompte].map(champ).join(";"));
  return ["Journal;Compte;Pièce;Date;Débit;Crédit;Libellé écriture;Libellé compte", ...lignesCsv].join("\n");
}

export interface ColisComptable {
  mois: string;
  factures: any[];
  encaissements: any[];
  depenses: any[];
  pieces: PieceJointe[];
  resume: ResumeColis;
}

/** Secondes Firestore → "AAAA-MM" en heure de Paris. */
export function moisParisDeSecondes(seconds: number | undefined | null): string | null {
  if (!seconds) return null;
  return new Date(seconds * 1000).toLocaleString("sv-SE", { timeZone: "Europe/Paris" }).slice(0, 7);
}

export interface CommandeDatable {
  date?: { seconds?: number } | null;
  /** Date d'émission de la facture, posée quand le numéro est attribué. */
  invoiceDate?: { seconds?: number } | null;
  invoiceNumber?: string | null;
  status?: string;
}

/** Une facture réellement numérotée (séquence F-AAAA-NNNN), par opposition à une proforma PF-…. */
export const estFactureNumerotee = (p: { invoiceNumber?: string | null } | null | undefined) =>
  /^F-\d{4}-\d+$/i.test(String(p?.invoiceNumber || "").trim());

/**
 * La date qui range une vente dans un mois : la date d'ÉMISSION de la facture
 * quand elle existe, sinon la date de la commande. Octobre 2026 : une
 * commande de stage créée en septembre et facturée en octobre était rangée en
 * septembre — déjà transmis au cabinet — et n'entrait dans aucun FEC.
 */
export function dateFactureSecondes(p: CommandeDatable | null | undefined): number | undefined {
  return p?.invoiceDate?.seconds || p?.date?.seconds || undefined;
}

/**
 * Les factures du mois : rangées dans le mois par leur date d'émission.
 *  - une facture NUMÉROTÉE y est, payée ou non : émise avant paiement
 *    (client pro, avec échéance), elle restait « en attente » et était
 *    écartée comme une proforma, pour ne jamais entrer dans aucun FEC ;
 *  - sans numéro, seules les commandes qui ont reçu de l'argent comptent :
 *    une proforma sans paiement (en attente), un brouillon, une annulée
 *    n'entrent pas.
 */
export function facturesDuMois<T extends CommandeDatable>(payments: T[], mois: string) {
  const exclus = new Set(["cancelled", "pending", "draft"]);
  return payments.filter((p) => {
    if (p.status === "cancelled") return false;
    if (!estFactureNumerotee(p) && p.status && exclus.has(p.status)) return false;
    return moisParisDeSecondes(dateFactureSecondes(p)) === mois;
  });
}

/** Les écritures du journal datées dans le mois. */
export function encaissementsDuMois<T extends { date?: { seconds?: number } | null }>(encaissements: T[], mois: string) {
  return encaissements.filter((e) => moisParisDeSecondes(e.date?.seconds) === mois);
}

const arrondi = (n: number) => Math.round(n * 100) / 100;

export function construireColisComptable(params: {
  mois: string;
  payments: any[];
  encaissements: any[];
  depenses: any[];
  maintenant?: Date;
  /** Lignes du tableau des opérations du mois (avec pièces) : ajoute le CSV des justificatifs et celui de la TVA. */
  lignesJustificatifs?: LigneMois[];
  /** Écritures importées de Céleris pour ce mois, s'il a été tenu dans l'ancien logiciel. */
  celeris?: { lignes: EcritureCelerisColis[]; totaux: { ht: number; tva: number; ttc: number } } | null;
  /** SIRET du club : le FEC prend le nom réglementaire SIREN + FEC + fin de mois. */
  siret?: string;
  /** Règles de ventilation des ventes posées par le gérant. */
  regles?: ReglesVentilation | null;
  /** Mois tenus dans Céleris (identifiants de historiqueComptableCeleris). */
  moisCeleris?: string[];
  /** Crédits du relevé du mois (rapprochements/{mois}) : journal Banque du FEC. */
  creditsReleve?: CreditBancaireFec[] | null;
  /** Avoirs fournisseurs joints aux remboursements du mois. */
  avoirsFournisseurs?: AvoirFournisseur[];
}): ColisComptable {
  const { mois, maintenant = new Date() } = params;
  const lignesJustificatifs = params.lignesJustificatifs?.filter(l => (l.mois || l.dateOperation?.slice(0, 7)) === mois);
  const factures = facturesDuMois(params.payments, mois)
    .sort((a, b) => (a.date?.seconds || 0) - (b.date?.seconds || 0));
  const encaissements = encaissementsDuMois(params.encaissements, mois)
    .sort((a, b) => (a.date?.seconds || 0) - (b.date?.seconds || 0));
  const depenses = params.depenses.filter((d) => d.mois === mois);

  const resume: ResumeColis = {
    nbFactures: factures.length,
    totalTTC: arrondi(factures.reduce((s, f) => s + (f.totalTTC || 0), 0)),
    // Lignes ramenées au total : la 1re échéance d'un 3×/10× porte le forfait entier.
    totalHT: arrondi(factures.reduce((s, f) => s + lignesAuTotal(f).reduce((ss: number, i: any) => ss + (i.priceHT || 0), 0), 0)),
    nbEncaissements: encaissements.length,
    totalEncaisse: arrondi(encaissements.reduce((s, e) => s + (e.montant || 0), 0)),
    nbDepenses: depenses.length,
    totalDepenses: arrondi(depenses.reduce((s, d) => s + (d.montant || 0), 0)),
  };
  if (lignesJustificatifs) {
    const tva = bilanTvaMois(lignesJustificatifs);
    resume.completude = completudeJustificatifs(lignesJustificatifs);
    // TVA des avoirs fournisseurs du mois : en moins de la déductible.
    const avoirsTva = tvaAvoirsDuMois(params.avoirsFournisseurs || []);
    resume.tvaDeductibleJustifiee = Math.round((tva.deductibleJustifiee - avoirsTva.immobilisations - avoirsTva.autresBiensServices) * 100) / 100;
    resume.tvaAVerifier = tva.aVerifier;
    resume.ventilationAchats = bilanVentilationAchats(lignesJustificatifs);
    const cas = casParticuliersAchats(lignesJustificatifs);
    resume.casParticuliers = { nb: cas.length, lignes: cas.map(phraseCas) };
  }
  const celeris = params.celeris && params.celeris.lignes.length ? params.celeris : null;
  if (celeris) {
    resume.celeris = { nombre: celeris.lignes.length, ht: arrondi(celeris.totaux.ht / 100), tva: arrondi(celeris.totaux.tva / 100), ttc: arrondi(celeris.totaux.ttc / 100) };
  }

  const fec = fecDuMois({
    mois, factures, encaissements, payments: params.payments, tousEncaissements: params.encaissements, moisCeleris: params.moisCeleris, celeris, siret: params.siret, maintenant, regles: params.regles,
    achatsBanque: params.lignesJustificatifs ? { debits: params.lignesJustificatifs, credits: params.creditsReleve || [], avoirs: params.avoirsFournisseurs || [] } : null,
  });
  const fichierFec = fec.fichier;
  resume.fec = {
    fichier: fec.fichier,
    source: fec.source,
    ecrituresVentes: fec.ecrituresVentes,
    ecrituresReglements: fec.ecrituresReglements, ecrituresOd: fec.ecrituresOd,
    ecrituresAchats: fec.ecrituresAchats,
    ecrituresBanque: fec.ecrituresBanque,
    // Toute la liste : coupée à 10, la comptable ne voyait pas le reste (11/2026).
    anomalies: fec.anomalies,
    nbAnomalies: fec.anomalies.length,
    comptesAConfirmer: fec.comptesAConfirmer,
    bloquants: fec.bloquants,
  };

  const csv = "text/csv; charset=utf-8";
  const bom = "\uFEFF";
  const pieces: PieceJointe[] = [
    { filename: `factures_${mois}.csv`, contenu: bom + construireExportFactures(factures), contentType: csv },
    { filename: `ventes_${mois}.csv`, contenu: bom + construireExportComptable("ventes", factures, params.payments), contentType: csv },
    { filename: `encaissements_${mois}.csv`, contenu: bom + construireExportEncaissements(encaissements), contentType: csv },
    { filename: `depenses_${mois}.csv`, contenu: bom + construireExportDepenses(depenses), contentType: csv },
    { filename: fichierFec, contenu: fec.contenu, contentType: "text/plain; charset=utf-8" },
    ...(lignesJustificatifs ? [
      { filename: `justificatifs_${mois}.csv`, contenu: bom + construireExportJustificatifs(lignesJustificatifs), contentType: csv },
      { filename: `tva_${mois}.csv`, contenu: bom + construireExportTva(lignesJustificatifs), contentType: csv },
      { filename: `ventilation_achats_${mois}.csv`, contenu: bom + construireExportVentilationAchats(lignesJustificatifs), contentType: csv },
      { filename: `cas-particuliers_${mois}.csv`, contenu: bom + construireExportCasParticuliers(casParticuliersAchats(lignesJustificatifs)), contentType: csv },
    ] : []),
    ...(celeris ? [{ filename: `ecritures-celeris_${mois}.csv`, contenu: bom + construireExportCeleris(celeris.lignes), contentType: csv }] : []),
  ];

  return { mois, factures, encaissements, depenses, pieces, resume };
}

/**
 * Le FEC d'un mois : celui de l'application, ou, pour un mois tenu dans
 * Céleris (juillet-août 2026), la réécriture de ses écritures importées.
 * Une seule fonction, lue par l'envoi mensuel et par le téléchargement.
 *
 * Mois Céleris : les ventes et règlements saisis AUSSI dans l'application
 * ce mois-là (essais en parallèle) ne sont pas repris — Céleris est la
 * comptabilité de ces mois — mais ils sont signalés.
 */
export function fecDuMois(params: {
  mois: string;
  /** Déjà filtrées sur le mois (facturesDuMois / encaissementsDuMois). */
  factures: any[];
  encaissements: any[];
  /** Toutes les commandes, pour retrouver le numéro de facture d'un règlement. */
  payments: any[];
  /** Tous les encaissements : ce qu'une facture avait déjà reçu avant le mois (TVA exigible en cumul). */
  tousEncaissements?: any[];
  /** Mois tenus dans Céleris : leurs factures ont déjà leur TVA déclarée. */
  moisCeleris?: string[];
  celeris?: { lignes: EcritureCelerisColis[] } | null;
  siret?: string;
  maintenant?: Date;
  regles?: ReglesVentilation | null;
  /**
   * Relevé du mois : débits (lignes de Dépenses et autres opérations) et
   * crédits (rapprochement) — journaux HA et BQ (lib/fec-achats-banque).
   * Absent : FEC des seuls ventes et règlements.
   */
  achatsBanque?: { debits: LigneMois[]; credits: CreditBancaireFec[]; avoirs?: AvoirFournisseur[] } | null;
}): {
  fichier: string; contenu: string; source: "application" | "celeris"; ecrituresVentes: number; ecrituresReglements: number; ecrituresOd: number; ecrituresAchats: number; ecrituresBanque: number; anomalies: string[]; comptesAConfirmer: CompteFec[];
  /** Total au 47100000, et sa répartition : ventes/règlements (à ventiler par le club), débits et crédits du relevé (à classer, ou par la comptable). */
  compteAttente: number; attente: { ventes: number; debits: number; credits: number };
  /**
   * Ce qui interdit de transmettre ce fichier comme complet (audit du
   * 03/11/2026) : une erreur de structure (le cabinet le rejetterait), ou
   * l'absence des achats et de la banque faute d'avoir pu lire le tableau des
   * opérations. L'envoi au cabinet est alors refusé ; le téléchargement le dit.
   */
  bloquants: string[];
} {
  const fichier = nomFichierFec(params.siret, params.mois);
  const sourceAbsente = params.achatsBanque
    ? []
    : ["Achats (HA) et banque (BQ) absents : le tableau des opérations du mois n'a pas pu être lu en entier. Ce fichier ne contient que les ventes et les règlements, il ne doit pas être transmis comme complet."];
  const bloquantsDe = (contenu: string) => [...controlerStructureFec(contenu).map((e) => `Structure du FEC : ${e}`), ...sourceAbsente];
  // Achats et banque, ajoutés à la suite des écritures de ventes et de règlements.
  const ajouterAchatsBanque = (contenu: string, numeroDepart: number, options: { sansAchats?: boolean; sansCredits?: boolean } = {}) => {
    if (!params.achatsBanque) return { contenu, ecrituresAchats: 0, ecrituresBanque: 0, anomalies: [] as string[], compteAttente: 0, debits: 0, credits: 0 };
    // Rejets de prélèvement enregistrés (tous mois) : leur ligne « impayé » du relevé n'est pas reprise.
    const rejets = rejetsDuJournal(params.tousEncaissements || params.encaissements, (e) => {
      const sec = e?.date?.seconds; return sec ? toParisDateString(new Date(sec * 1000)) : (typeof e?.dateIso === "string" ? e.dateIso.slice(0, 10) : null);
    });
    const remboursements = remboursementsDuJournal(params.tousEncaissements || params.encaissements, (e) => {
      const sec = e?.date?.seconds; return sec ? toParisDateString(new Date(sec * 1000)) : (typeof e?.dateIso === "string" ? e.dateIso.slice(0, 10) : null);
    });
    const ab = construireAchatsBanque({ mois: params.mois, debits: params.achatsBanque.debits, credits: params.achatsBanque.credits, numeroDepart, rejets, remboursements, avoirs: params.achatsBanque.avoirs, ...options });
    return { contenu: contenu + (ab.lignes.length ? ab.lignes.join("\n") + "\n" : ""), ecrituresAchats: ab.ecrituresAchats, ecrituresBanque: ab.ecrituresBanque, anomalies: ab.anomalies, compteAttente: ab.compteAttente, debits: ab.compteAttenteDebits, credits: ab.compteAttenteCredits };
  };
  if (params.celeris && params.celeris.lignes.length) {
    const c = construireFecCeleris(params.celeris.lignes);
    const doublons = params.factures.length + params.encaissements.length;
    // Ce que Céleris tenait déjà n'est pas repris : achats (classes 2/6,
    // fournisseurs) ou banque (512) présents dans ses écritures.
    const celerisAchats = params.celeris.lignes.some((l) => /^(2|6|401)/.test(String(l.compte)));
    const celerisBanque = params.celeris.lignes.some((l) => /^512/.test(String(l.compte)));
    const ab = ajouterAchatsBanque(c.contenu, c.ecritures + 1, { sansAchats: celerisAchats, sansCredits: celerisBanque });
    return {
      bloquants: bloquantsDe(ab.contenu),
      fichier, contenu: ab.contenu, source: "celeris",
      ecrituresVentes: c.ecritures, ecrituresReglements: 0, ecrituresOd: 0, ecrituresAchats: ab.ecrituresAchats, ecrituresBanque: ab.ecrituresBanque, comptesAConfirmer: [], compteAttente: ab.compteAttente,
      attente: { ventes: 0, debits: ab.debits, credits: ab.credits },
      anomalies: [
        ...bloquantsDe(ab.contenu),
        ...c.anomalies,
        ...(doublons ? [`Mois tenu dans Céleris : ${params.factures.length} facture(s) et ${params.encaissements.length} encaissement(s) saisis aussi dans l'application ne sont pas repris, pour ne pas les compter deux fois.`] : []),
        ...(params.achatsBanque && celerisAchats ? ["Achats déjà présents dans les écritures Céleris : le journal HA de l'application n'est pas ajouté."] : []),
        ...(params.achatsBanque && celerisBanque ? ["Banque (512) déjà tenue dans les écritures Céleris : les crédits du relevé ne sont pas repris en BQ."] : []),
        ...(params.achatsBanque && !celerisBanque ? ["Mois Céleris : les crédits du relevé soldent les comptes de valeurs à l'encaisser de l'application (5112/5115/5118) ; à rapprocher des comptes de règlement employés par Céleris."] : []),
        ...ab.anomalies,
      ],
    };
  }
  const numeros = new Map<string, string>(params.payments.filter((p) => p?.id && p?.invoiceNumber).map((p) => [String(p.id), String(p.invoiceNumber)]));
  const f = construireFecComplet({
    factures: params.factures, encaissements: params.encaissements, numeroFactureDe: (id) => numeros.get(id), maintenant: params.maintenant, regles: params.regles,
    // TVA sur les encaissements (règle du 30/09/2026) : 44574000 à la facture, virée au 4457x à chaque règlement.
    tvaEncaissements: { payments: params.payments.filter((p) => p?.id), moisCeleris: params.moisCeleris || [], tousEncaissements: params.tousEncaissements },
  });
  const ab = ajouterAchatsBanque(f.contenu, f.resume.ventes.ecritures + f.resume.reglements.ecritures + f.resume.od.ecritures + 1);
  return {
    bloquants: bloquantsDe(ab.contenu),
    fichier, contenu: ab.contenu, source: "application",
    ecrituresVentes: f.resume.ventes.ecritures, ecrituresReglements: f.resume.reglements.ecritures, ecrituresOd: f.resume.od.ecritures,
    ecrituresAchats: ab.ecrituresAchats, ecrituresBanque: ab.ecrituresBanque,
    // Le contrôle de Test Compta Démat, refait ici : une anomalie de structure passe en tête.
    anomalies: [...bloquantsDe(ab.contenu), ...f.anomalies, ...ab.anomalies],
    comptesAConfirmer: f.resume.comptesAConfirmer, compteAttente: Math.round((f.resume.compteAttente + ab.compteAttente) * 100) / 100,
    attente: { ventes: f.resume.compteAttente, debits: ab.debits, credits: ab.credits },
  };
}

export function nomMoisLong(mois: string) {
  const [a, m] = mois.split("-").map(Number);
  return new Date(a, m - 1, 1).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
}

/** Le corps de l'email, en HTML simple. */
export function corpsEmailComptable(params: {
  mois: string;
  resume: ResumeColis;
  pieces: string[];
  nomCentre: string;
  message?: string;
  /** Archive des pièces : combien jointes, combien laissées de côté (taille). */
  archive?: { nb: number; nonJointes: number };
}) {
  const { mois, resume, pieces, nomCentre, message, archive } = params;
  const eur = (v: number) => v.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
  const nom = nomMoisLong(mois);
  return `<div style="font-family:sans-serif;max-width:600px;color:#1f2937;">
    <h2 style="color:#1e3a5f;">Écritures comptables — ${nom}</h2>
    <p>Bonjour,</p>
    <p>Voici les écritures du ${nomCentre} pour ${nom}, en pièces jointes.</p>
    ${resume.celeris ? `<p style="font-size:13px;color:#374151;">Ce mois a été tenu dans Céleris pour les ventes : les factures et encaissements ci-dessous sont donc à zéro dans le nouvel outil, et les ventes figurent dans <b>ecritures-celeris_${mois}.csv</b>, reprises telles quelles de l'export Céleris.</p>` : ""}
    ${message ? `<p style="white-space:pre-wrap;border-left:3px solid #cbd5e1;padding-left:10px;color:#374151;">${message.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>` : ""}
    <table style="border-collapse:collapse;font-size:14px;margin:12px 0;">
      <tr><td style="padding:4px 12px 4px 0;color:#6b7280;">Factures émises</td><td style="padding:4px 0;"><b>${resume.nbFactures}</b> — ${eur(resume.totalTTC)} TTC (${eur(resume.totalHT)} HT)</td></tr>
      <tr><td style="padding:4px 12px 4px 0;color:#6b7280;">Encaissements au journal</td><td style="padding:4px 0;"><b>${resume.nbEncaissements}</b> — ${eur(resume.totalEncaisse)}</td></tr>
      <tr><td style="padding:4px 12px 4px 0;color:#6b7280;">Dépenses saisies</td><td style="padding:4px 0;"><b>${resume.nbDepenses}</b> — ${eur(resume.totalDepenses)}</td></tr>
      ${resume.celeris ? `<tr><td style="padding:4px 12px 4px 0;color:#6b7280;">Ventes tenues dans Céleris</td><td style="padding:4px 0;"><b>${resume.celeris.nombre}</b> écritures importées — ${eur(resume.celeris.ttc)} TTC, dont ${eur(resume.celeris.tva)} de TVA collectée</td></tr>` : ""}
      ${resume.completude ? `<tr><td style="padding:4px 12px 4px 0;color:#6b7280;">Justificatifs</td><td style="padding:4px 0;"><b>${resume.completude.justifies}/${resume.completude.total}</b> dépenses justifiées${resume.completude.sansPiece ? ` — <span style="color:#b45309;">${eur(resume.completude.montantSansPiece)} sans pièce sur ${resume.completude.sansPiece} ligne(s)</span>` : ""}${resume.completude.perdues ? ` — ${resume.completude.perdues} pièce(s) déclarée(s) perdue(s), relevé conservé (${eur(resume.completude.montantPerdues || 0)}, motif dans le CSV justificatifs, sans TVA déduite)` : ""}</td></tr>` : ""}
      ${resume.tvaDeductibleJustifiee != null ? `<tr><td style="padding:4px 12px 4px 0;color:#6b7280;">TVA documentée — paiements uniques</td><td style="padding:4px 0;"><b>${eur(resume.tvaDeductibleJustifiee)}</b>${resume.tvaAVerifier?.nb ? ` — ${resume.tvaAVerifier.nb} ligne(s) à vérifier (${eur(resume.tvaAVerifier.ttc)} TTC)` : ""}</td></tr>` : ""}
      ${resume.fec ? `<tr><td style="padding:4px 12px 4px 0;color:#6b7280;">FEC</td><td style="padding:4px 0;"><b>${resume.fec.fichier}</b> — ${resume.fec.source === "celeris" ? `${resume.fec.ecrituresVentes} écriture(s) reprises de Céleris, journaux d'origine conservés` : `${resume.fec.ecrituresVentes} écriture(s) de ventes (VE), ${resume.fec.ecrituresReglements} de règlements clients (RG)${resume.fec.ecrituresOd ? `, ${resume.fec.ecrituresOd} d'opérations diverses (OD : corrections, avoirs imputés, TVA rendue exigible)` : ""}`}${resume.fec.ecrituresAchats || resume.fec.ecrituresBanque ? `, ${resume.fec.ecrituresAchats || 0} d'achats (HA), ${resume.fec.ecrituresBanque || 0} de banque (BQ)` : ""}${resume.fec.nbAnomalies ? ` — <span style="color:#b45309;">${resume.fec.nbAnomalies} point(s) à regarder, ci-dessous</span>` : ""}</td></tr>` : ""}
      ${resume.controleBanque ? `<tr><td style="padding:4px 12px 4px 0;color:#6b7280;">Contrôle de banque</td><td style="padding:4px 0;">relevé ${eur(resume.controleBanque.totalReleve)}, compte 512 du FEC ${eur(resume.controleBanque.totalFec)} — ${Math.abs(resume.controleBanque.ecart) < 0.01 ? "<b>aucun écart</b>" : `<b style="color:#b45309;">écart ${eur(resume.controleBanque.ecart)}</b>, ${resume.controleBanque.aExpliquer} mouvement(s) à expliquer${resume.controleBanque.resteInexplique != null ? (Math.abs(resume.controleBanque.resteInexplique) < 0.01 ? ", qui expliquent tout l'écart" : `, ${eur(resume.controleBanque.resteInexplique)} restant inexpliqués`) : ""} (soldes, détail et bouclage dans le fichier controle-banque)`}</td></tr>` : ""}
      ${resume.ventilationAchats ? `<tr><td style="padding:4px 12px 4px 0;color:#6b7280;">Ventilation des achats</td><td>${resume.ventilationAchats.total} opérations, <b>${resume.ventilationAchats.aVentiler} à ventiler</b> (${eur(resume.ventilationAchats.montantAVentiler)}). Comptes proposés à valider.</td></tr>` : ""}
    </table>
    ${resume.tvaDeductibleJustifiee != null ? "<p>Les paiements fractionnés et les factures partagées restent à vérifier, hors total TVA automatique : la TVA totale de la facture ne doit pas être cumulée entre paiements. Chacun est expliqué, avec une TVA proposée, dans le fichier des cas particuliers.</p>" : ""}
    ${resume.fec?.source === "application" ? `<p style="font-size:13px;color:#374151;"><b>TVA sur les encaissements</b> (prestations de services, art. 269-2-c du CGI) : à la facture, la TVA est portée au 44574000 « TVA collectée en attente d'encaissement » ; chaque règlement en vire sa part au 4457x du taux. Le 4457x du mois correspond ainsi à la TVA exigible, et le solde du 44574000 à la TVA des factures non encaissées. Merci de nous confirmer que le club n'a pas opté pour les débits.</p>` : ""}
    ${resume.fec?.comptesAConfirmer.length ? `<p style="font-size:13px;color:#374151;"><b>Comptes à valider</b> (plan comptable général, faute de numéro dans votre plan) : ${resume.fec.comptesAConfirmer.map((c) => `${c.compte} ${c.libelle}`).join(" · ")}. Dites-nous s'il faut en changer : le fichier suivra.</p>` : ""}
    ${resume.casParticuliers?.nb ? `<p style="font-size:13px;color:#374151;"><b>Cas particuliers des achats (${resume.casParticuliers.nb})</b> — paiements en plusieurs fois, escomptes, devises, écarts entre facture et paiement ; détail, TVA proposée et point à trancher dans <b>cas-particuliers_${mois}.csv</b> :<br/>${resume.casParticuliers.lignes.slice(0, 15).map((a) => `• ${a.replace(/&/g, "&amp;").replace(/</g, "&lt;")}`).join("<br/>")}${resume.casParticuliers.nb > 15 ? `<br/>… et ${resume.casParticuliers.nb - 15} autre(s), dans le fichier.` : ""}</p>` : ""}
    ${resume.fec?.nbAnomalies ? `<p style="font-size:13px;color:#b45309;"><b>Points à regarder dans le FEC :</b><br/>${resume.fec.anomalies.map((a) => `• ${a.replace(/&/g, "&amp;").replace(/</g, "&lt;")}`).join("<br/>")}${resume.fec.nbAnomalies > resume.fec.anomalies.length ? `<br/>… et ${resume.fec.nbAnomalies - resume.fec.anomalies.length} autre(s).` : ""}</p>` : ""}
    ${archive ? `<p style="font-size:13px;color:#374151;">L'archive des pièces contient <b>${archive.nb}</b> justificatif(s), nommés « date - fournisseur - montant ».${archive.nonJointes ? ` <span style="color:#b45309;">${archive.nonJointes} pièce(s) n'ont pas pu être jointes (taille) : elles restent consultables dans l'application.</span>` : ""}</p>` : ""}
    <p style="font-size:13px;color:#374151;"><b>Ce que contient ce colis :</b></p>
    <ul style="font-size:13px;color:#374151;padding-left:18px;margin-top:4px;">${pieces.map((p) => { const d = pieceDuColis(p); return `<li style="margin-bottom:4px;"><b>${p}</b>${d ? ` — ${d.titre} : ${d.description}` : ""}</li>`; }).join("")}</ul>
    <p style="font-size:12px;color:#6b7280;">Le journal des encaissements est celui du logiciel de caisse (écritures inaltérables, chaînées). Les CSV sont en point-virgule, encodés UTF-8. Le FEC réunit les ventes (VE) et les règlements clients (RG) du mois ; les achats sont à saisir sur les pièces de l'archive.</p>
    <p>Bien cordialement,<br/>${nomCentre}</p>
  </div>`;
}

/**
 * Adresses de la comptable, saisies d'un seul champ : « alexandra@…, cabinet@… ».
 * Le cabinet demande l'envoi à sa collaboratrice ET en copie à l'expert
 * (septembre 2026) : un champ, plusieurs adresses, séparées par une virgule,
 * un point-virgule ou un espace. Renvoie les adresses valides, sans doublon,
 * et celles qui ne ressemblent pas à une adresse.
 */
export function adressesComptable(saisie: string): { valides: string[]; invalides: string[] } {
  const morceaux = String(saisie || "").split(/[,;\s]+/).map((a) => a.trim().toLowerCase()).filter(Boolean);
  const valides: string[] = [], invalides: string[] = [];
  for (const a of morceaux) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a)) invalides.push(a);
    else if (!valides.includes(a)) valides.push(a);
  }
  return { valides, invalides };
}


import { toParisDateString } from "@/lib/date-local";

export interface LigneBancaireImportee {
  date: string;
  label: string;
  amount: number;
  matched: boolean;
  matchType: string;
  matchDetail: string;
}

export interface PeriodeCsv {
  debut: Date;
  fin: Date;
  startStr: string;
  endStr: string;
  nbJours: number;
  joursDepuisFin: number;
  alertes: string[];
}

const JOUR_MS = 86_400_000;

export function analyserPeriodeCsv(raw: string, maintenant: Date = new Date(), moisAffiche?: string): PeriodeCsv | null {
  const match = raw.match(
    /entre le (\d{2})\/(\d{2})\/(\d{4})\s+et le (\d{2})\/(\d{2})\/(\d{4})/i,
  );
  if (!match) return null;

  const [, d1, m1, y1, d2, m2, y2] = match;
  const startStr = `${d1}/${m1}/${y1}`;
  const endStr = `${d2}/${m2}/${y2}`;
  const debut = new Date(`${y1}-${m1}-${d1}T12:00:00`);
  const fin = new Date(`${y2}-${m2}-${d2}T12:00:00`);
  const nbJours = Math.round((fin.getTime() - debut.getTime()) / JOUR_MS) + 1;
  const joursDepuisFin = Math.round((maintenant.getTime() - fin.getTime()) / JOUR_MS);

  const alertes: string[] = [];
  if (nbJours < 3) alertes.push(`• Periode tres courte : seulement ${nbJours} jour(s)`);
  // Un relevé ancien est normal quand on rapproche un mois passé (août importé
  // en novembre, 2026) : l'alerte ne vaut que si le fichier ne couvre pas le
  // mois affiché.
  const couvreLeMois = !!moisAffiche && `${y1}-${m1}` <= moisAffiche && `${y2}-${m2}` >= moisAffiche;
  if (joursDepuisFin > 30 && !couvreLeMois) alertes.push(`• Derniere operation il y a ${joursDepuisFin} jours`);
  if (nbJours <= 0) {
    alertes.push(`• Periode invalide : fin (${endStr}) anterieure au debut (${startStr})`);
  }

  return { debut, fin, startStr, endStr, nbJours, joursDepuisFin, alertes };
}

function nettoyerChampCsv(valeur: string) {
  return valeur.replace(/\s+/g, " ").trim();
}

function separerChampsCsv(enregistrement: string) {
  const champs: string[] = [];
  let champ = "";
  let dansGuillemets = false;

  for (const caractere of enregistrement) {
    if (caractere === '"') {
      dansGuillemets = !dansGuillemets;
    } else if (caractere === ";" && !dansGuillemets) {
      champs.push(champ.trim());
      champ = "";
    } else {
      champ += caractere;
    }
  }
  champs.push(champ.trim());
  return champs;
}

function nombreCsv(valeur: string) {
  return parseFloat(valeur.replace(/\s/g, "").replace(",", ".")) || 0;
}

function estDateBancaire(valeur: string) {
  return /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(valeur)
    || /^\d{4}-\d{2}-\d{2}$/.test(valeur)
    || /^\d{1,2}-\d{1,2}-\d{4}$/.test(valeur);
}

/**
 * Lit un export Crédit Agricole (débit/crédit) ou un CSV simple
 * Date;Libellé;Montant. Seuls les mouvements entrants sont retournés.
 */
export function parserCsvBancaire(raw: string): LigneBancaireImportee[] {
  const lignes = raw.split("\n");
  let indexEntete = lignes.findIndex((ligne) => {
    const minuscule = ligne.toLowerCase();
    return minuscule.includes("date")
      && (minuscule.includes("libellé") || minuscule.includes("libelle") || minuscule.includes("label"));
  });
  if (indexEntete < 0) indexEntete = 0;

  const entete = lignes[indexEntete].toLowerCase();
  const debitCredit = entete.includes("débit") || entete.includes("debit")
    || entete.includes("crédit") || entete.includes("credit");
  const texte = lignes.slice(indexEntete + 1).join("\n");

  const enregistrements: string[] = [];
  let courant = "";
  let dansGuillemets = false;
  for (const caractere of texte) {
    if (caractere === '"') {
      dansGuillemets = !dansGuillemets;
      courant += caractere;
    } else if (caractere === "\n" && !dansGuillemets) {
      if (courant.trim()) enregistrements.push(courant);
      courant = "";
    } else {
      courant += caractere;
    }
  }
  // Les exports bancaires finissent normalement par un saut de ligne. Accepter
  // aussi le dernier enregistrement sans séparateur rend le parser indépendant
  // de ce détail de transport.
  if (courant.trim()) enregistrements.push(courant);

  return enregistrements.flatMap((enregistrement) => {
    const champs = separerChampsCsv(enregistrement);
    const date = nettoyerChampCsv(champs[0] || "");
    const label = nettoyerChampCsv(champs[1] || "");
    if (!estDateBancaire(date) || !label) return [];

    const debit = debitCredit ? nombreCsv(champs[2] || "0") : 0;
    const montantSimple = debitCredit ? 0 : nombreCsv(champs[2] || "0");
    const credit = debitCredit ? nombreCsv(champs[3] || "0") : Math.max(montantSimple, 0);
    const montant = Math.round((credit - (debitCredit ? debit : Math.max(-montantSimple, 0))) * 100) / 100;
    if (montant <= 0) return [];

    return [{
      date,
      label,
      amount: montant,
      matched: false,
      matchType: "",
      matchDetail: "",
    }];
  });
}

export function parserDateBancaire(valeur: string): Date | null {
  if (!valeur) return null;
  const francaise = valeur.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (francaise) {
    const jour = francaise[1].padStart(2, "0");
    const mois = francaise[2].padStart(2, "0");
    return new Date(`${francaise[3]}-${mois}-${jour}`);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(valeur)) return new Date(valeur);
  const tirets = valeur.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (tirets) {
    const jour = tirets[1].padStart(2, "0");
    const mois = tirets[2].padStart(2, "0");
    return new Date(`${tirets[3]}-${mois}-${jour}`);
  }
  return null;
}

export function cleLigneBancaire(ligne: { date: string; label: string; amount: number }) {
  return `${ligne.date}|${ligne.label}|${ligne.amount.toFixed(2)}`;
}

/** Extrait les transactions du détail de remise copié depuis Crédit Agricole. */
export function parserDetailCa(texte: string): number[] {
  const montants: number[] = [];
  const avecHeure = /\d{2}:\d{2}(?::\d{2})?\s*(\d{1,6})[,.](\d{2})\s*(?:EUR|€)/gi;
  let match: RegExpExecArray | null;

  while ((match = avecHeure.exec(texte)) !== null) {
    const montant = parseFloat(`${match[1]}.${match[2]}`);
    if (!Number.isNaN(montant) && montant > 0 && montant < 50000) montants.push(montant);
  }
  if (montants.length > 0) return montants;

  const ligneMontant = /(?:^|[\s\u00A0\t])(\d{1,3}(?:[\s\u00A0]\d{3})*|\d{1,6})[,.](\d{2})\s*(?:EUR|€)/i;
  for (const ligne of texte.split(/[\r\n]+/)) {
    const minuscule = ligne.toLowerCase();
    if (minuscule.includes("total") || minuscule.includes("somme")
      || minuscule.includes("récap") || minuscule.includes("recap")) continue;
    const trouve = ligne.match(ligneMontant);
    if (!trouve) continue;
    const partieEntiere = trouve[1].replace(/[\s\u00A0]/g, "");
    const montant = parseFloat(`${partieEntiere}.${trouve[2]}`);
    if (!Number.isNaN(montant) && montant > 0 && montant < 50000) montants.push(montant);
  }
  return montants;
}

const JOUR_MS_RAPPROCHEMENT = 86_400_000;

export function periodePrecedente(periode: string) {
  const [annee, mois] = periode.split("-").map(Number);
  const moisPrecedent = mois === 1 ? 12 : mois - 1;
  const anneePrecedente = mois === 1 ? annee - 1 : annee;
  return `${anneePrecedente}-${String(moisPrecedent).padStart(2, "0")}`;
}

export function estDansFenetreBancaire(
  encaissement: { date?: { seconds?: number } | null },
  dateBancaire: Date | null,
  jours = 3,
) {
  if (!dateBancaire) return true;
  const dateEncaissement = encaissement.date?.seconds
    ? new Date(encaissement.date.seconds * 1000)
    : null;
  if (!dateEncaissement) return false;
  const ecart = Math.abs(dateBancaire.getTime() - dateEncaissement.getTime()) / JOUR_MS_RAPPROCHEMENT;
  return ecart <= jours;
}

export function encaissementEnDetail(encaissement: {
  familyName?: string;
  montant?: number;
  date?: { seconds?: number } | null;
  activityTitle?: string;
  modeLabel?: string;
  mode?: string;
}) {
  return {
    familyName: encaissement.familyName || "",
    montant: encaissement.montant || 0,
    date: encaissement.date?.seconds
      ? new Date(encaissement.date.seconds * 1000).toLocaleDateString("fr-FR")
      : "",
    activityTitle: encaissement.activityTitle || "",
    mode: encaissement.modeLabel || encaissement.mode || "",
  };
}

/**
 * Cherche une combinaison dont la somme atteint la cible à deux centimes près.
 * La limite à 25 lignes et 100 000 états protège l'interface des recherches
 * exponentielles sur les gros lots.
 */
export function trouverSousEnsembleMontant<T extends { montant?: number }>(
  encaissements: T[],
  cibleCentimes: number,
): T[] | null {
  if (encaissements.length === 0 || encaissements.length > 25 || cibleCentimes <= 0) return null;

  const valeurs = encaissements.map((encaissement) => Math.round((encaissement.montant || 0) * 100));
  const total = valeurs.reduce((somme, valeur) => somme + valeur, 0);
  if (cibleCentimes > total + 2) return null;
  if (Math.abs(total - cibleCentimes) <= 2) return [...encaissements];

  let possibles = new Map<number, number[]>([[0, []]]);
  for (let index = 0; index < valeurs.length; index++) {
    const suivants = new Map(possibles);
    for (const [somme, indices] of possibles) {
      const nouvelleSomme = somme + valeurs[index];
      if (nouvelleSomme > cibleCentimes + 2 || suivants.has(nouvelleSomme)) continue;
      const nouveauxIndices = [...indices, index];
      suivants.set(nouvelleSomme, nouveauxIndices);
      if (Math.abs(nouvelleSomme - cibleCentimes) <= 2) {
        return nouveauxIndices.map((indice) => encaissements[indice]);
      }
    }
    possibles = suivants;
    if (possibles.size > 100_000) return null;
  }
  return null;
}

// ─── Reconnaissance du libellé bancaire ─────────────────────────────────────
//
// Le Crédit Agricole n'écrit pas « PRLV » quand c'est le club qui prélève :
// la remise SEPA arrive sous « Avis de prélèvement emis PREL ECH DU 02/09/26 ».
// Ni « PRLV », ni « SEPA », ni « VIR » : la ligne passait à côté du bloc
// virements/prélèvements et restait « à traiter » (cas vécu le 02/09/2026).
// On compare donc sans accents, et on reconnaît aussi « PRELEVEMENT » et
// « PREL ».

/** Libellé en majuscules, sans accents : « prélèvement » → « PRELEVEMENT ». */
export function normaliserLibelleBancaire(label: string) {
  return (label || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
}

/** Prélèvement SEPA émis par le club (remise de prélèvements). */
export function estLibellePrelevement(label: string) {
  const l = normaliserLibelleBancaire(label);
  return l.includes("PRLV") || l.includes("PRELEVEMENT") || /\bPREL\b/.test(l)
    || l.includes("SEPA") || l.includes("ICS");
}

/** Virement reçu d'une famille. */
export function estLibelleVirement(label: string) {
  return normaliserLibelleBancaire(label).includes("VIR");
}

/**
 * Les modes d'encaissement réglés par carte, tous canaux confondus.
 *
 * Une remise carte du Crédit Agricole ne contient pas que les tickets du
 * terminal du club : CAWL, c'est Crédit Agricole Worldline, et les paiements
 * en ligne des familles sont remis sur le même compte, sous un libellé
 * « Remise carte » identique. Le rapprochement ne cherchait que le mode
 * `cb_terminal` : une remise composée de paiements en ligne ressortait donc
 * intégralement « pas d'encaissement CB correspondant », alors que les
 * écritures existaient au journal (remise du 20/09/2026, 150 € = 60 € + 90 €).
 */
// « cb » tout court : les ventes de bons cadeaux en ligne l'ont porté jusqu'au
// 23/09/2026. Ces écritures sont au journal, donc inaltérables : on les
// reconnaît ici plutôt que de les réécrire.
export const MODES_CARTE = ["cb_terminal", "cb_online", "cb_cawl", "cb"] as const;

export const estEncaissementCarte = (mode: unknown) =>
  (MODES_CARTE as readonly string[]).includes(String(mode ?? ""));

/**
 * Les deux canaux d'encaissement par carte, et les modes qui les composent.
 *
 * Le club a quatre contrats monétiques chez le Crédit Agricole : trois de
 * « paiement de proximité » (le terminal, dont le sans-contact) et un
 * « e-commerce de CAWL » (les paiements en ligne). Chacun produit ses propres
 * remises, et la banque les nomme toutes « Remise carte ».
 */
export const CANAUX_REMISE_CARTE = [
  { cle: "terminal", libelle: "CB Terminal", modes: ["cb_terminal"] },
  { cle: "en-ligne", libelle: "CB en ligne", modes: ["cb_online", "cb_cawl", "cb"] },
] as const;

export type CanalRemiseCarte = (typeof CANAUX_REMISE_CARTE)[number]["cle"];

/** Les encaissements carte candidats à une remise, tous canaux confondus. */
export function candidatsRemiseCarte<T extends { mode?: string | null }>(encaissements: T[]): T[] {
  return (encaissements || []).filter((e) => estEncaissementCarte(e?.mode));
}

export interface AppariementRemise<T> {
  trouves: { encaissement: T; montant: number }[];
  manquants: number[];
  /** Canal qui explique la remise, ou null quand il a fallu les mélanger. */
  canal: CanalRemiseCarte | null;
}

/**
 * Associe chaque montant à un encaissement libre du vivier, sans réemploi.
 *
 * Octobre 2026 : une carte (247 €) et une adhésion (60 €) payées en un seul
 * passage de carte font UNE transaction de 307 € sur la remise, mais deux
 * encaissements au journal (un par facture). Un montant sans encaissement
 * égal est donc ensuite cherché comme la somme de plusieurs encaissements :
 * d'abord ceux d'un même « règlement groupé » (journal-utils), puis ceux
 * d'une même famille le même jour.
 */
function apparier<T extends { montant?: number }>(montants: number[], pool: T[]): AppariementRemise<T> {
  const pris = new Set<number>();
  const trouves: { encaissement: T; montant: number }[] = [];
  const restants: number[] = [];
  for (const montant of montants) {
    const i = pool.findIndex((e, idx) => !pris.has(idx) && Math.abs((e?.montant || 0) - montant) < 0.02);
    if (i >= 0) { pris.add(i); trouves.push({ encaissement: pool[i], montant }); }
    else restants.push(montant);
  }
  const manquants: number[] = [];
  for (const montant of restants) {
    const groupe = encaissementsDuMemePaiement(pool, pris, montant);
    if (groupe) { for (const i of groupe) { pris.add(i); trouves.push({ encaissement: pool[i], montant }); } }
    else manquants.push(montant);
  }
  return { trouves, manquants, canal: null };
}

const jourDe = (e: any): string => (e?.date?.seconds ? toParisDateString(new Date(e.date.seconds * 1000)) : "");

/** Indices des encaissements libres qui, ensemble, font ce montant payé en une fois — ou null. */
function encaissementsDuMemePaiement(pool: any[], pris: Set<number>, montant: number): number[] | null {
  const cible = Math.round(montant * 100);
  const libres = pool.map((e, i) => ({ e, i })).filter(({ i }) => !pris.has(i));
  // 1. Même règlement groupé (posé à l'encaissement de plusieurs factures).
  const parGroupe = new Map<string, { e: any; i: number }[]>();
  for (const x of libres) { const id = x.e?.reglementGroupe?.id; if (id) parGroupe.set(id, [...(parGroupe.get(id) || []), x]); }
  for (const membres of parGroupe.values()) {
    const somme = membres.reduce((s, x) => s + Math.round((x.e?.montant || 0) * 100), 0);
    if (membres.length >= 2 && Math.abs(somme - cible) <= 2) return membres.map((x) => x.i);
  }
  // 2. Même famille, même jour : une seule combinaison possible, sinon on laisse choisir.
  const parFamille = new Map<string, { e: any; i: number }[]>();
  for (const x of libres) {
    const cle = `${String(x.e?.familyId || x.e?.familyName || "")}|${jourDe(x.e)}`;
    if (!x.e?.familyId && !x.e?.familyName) continue;
    parFamille.set(cle, [...(parFamille.get(cle) || []), x]);
  }
  const solutions: number[][] = [];
  for (const membres of parFamille.values()) {
    if (membres.length < 2) continue;
    const combi = trouverSousEnsembleMontant(membres.map((x) => ({ montant: x.e?.montant, i: x.i })), cible);
    if (combi && combi.length >= 2) solutions.push(combi.map((c) => c.i));
  }
  return solutions.length === 1 ? solutions[0] : null;
}

/**
 * Le détail d'une remise carte, apparié aux encaissements du journal.
 *
 * Une remise ne mélange jamais les canaux : elle vient d'UN contrat, donc du
 * terminal ou de l'e-commerce. On essaie donc chaque canal séparément et on
 * garde celui qui explique TOUS les montants. Sans cela, il faudrait
 * reconnaître le numéro de contrat dans le libellé, qui change d'un club à
 * l'autre — le contenu suffit à trancher.
 *
 * Si aucun canal ne suffit, on retombe sur le vivier complet : mieux vaut
 * proposer une association partielle que rien du tout, la validation reste
 * à l'écran.
 */
export function apparierRemiseCarte<T extends { montant?: number; mode?: string | null }>(
  montants: number[],
  encaissements: T[],
): AppariementRemise<T> {
  const candidats = candidatsRemiseCarte(encaissements);
  for (const canal of CANAUX_REMISE_CARTE) {
    const pool = candidats.filter((e) => (canal.modes as readonly string[]).includes(String(e?.mode ?? "")));
    const essai = apparier(montants, pool);
    if (essai.manquants.length === 0 && essai.trouves.length > 0) {
      return { ...essai, canal: canal.cle };
    }
  }
  return apparier(montants, candidats);
}

/**
 * Fusionne les lignes bancaires d'un mois avec celles déjà enregistrées.
 *
 * Un import ne remplace JAMAIS le relevé du mois : il s'y ajoute. Le CSV du
 * Crédit Agricole se tire sur l'intervalle qu'on lui demande, et Nicolas en
 * tire souvent un de deux jours pour rattraper le retard. Sans fusion, ces
 * deux jours effaceraient les vingt lignes déjà pointées.
 *
 * La clé d'une ligne est `date|libellé|montant` : deux lignes identiques au
 * centime près sont la même opération, réimportée.
 *
 * `mode` décide de ce qui gagne en cas de conflit :
 *   - « user-update » : la nouvelle version gagne. C'est un geste de Nicolas
 *     (pointer, dé-pointer, ignorer) et il fait autorité ;
 *   - « csv-import » : un pointage existant survit à une ligne réimportée non
 *     pointée. Une remise carte pointée à la main par « Détail CA » ressort du
 *     CSV en « à traiter » — elle ne doit pas écraser le travail fait.
 */
export function fusionnerLignesBancaires<T extends { date: string; label: string; amount: number; matched?: boolean }>(
  existantes: T[],
  nouvelles: T[],
  mode: "user-update" | "csv-import" = "user-update",
): T[] {
  const cle = (b: T) => `${b.date}|${b.label}|${Math.round((b.amount || 0) * 100)}`;
  const fusion = new Map<string, T>();
  for (const ancienne of existantes || []) fusion.set(cle(ancienne), ancienne);
  for (const nouvelle of nouvelles || []) {
    const k = cle(nouvelle);
    const ancienne = fusion.get(k);
    if (mode === "csv-import" && ancienne?.matched && !nouvelle.matched) continue;
    fusion.set(k, nouvelle);
  }
  const lignes = Array.from(fusion.values());
  return mode === "csv-import" ? retirerDoublonsDeLignesPointees(lignes, new Set((nouvelles || []).map(cle))) : lignes;
}

// Mots qui décrivent l'opération, pas qui ni quoi : ils ne suffisent pas à
// dire que deux libellés sont la même opération.
const MOTS_BANCAIRES = new Set(["REMISE", "CARTE", "VIREMENT", "FAVEUR", "VOTRE", "AVIS", "PRELEVEMENT", "EMIS", "PREL", "INST", "SEPA", "VERSEMENT", "ESPECES"]);
const libelleNorm = (s: string) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();

/**
 * Deux lignes de relevé sont-elles la même opération, écrite autrement par
 * deux exports ? Même montant, dates à 3 jours (date d'opération ou de
 * valeur), et libellés dont l'un contient l'autre ou qui partagent deux mots
 * ou numéros porteurs (nom, n° de remise) — pas seulement « REMISE CARTE ».
 *
 * Décembre 2026 : un CSV du mois réimporté pour contrôle a « dé-pointé » le
 * virement HENDRICKS, un versement d'espèces et une remise carte : leur
 * libellé ou leur date ne s'écrivait plus pareil, la nouvelle ligne arrivait
 * « à traiter » à côté de l'ancienne pointée, et ne pouvait plus être
 * pointée (l'encaissement était déjà attaché à l'ancienne).
 */
export function memeOperationBancaire(a: { date: string; label: string; amount: number }, b: { date: string; label: string; amount: number }): boolean {
  if (Math.round((a.amount || 0) * 100) !== Math.round((b.amount || 0) * 100)) return false;
  const da = parserDateBancaire(a.date), db = parserDateBancaire(b.date);
  if (!da || !db || Math.abs(da.getTime() - db.getTime()) > 3 * JOUR_MS_RAPPROCHEMENT) return false;
  const na = libelleNorm(a.label), nb = libelleNorm(b.label);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;
  const mots = (x: string) => new Set(x.split(" ").filter((m) => m.length >= 4 && !MOTS_BANCAIRES.has(m)));
  const ma = mots(na);
  let communs = 0;
  for (const m of mots(nb)) if (ma.has(m)) communs++;
  return communs >= 2;
}

/**
 * Une ligne « à traiter » qui est la même opération qu'une ligne déjà
 * pointée (voir memeOperationBancaire) est retirée : la pointée fait foi.
 * Seule une ligne pointée ABSENTE telle quelle du fichier importé
 * (`clesImportees`) peut absorber un doublon : si le fichier la contient
 * aussi, l'autre ligne est une vraie seconde opération (deux virements de la
 * même famille, même montant, à deux jours). Chaque pointée n'en absorbe qu'un.
 */
export function retirerDoublonsDeLignesPointees<T extends { date: string; label: string; amount: number; matched?: boolean }>(lignes: T[], clesImportees: Set<string>): T[] {
  const cle = (b: T) => `${b.date}|${b.label}|${Math.round((b.amount || 0) * 100)}`;
  const pointees = lignes.filter((l) => l.matched && !clesImportees.has(cle(l)));
  const prises = new Set<T>();
  return lignes.filter((l) => {
    if (l.matched) return true;
    const jumelle = pointees.find((p) => !prises.has(p) && memeOperationBancaire(p, l));
    if (!jumelle) return true;
    prises.add(jumelle);
    return false;
  });
}

/**
 * Les écritures du journal produites par une remise SEPA.
 *
 * La remise porte les échéances qu'elle contient (`echeanceIds`) ; chaque
 * échéance déposée donne UN encaissement, qui la référence par
 * `sepaEcheanceId`. C'est par ce lien qu'on retrouve, pour une ligne
 * bancaire de 40 prélèvements, les 40 écritures à marquer rapprochées.
 * Une remise créée avant le dépôt, ou avant ce lien, ne rend rien.
 */
export function encaissementsDeRemiseSepa<T extends { sepaEcheanceId?: string }>(
  remise: { echeanceIds?: string[] } | null | undefined,
  encaissements: T[],
): T[] {
  const ids = new Set(remise?.echeanceIds || []);
  if (ids.size === 0) return [];
  return encaissements.filter((e) => Boolean(e.sepaEcheanceId) && ids.has(e.sepaEcheanceId as string));
}

/** Date bancaire « JJ/MM/AAAA » → « AAAA-MM-JJ » (format attendu par la caisse). */
export function dateBancaireIso(valeur: string): string | undefined {
  const d = parserDateBancaire(valeur);
  if (!d || Number.isNaN(d.getTime())) return undefined;
  return d.toISOString().slice(0, 10);
}

/**
 * Les écritures d'une facture que couvre une ligne bancaire pointée dessus.
 *
 * Pointer une ligne du relevé sur une facture ne dit pas, à lui seul, quelle
 * écriture du journal la banque vient de créditer : une facture peut avoir
 * été réglée moitié chèque, moitié CB. On tranche par le montant :
 *   1. l'écriture née de cette ligne (bankLineKey) est toujours couverte ;
 *   2. sinon, UNE écriture du montant exact — de préférence pas encore
 *      rapprochée ;
 *   3. sinon, toutes les écritures si leur somme fait le montant ;
 *   4. sinon, aucune : on ne devine pas.
 *
 * Sans ce lien, une CB pointée par sa facture restait « à remettre », un
 * bordereau en était fait, et rien ne venait jamais le pointer (cas vécu le
 * 04/09/2026, remise CB de 117 €).
 */
export function encaissementsCouvertsParLigne<
  T extends { montant?: number; bankLineKey?: string; reconciledByBank?: boolean },
>(ligne: { date: string; label: string; amount: number }, encaissementsDuPaiement: T[]): T[] {
  const cle = cleLigneBancaire(ligne);
  const parCle = encaissementsDuPaiement.filter((e) => e.bankLineKey === cle);
  if (parCle.length > 0) return parCle;

  const positifs = encaissementsDuPaiement.filter((e) => (e.montant || 0) > 0);
  const memeMontant = positifs.filter((e) => Math.abs((e.montant || 0) - ligne.amount) < 0.02);
  if (memeMontant.length > 0) {
    return [memeMontant.find((e) => !e.reconciledByBank) || memeMontant[0]];
  }

  const somme = positifs.reduce((s, e) => s + (e.montant || 0), 0);
  if (positifs.length > 0 && Math.abs(somme - ligne.amount) < 0.02) return positifs;

  return [];
}

/**
 * Une remise SEPA peut-elle correspondre à une ligne bancaire de cette date ?
 *
 * Octobre 2026 : la remise n°4, générée le 08/10 pour un prélèvement « le
 * 28/09 » (date déjà passée), a été exécutée par la banque le 12/10. Seuls
 * ±7 jours autour de la date de prélèvement étaient admis : la ligne de
 * 767,90 € restait « À traiter ». La banque prélève au plus tôt à la date
 * demandée, et jamais avant d'avoir reçu le fichier : la fenêtre va de la
 * date demandée (moins 7 jours de tolérance) jusqu'à 10 jours après la plus
 * tardive de la date demandée et de la date de génération ou de dépôt.
 */
export function remiseSepaDansFenetre(
  r: { datePrelevement?: string; dateRemise?: string; depositedAt?: { seconds?: number } | null },
  dateBancaire: Date | null,
  period: string,
): boolean {
  if (r.datePrelevement?.startsWith(period)) return true;
  if (!dateBancaire || !r.datePrelevement) return false;
  const jour = (iso: string) => new Date(iso.slice(0, 10) + "T12:00:00Z").getTime();
  const b = Date.UTC(dateBancaire.getFullYear(), dateBancaire.getMonth(), dateBancaire.getDate(), 12);
  const demande = jour(r.datePrelevement);
  if (Number.isNaN(demande)) return false;
  const reperes = [demande];
  if (r.dateRemise && !Number.isNaN(jour(r.dateRemise))) reperes.push(jour(r.dateRemise));
  if (r.depositedAt?.seconds) reperes.push(r.depositedAt.seconds * 1000);
  const debut = demande - 7 * JOUR_MS_RAPPROCHEMENT;
  const fin = Math.max(...reperes) + 10 * JOUR_MS_RAPPROCHEMENT;
  return b >= debut && b <= fin;
}

/**
 * Jour des transactions d'une remise carte, lu à la fin du libellé :
 * « Remise carte CARTE 1535134 001 378593 29/09 » → « 2026-09-29 ».
 *
 * Octobre 2026 : cette remise de 56 € (Elva 26 € + Lefebvre 30 €, le 29/09)
 * avait été reliée à un AUTRE paiement de 56 €, du 27/09, parce que le
 * montant tombait juste. Le libellé dit pourtant de quel jour sont les
 * transactions. L'année est celle de la date bancaire (celle d'avant pour
 * une remise de début janvier portant des paiements de décembre).
 */
export function jourDuLibelleRemise(label: string, dateBancaire: Date | null): string | null {
  const m = /(?:^|\s)(\d{2})\/(\d{2})\s*$/.exec(label || "");
  if (!m || !dateBancaire) return null;
  const jour = Number(m[1]), mois = Number(m[2]);
  if (mois < 1 || mois > 12 || jour < 1 || jour > 31) return null;
  let annee = dateBancaire.getFullYear();
  if (mois > dateBancaire.getMonth() + 1 + 1) annee -= 1; // décembre lu en janvier
  const d = new Date(Date.UTC(annee, mois - 1, jour));
  if (d.getUTCDate() !== jour) return null;
  return `${annee}-${String(mois).padStart(2, "0")}-${String(jour).padStart(2, "0")}`;
}

/**
 * Virements attendus depuis plus de `jours` jours (alerte du rapprochement).
 *
 * Octobre 2026 : un paiement en 10 fois par virement (GAGNARD, 10 × 69,90 €)
 * apparaissait dix fois, toutes ses échéances comptées comme dues depuis la
 * commande, et BARBEY pour son total alors qu'une échéance était payée.
 * Une échéance n'est attendue qu'à partir de SA date (echeanceDate, ou
 * dueDate d'une facture pro) ; le montant est ce qui reste dû.
 */
export function virementsAttendus<T extends {
  paymentMode?: string; status?: string; totalTTC?: number; paidAmount?: number;
  date?: { seconds?: number } | null; echeanceDate?: string; dueDate?: string;
}>(payments: T[], maintenant: Date, jours = 7): { paiement: T; reste: number; depuis: number }[] {
  const jour = 86_400_000;
  return payments.flatMap((p) => {
    if (p.paymentMode !== "virement" || (p.status !== "pending" && p.status !== "partial")) return [];
    const reste = Math.round(((Number(p.totalTTC) || 0) - (Number(p.paidAmount) || 0)) * 100) / 100;
    if (reste <= 0) return [];
    const echeance = /^\d{4}-\d{2}-\d{2}/.test(String(p.echeanceDate || p.dueDate || "")) ? String(p.echeanceDate || p.dueDate).slice(0, 10) : "";
    const reference = echeance ? new Date(`${echeance}T12:00:00`).getTime() : p.date?.seconds ? p.date.seconds * 1000 : NaN;
    if (!Number.isFinite(reference)) return [];
    const depuis = Math.floor((maintenant.getTime() - reference) / jour);
    return depuis > jours ? [{ paiement: p, reste, depuis }] : [];
  });
}

/** La ligne du relevé est-elle une remise de chèques ? */
export function estLigneRemiseCheques(label: string) {
  return /CHQ|CH[EÈ]QUE/i.test(label || "");
}

/**
 * Chèques bancaires, différés compris. Octobre 2026 : le bordereau de
 * 3 588 € (chèques de forfait, mode « Chèques différés ») restait « à
 * pointer » dans l'onglet Remise sans jamais être proposé au rapprochement,
 * qui ne connaissait que « cheque » et « mixte ».
 */
export const MODES_CHEQUE_BANCAIRE = ["cheque", "cheque_differe"] as const;
export function estModeChequeBancaire(mode: unknown): boolean {
  return (MODES_CHEQUE_BANCAIRE as readonly string[]).includes(String(mode ?? ""));
}
/** Bordereau qu'une ligne « remise de chèques » peut solder. */
export function estBordereauCheques(r: { paymentMode?: string }): boolean {
  return estModeChequeBancaire(r.paymentMode) || r.paymentMode === "mixte";
}

/**
 * Chèque encaissé dans l'application mais jamais mis dans un bordereau.
 *
 * Octobre 2026 : une remise de chèques de 3 588 € au relevé, aucun
 * bordereau à lui proposer — les chèques avaient été déposés à la banque
 * sans passer par l'onglet Remise. Ils se cochent désormais directement
 * depuis la ligne du relevé, qui crée le bordereau au passage.
 */
export function chequeARemettre(e: { mode?: string; remiseId?: string | null; montant?: number; reconciledByBank?: boolean }): boolean {
  return estModeChequeBancaire(e.mode) && !e.remiseId && (Number(e.montant) || 0) > 0 && !e.reconciledByBank;
}

export interface BordereauChequesCandidat<T> {
  remise: T;
  /** Le total du bordereau est exactement le montant de la ligne. */
  montantExact: boolean;
  /** Jours entre le bordereau et la ligne bancaire (positif : la banque a crédité après). */
  ecartJours: number | null;
}

/**
 * Bordereaux de chèques à proposer dans la fenêtre « Pointer manuellement ».
 *
 * Octobre 2026 : la remise de chèques du 19/10 (8 chèques, 3 588 €) restait
 * « Non pointée » et ne pouvait l'être que depuis l'historique des remises.
 * Le rapprochement automatique ne la reliait pas (montant différent d'un
 * centime, libellé sans « CHQ », ou plus de 15 jours d'écart), et la fenêtre
 * de pointage ne proposait aucun bordereau de chèques : Nicolas n'avait rien
 * à cliquer. On propose ici tous les bordereaux de chèques non pointés dans
 * les 60 jours autour de la ligne, montant exact d'abord, puis le plus proche
 * dans le temps.
 */
/**
 * Bordereau marqué « pointé » par simple déduction (l'onglet Remise le pointe
 * quand tous ses encaissements sont notés en banque), sans qu'une ligne du
 * relevé le porte. Octobre 2026 : le bordereau de 3 588 € du 19/10 était
 * dans ce cas — jamais proposé à sa ligne, et re-pointé aussitôt dépointé.
 */
export function pointageDeduit(r: { pointee?: boolean; pointeeNote?: string }): boolean {
  return !!r.pointee && /^Pointée automatiquement : encaissements déjà rapprochés/.test(r.pointeeNote || "");
}

export function bordereauxChequesCandidats<T extends {
  paymentMode?: string; pointee?: boolean; pointeeNote?: string; total?: number; date?: { seconds?: number } | null;
}>(remises: T[], ligne: { amount: number }, dateLigne: Date | null, filtre = ""): BordereauChequesCandidat<T>[] {
  const q = filtre.trim().toLowerCase();
  return (remises || [])
    .filter((r) => estBordereauCheques(r))
    .map((r) => {
      const ecartJours = dateLigne && r.date?.seconds
        ? Math.round((dateLigne.getTime() - r.date.seconds * 1000) / 86_400_000)
        : null;
      return { remise: r, montantExact: Math.abs((r.total || 0) - ligne.amount) < 0.02, ecartJours };
    })
    // Non pointé ; ou pointé par déduction, au montant exact de la ligne.
    .filter((c) => !c.remise.pointee || (pointageDeduit(c.remise) && c.montantExact))
    .filter((c) => c.ecartJours === null || Math.abs(c.ecartJours) <= 60)
    .filter((c) => {
      if (!q) return true;
      const jour = c.remise.date?.seconds ? new Date(c.remise.date.seconds * 1000).toLocaleDateString("fr-FR") : "";
      return (c.remise.total || 0).toFixed(2).includes(q) || jour.includes(q) || "chèque".includes(q) || "cheque".includes(q);
    })
    .sort((a, b) => {
      if (a.montantExact !== b.montantExact) return a.montantExact ? -1 : 1;
      return Math.abs(a.ecartJours ?? 999) - Math.abs(b.ecartJours ?? 999);
    });
}

/**
 * Versement d'espèces au guichet (« Versement d'espèces AGON COUTAINVILLE »).
 * Novembre 2026 : un dépôt de 1 200 €, fait de plusieurs jours de caisse, ne
 * se pointait pas — l'automatique ne cherche qu'un bordereau ou une journée
 * au même montant, et la fenêtre « Pointer » ne proposait que des virements.
 * Même reconnaissance que la synchronisation du livre de caisse.
 */
export function estLigneVersementEspeces(label: string): boolean {
  const l = String(label || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return l.includes("VERSEMENT") && (l.includes("ESPECE") || l.includes("ESP."));
}

/** Bordereaux de remise d'espèces (ou mixtes) non pointés, proches de la ligne. */
export function bordereauxEspecesCandidats<T extends {
  paymentMode?: string; pointee?: boolean; total?: number; date?: { seconds?: number } | null;
}>(remises: T[], ligne: { amount: number }, dateLigne: Date | null): { remise: T; montantExact: boolean; ecartJours: number | null }[] {
  return (remises || [])
    .filter((r) => (r.paymentMode === "especes" || r.paymentMode === "mixte") && !r.pointee)
    .map((r) => ({
      remise: r,
      montantExact: Math.abs((r.total || 0) - ligne.amount) < 0.02,
      ecartJours: dateLigne && r.date?.seconds ? Math.round((dateLigne.getTime() - r.date.seconds * 1000) / 86_400_000) : null,
    }))
    .filter((c) => c.ecartJours === null || Math.abs(c.ecartJours) <= 60)
    .sort((a, b) => (a.montantExact !== b.montantExact ? (a.montantExact ? -1 : 1) : Math.abs(a.ecartJours ?? 999) - Math.abs(b.ecartJours ?? 999)));
}

/**
 * Versements d'espèces encore actifs par ligne du relevé : une écriture de
 * versement (isVersementBanque) compte tant qu'aucune contre-passation
 * (correctionDe) ne l'annule. Dé-pointer annule, ne supprime plus rien.
 */
export function versementsActifsParLigne<T extends { id: string; bankLineKey?: string; correctionDe?: string | null }>(ecritures: T[]): Map<string, T> {
  const annulees = new Set(ecritures.filter((e) => e.correctionDe).map((e) => e.correctionDe as string));
  const actifs = new Map<string, T>();
  for (const e of ecritures) if (!e.correctionDe && !annulees.has(e.id) && e.bankLineKey) actifs.set(e.bankLineKey, e);
  return actifs;
}

/**
 * Versement saisi à la main dans le livre de caisse (bouton « Versement
 * banque », sans lien au relevé) qui correspond à une ligne du relevé :
 * même montant, à 7 jours près, pas encore pris par une autre ligne ni
 * annulé. Pointer la ligne ne doit alors RIEN créer : la sortie de caisse
 * existe déjà (1 200 € du 09/11/2026, saisis avant le pointage).
 */
export function versementManuelCorrespondant<T extends { id: string; montant?: number; bankLineKey?: string; correctionDe?: string | null; date?: { seconds?: number } | null }>(
  ecritures: T[], ligne: { amount: number; date: Date | null }, dejaPris: Set<string>,
): T | null {
  const annulees = new Set(ecritures.filter((e) => e.correctionDe).map((e) => e.correctionDe as string));
  const candidats = ecritures
    .filter((e) => !e.bankLineKey && !e.correctionDe && !annulees.has(e.id) && !dejaPris.has(e.id))
    .filter((e) => Math.abs(Math.abs(Number(e.montant) || 0) - ligne.amount) < 0.01)
    .map((e) => ({ e, jours: ligne.date && e.date?.seconds ? Math.abs(ligne.date.getTime() - e.date.seconds * 1000) / 86_400_000 : 999 }))
    .filter((x) => x.jours <= 7)
    .sort((a, b) => a.jours - b.jours);
  return candidats[0]?.e || null;
}

/**
 * Encaissement resté marqué « rapproché » alors qu'aucune ligne pointée du
 * relevé affiché ne le cite (02/12/2026, chèques-vacances Connect de 150 €
 * viré net 146,25 € par l'ANCV) : la synchronisation ne retire la marque
 * qu'aux écritures du mois affiché, et une écriture d'un autre mois dont la
 * ligne a été dé-pointée restait cachée de « Pointer » pour toujours.
 * Elle est reproposée, signalée : sa ligne d'origine peut être dans un
 * autre mois, c'est au gérant de le vérifier.
 */
export function marqueRapprocheOrpheline(
  e: { familyName?: string; montant?: number; date?: { seconds?: number } | null; reconciledByBank?: boolean },
  lignes: { matched?: boolean; matchType?: string; matchedEncs?: { familyName: string; montant: number; date: string }[] | null }[],
  periode: string,
): boolean {
  if (!e.reconciledByBank || !e.date?.seconds) return false;
  const d = new Date(e.date.seconds * 1000);
  const mois = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  if (mois === periode) return false; // celles du mois affiché sont resynchronisées
  const detail = encaissementEnDetail(e);
  return !lignes.some((l) => l.matched && l.matchType !== "Ignoré" && (l.matchedEncs || []).some((m) =>
    m.familyName === detail.familyName && Math.abs((m.montant || 0) - detail.montant) < 0.02 && m.date === detail.date));
}

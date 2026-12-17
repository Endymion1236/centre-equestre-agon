/**
 * src/lib/estimation-exercice.ts — résultat estimé de l'exercice en cours
 * (1er juillet → 30 juin), pour le point trimestriel de Nicolas et la
 * prévision MSA (29/11/2026).
 *
 * Ce que l'application connaît, mois par mois :
 *  - le chiffre d'affaires encaissé (caisse, plus le CA repris de Céleris
 *    pour juillet-août 2026), dont on retire la TVA collectée → HT. Encaissé
 *    plutôt que facturé : sur un exercice entier les deux se rejoignent, les
 *    forfaits payés d'avance (produits constatés d'avance, ~40 000 € chaque
 *    30 juin) se compensant d'une année sur l'autre ;
 *  - les dépenses du tableau des opérations (depuis août 2026, avant : le
 *    cabinet), moins la TVA déductible justifiée → presque HT (une TVA non
 *    justifiée reste dans la charge : estimation prudente) ;
 *  - la masse salariale saisie (coût employeur des salariés).
 * Ce qu'elle ne connaît pas vient du dernier bilan : amortissements,
 * intérêts, rémunération et cotisations de l'exploitant, petits produits.
 *
 * Projection des mois à venir : chiffre d'affaires de l'an dernier corrigé
 * de la tendance des mois écoulés (comparés aux mêmes mois de l'an dernier,
 * historique Céleris) ; charges et salaires au rythme des mois écoulés, ou
 * du dernier bilan faute de recul. Tout ce qui est estimé est dit tel.
 *
 * Pur, sans import (tests/unit/estimation-exercice.test.ts).
 */

/** Le dernier bilan, en euros (exercice clos le 30/06/2026, lu le 29/11/2026). */
export interface ReferenceBilan {
  libelle: string;
  ca: number;
  autresProduits: number;
  produitsFinanciers: number;
  /** Achats, charges externes, impôts et taxes : ce que couvre le tableau des opérations. */
  depenses: number;
  /** Coût employeur des salariés (salaires + charges patronales, hors aides). */
  personnelSalaries: number;
  /** Aides à l'emploi reçues (aide à l'apprentissage). */
  aidesEmploi: number;
  remunerationExploitant: number;
  cotisationsExploitant: number;
  amortissements: number;
  chargesFinancieres: number;
  autresCharges: number;
  /** Rémunération de l'exploitant réintégrée au résultat fiscal (ligne WB). */
  remunerationReintegree: number;
  /** Autres réintégrations fiscales (véhicule, chevaux à la retraite, amendes). */
  autresReintegrations: number;
}

export const BILAN_2025_2026: ReferenceBilan = {
  libelle: "Bilan au 30/06/2026",
  ca: 298_084,
  autresProduits: 79,
  produitsFinanciers: 700,
  depenses: 23_084 + 92_135 + 3_242,
  personnelSalaries: 91_150 - 26_410 + (4_182 + 4_458 + 100 + 798 + 1_969 + 73 + 195),
  aidesEmploi: 16_580,
  remunerationExploitant: 26_410,
  cotisationsExploitant: 5_272,
  amortissements: 29_205,
  chargesFinancieres: 3_793,
  autresCharges: 278,
  remunerationReintegree: 24_000,
  autresReintegrations: 2_039 + 2_880 + 180,
};

/** Un mois de l'exercice précédent, d'après le Grand-Livre du cabinet (HT). */
export interface ReferenceMois { mois: string; ca: number; depenses: number; personnel: number }

/**
 * Exercice 2025-2026 mois par mois, tiré du Grand-Livre du cabinet (lu le
 * 29/11/2026) : ventes du journal des ventes (comptes 70, sans les écritures
 * d'inventaire du 30/06 : « CA manquant » 24 929 € et produits constatés
 * d'avance), achats et charges externes, impôts et taxes (60 à 63), personnel
 * (64), sans les extournes d'inventaire. Ventes 274 855 € (+ ajustements
 * = 298 084 € du bilan), charges 117 499 €.
 */
export const GRAND_LIVRE_2025_2026: ReferenceMois[] = [
  { mois: "2025-07", ca: 45759, depenses: 12594, personnel: 10300 },
  { mois: "2025-08", ca: 33954, depenses: 11900, personnel: 10619 },
  { mois: "2025-09", ca: 52351, depenses: 6473, personnel: 2473 },
  { mois: "2025-10", ca: 21522, depenses: 9785, personnel: 5259 },
  { mois: "2025-11", ca: 11054, depenses: 18565, personnel: 10864 },
  { mois: "2025-12", ca: 11527, depenses: 6253, personnel: 2955 },
  { mois: "2026-01", ca: 7027, depenses: 8846, personnel: 5321 },
  { mois: "2026-02", ca: 6055, depenses: 9461, personnel: 1747 },
  { mois: "2026-03", ca: 11115, depenses: 9400, personnel: 3905 },
  { mois: "2026-04", ca: 28417, depenses: 7098, personnel: 5564 },
  { mois: "2026-05", ca: 22013, depenses: 6516, personnel: 4006 },
  { mois: "2026-06", ca: 24061, depenses: 10608, personnel: 27896 },
];

/**
 * Exercice 2024-2025 mois par mois, même lecture du Grand-Livre (clos au
 * 30/06/2025, ventes 272 059 € au journal des ventes + 43 888 € de produits
 * constatés d'avance repris = 277 162,63 € du bilan 2025, vérifié au centime ;
 * aucune écriture « CA manquant » cette année-là).
 */
export const GRAND_LIVRE_2024_2025: ReferenceMois[] = [
  { mois: "2024-07", ca: 53697, depenses: 12499, personnel: 9750 },
  { mois: "2024-08", ca: 38143, depenses: 13788, personnel: 14512 },
  { mois: "2024-09", ca: 36371, depenses: 15925, personnel: 7858 },
  { mois: "2024-10", ca: 27080, depenses: 11126, personnel: 5248 },
  { mois: "2024-11", ca: 4585, depenses: 7820, personnel: 5493 },
  { mois: "2024-12", ca: 4072, depenses: 8593, personnel: 2738 },
  { mois: "2025-01", ca: 6670, depenses: 17207, personnel: 13102 },
  { mois: "2025-02", ca: 10496, depenses: 11500, personnel: 4193 },
  { mois: "2025-03", ca: 13788, depenses: 10746, personnel: 2539 },
  { mois: "2025-04", ca: 32596, depenses: 9494, personnel: 3772 },
  { mois: "2025-05", ca: 22596, depenses: 12567, personnel: 4501 },
  { mois: "2025-06", ca: 21967, depenses: 16091, personnel: 29339 },
];

/**
 * Forfaits annuels : Céleris les facturait en une fois en septembre-octobre
 * (compte 70619900 « Droit d'accès installations » : 41 718 € en septembre
 * 2025), alors que l'application compte l'argent à chaque prélèvement
 * mensuel. Septembre 2025 affichait 52 351 € de ventes face aux 13 429 €
 * encaissés en septembre 2026 (« −74 % ») sans qu'aucune vente n'ait
 * manqué (Nicolas, 29/11/2026). Pour comparer ce qui est comparable, la
 * part « forfaits » de septembre-octobre — ce qui dépasse le niveau
 * habituel du compte, sa médiane de novembre à juin — est étalée sur les
 * dix mois de la saison, de septembre à juin.
 */
export const FORFAITS_ANNUELS = {
  "2025-2026": { septembre: 41_718, octobre: 12_934, niveauHabituel: 2_300 },
  "2024-2025": { septembre: 20_926, octobre: 17_964, niveauHabituel: 6_210 },
} as const;

/** Étale la part forfaits de septembre-octobre sur septembre → juin (mois 3 à 12 de l'exercice). */
export function etalerForfaits(mois: ReferenceMois[], f: { septembre: number; octobre: number; niveauHabituel: number }): ReferenceMois[] {
  const part = Math.max(0, f.septembre - f.niveauHabituel) + Math.max(0, f.octobre - f.niveauHabituel);
  const parMois = part / 10;
  return mois.map((m, i) => {
    const mm = m.mois.slice(5, 7);
    const retire = mm === "09" ? Math.max(0, f.septembre - f.niveauHabituel) : mm === "10" ? Math.max(0, f.octobre - f.niveauHabituel) : 0;
    const ajoute = i >= 2 ? parMois : 0;
    return { ...m, ca: Math.round(m.ca - retire + ajoute) };
  });
}

/** Chaque exercice, forfaits annuels étalés : c'est la référence des comparaisons. */
export const REFERENCE_MENSUELLE_2025_2026 = etalerForfaits(GRAND_LIVRE_2025_2026, FORFAITS_ANNUELS["2025-2026"]);
export const REFERENCE_MENSUELLE_2024_2025 = etalerForfaits(GRAND_LIVRE_2024_2025, FORFAITS_ANNUELS["2024-2025"]);

/**
 * L'été de chaque exercice : stages payés d'avance et comptés en produits
 * constatés d'avance au 30 juin, repris en juillet (écriture « PRESTA ÉTÉ »
 * du cabinet), et « CA manquant » passé en fin d'exercice. Pour juger si un
 * écart vient de ce décalage d'un exercice à l'autre.
 */
export const ETES_PRECEDENTS = [
  { exercice: "2024-2025", pcaReprisEnJuillet: 43_888, pcaConstateAuJuin: 39_535, caManquantFinExercice: 0 },
  { exercice: "2025-2026", pcaReprisEnJuillet: 39_535, pcaConstateAuJuin: 40_442, caManquantFinExercice: 28_581 },
] as const;

/**
 * Charges déjà connues pour l'exercice suivant, d'après les tableaux du
 * bilan 2025-2026 : « Simul. des amorts sur 6 ans » (colonne 2027 :
 * 23 374,99 € contre 29 205,38 €, des biens finissent d'être amortis) et
 * « Simulation des charges 5 ans » (intérêts des emprunts, colonne 06/2027 :
 * 3 097,45 €). Les achats immobilisés de l'exercice en cours n'y sont pas.
 */
export const PREVISIONS_2026_2027 = { libelle: "tableaux d'amortissement du bilan 2025-2026", amortissements: 23_375, interets: 3_097 };

export interface MoisApplication {
  mois: string;
  /** Encaissé TTC (caisse + CA repris de Céleris). */
  encaisseTTC: number;
  tvaCollectee: number;
  depensesTTC: number;
  tvaDeductible: number;
  /** Coût employeur saisi dans la Masse salariale (0 = non saisi). */
  masse: number;
}

export interface EntreesEstimation {
  /** « 2026-2027 ». */
  exercice: string;
  /** Dernier mois terminé (AAAA-MM) : les suivants sont estimés. */
  dernierMoisClos: string;
  donnees: MoisApplication[];
  /** Encaissé TTC des mois de l'exercice précédent (historique Céleris). */
  encaisseN1: { mois: string; encaisseTTC: number }[];
  reference: ReferenceBilan;
  /** Premier mois où les dépenses sont tenues dans l'application. */
  depensesDepuis: string;
  /** Cotisations MSA de l'exploitant sur l'exercice (prévision MSA) ; à défaut celles du bilan. */
  cotisationsExploitant?: number;
  /** Aides à l'emploi attendues sur l'exercice (0 par défaut : prudent). */
  aidesEmploi?: number;
  /** L'exercice précédent mois par mois (Grand-Livre) : prime sur `encaisseN1` quand il couvre les mêmes mois. */
  referenceMensuelle?: ReferenceMois[];
  /** L'exercice d'il y a deux ans, mois par mois : affiché en comparaison seulement. */
  referenceMensuelleN2?: ReferenceMois[];
  /** Amortissements et intérêts prévus pour CET exercice (sinon ceux du dernier bilan). */
  previsions?: { libelle: string; amortissements: number; interets: number };
  /**
   * Stages d'été payés d'avance (produits constatés d'avance), comme le
   * cabinet : repris en juillet (constatés au 30 juin précédent) et retirés au
   * 30 juin de cet exercice. Sans estimation fournie : les reprises × la
   * tendance des ventes. Demande du 17/12/2026 (« ça prend en compte les
   * avances d'avril à juin ? »).
   */
  avancesEte?: { reprisesEnJuillet: number; estimeesFinExercice?: number };
}

export type Statut = "realise" | "estime";
/** Les mêmes chiffres, un an plus tôt (Grand-Livre), pour le comparatif. */
export interface ChiffresN1 { ca: number; depenses: number; personnel: number; solde: number }
export interface MoisEstime { mois: string; ca: number; depenses: number; personnel: number; statutCa: Statut; statutDepenses: Statut; statutPersonnel: Statut; n1?: ChiffresN1; n2?: ChiffresN1 }
export interface Trimestre { numero: 1 | 2 | 3 | 4; libelle: string; mois: string[]; ca: number; depenses: number; personnel: number; solde: number; realise: boolean; partiel: boolean; n1?: ChiffresN1; n2?: ChiffresN1 }

const r0 = (n: number) => Math.round(n);
const MOIS_EXERCICE = ["07", "08", "09", "10", "11", "12", "01", "02", "03", "04", "05", "06"];

export function moisDeLExercice(exercice: string): string[] {
  const [debut, fin] = exercice.split("-").map(Number);
  return MOIS_EXERCICE.map((mm) => `${Number(mm) >= 7 ? debut : fin}-${mm}`);
}

/** Même mois, un an plus tôt. */
const moisN1 = (mois: string) => `${Number(mois.slice(0, 4)) - 1}${mois.slice(4)}`;

export function estimerExercice(e: EntreesEstimation) {
  const ref = e.reference;
  const tous = moisDeLExercice(e.exercice);
  const parMois = new Map(e.donnees.map((d) => [d.mois, d]));
  const ecoules = tous.filter((m) => m <= e.dernierMoisClos);
  const avenir = tous.filter((m) => m > e.dernierMoisClos);
  const avertissements: string[] = [];

  // ── Chiffre d'affaires ────────────────────────────────────────────────
  const caHT = (m: string) => { const d = parMois.get(m); return d ? d.encaisseTTC - d.tvaCollectee : 0; };
  const caRealise = ecoules.reduce((s, m) => s + caHT(m), 0);
  // Exercice précédent mois par mois (Grand-Livre) : ventes et dépenses HT des mêmes mois.
  const refN1 = new Map((e.referenceMensuelle ?? []).map((x) => [x.mois, x]));
  const refN2 = new Map((e.referenceMensuelleN2 ?? []).map((x) => [x.mois, x]));
  const moisN2 = (m: string) => `${Number(m.slice(0, 4)) - 2}${m.slice(4)}`;
  const avecReference = ecoules.some((m) => refN1.has(moisN1(m))) && avenir.every((m) => refN1.has(moisN1(m)));
  // Tendance : encaissé TTC des mois écoulés face aux mêmes mois de l'an dernier.
  const n1 = new Map(e.encaisseN1.map((x) => [x.mois, x.encaisseTTC]));
  const comparables = ecoules.filter((m) => (n1.get(moisN1(m)) ?? 0) > 0 && parMois.has(m));
  const comparablesRef = ecoules.filter((m) => (refN1.get(moisN1(m))?.ca ?? 0) > 0 && parMois.has(m));
  const tendance = avecReference && comparablesRef.length
    ? comparablesRef.reduce((s, m) => s + caHT(m), 0) / comparablesRef.reduce((s, m) => s + refN1.get(moisN1(m))!.ca, 0)
    : comparables.length
    ? comparables.reduce((s, m) => s + parMois.get(m)!.encaisseTTC, 0) / comparables.reduce((s, m) => s + n1.get(moisN1(m))!, 0)
    : null;
  if (tendance === null) avertissements.push("Pas de comparaison avec l'an dernier (Grand-Livre ou historique Céleris des mêmes mois) : le chiffre d'affaires de l'exercice est supposé égal à celui du dernier bilan.");
  // Avec le Grand-Livre : chaque mois à venir = le même mois de l'an dernier × la tendance.
  const caAVenir = avecReference
    ? avenir.reduce((s, m) => s + refN1.get(moisN1(m))!.ca * (tendance ?? 1), 0)
    : Math.max(0, ref.ca * (tendance ?? 1) - caRealise);
  const caAnnuel = avecReference ? caRealise + caAVenir : ref.ca * (tendance ?? 1);
  // Répartition des mois à venir : comme l'an dernier si on le sait, sinon à parts égales.
  const poidsN1 = avenir.map((m) => refN1.get(moisN1(m))?.ca ?? n1.get(moisN1(m)) ?? 0);
  const totalPoids = poidsN1.reduce((s, x) => s + x, 0);
  const caMoisAVenir = (i: number) => (totalPoids > 0 ? (caAVenir * poidsN1[i]) / totalPoids : caAVenir / Math.max(1, avenir.length));

  // ── Dépenses ──────────────────────────────────────────────────────────
  const depensesConnues = (m: string) => m >= e.depensesDepuis && parMois.has(m);
  const depensesHT = (m: string) => { const d = parMois.get(m)!; return Math.max(0, d.depensesTTC - d.tvaDeductible); };
  const moisDepReels = ecoules.filter(depensesConnues);
  const rythmeDepenses = moisDepReels.length >= 3 ? moisDepReels.reduce((s, m) => s + depensesHT(m), 0) / moisDepReels.length : ref.depenses / 12;
  // Avec le Grand-Livre : dépenses du même mois de l'an dernier (achats de foin, assurances…), corrigées de l'écart constaté.
  const refDep = (m: string) => refN1.get(moisN1(m))?.depenses ?? ref.depenses / 12;
  const ratioDepenses = avecReference && moisDepReels.length >= 3
    ? moisDepReels.reduce((s, m) => s + depensesHT(m), 0) / Math.max(1, moisDepReels.reduce((s, m) => s + refDep(m), 0))
    : 1;
  const depenseAVenir = (m: string) => (avecReference ? refDep(m) * ratioDepenses : rythmeDepenses);
  const depenseNonTenue = (m: string) => (avecReference ? refDep(m) : ref.depenses / 12);
  if (ecoules.some((m) => !depensesConnues(m))) avertissements.push(`Dépenses des mois tenus par le cabinet (avant ${e.depensesDepuis.split("-").reverse().join("/")}) : ${avecReference ? "celles du même mois de l'an dernier (Grand-Livre)" : "au rythme du dernier bilan"}.`);

  // ── Salaires ──────────────────────────────────────────────────────────
  const moisMasse = ecoules.filter((m) => (parMois.get(m)?.masse ?? 0) > 0);
  const rythmeMasse = moisMasse.length >= 3 ? moisMasse.reduce((s, m) => s + parMois.get(m)!.masse, 0) / moisMasse.length : ref.personnelSalaries / 12;
  if (moisMasse.length < ecoules.length) avertissements.push("Masse salariale non saisie pour certains mois écoulés : au rythme du dernier bilan pour ceux-là.");

  const mois: MoisEstime[] = tous.map((m) => {
    const passe = m <= e.dernierMoisClos;
    const iAvenir = avenir.indexOf(m);
    const masse = parMois.get(m)?.masse ?? 0;
    return {
      mois: m,
      ca: r0(passe ? caHT(m) : caMoisAVenir(iAvenir)),
      depenses: r0(passe && depensesConnues(m) ? depensesHT(m) : passe ? depenseNonTenue(m) : depenseAVenir(m)),
      personnel: r0(passe && masse > 0 ? masse : passe ? ref.personnelSalaries / 12 : rythmeMasse),
      statutCa: (passe ? "realise" : "estime") as Statut,
      statutDepenses: (passe && depensesConnues(m) ? "realise" : "estime") as Statut,
      statutPersonnel: (passe && masse > 0 ? "realise" : "estime") as Statut,
      ...(refN1.has(moisN1(m)) ? { n1: chiffresN1([refN1.get(moisN1(m))!]) } : {}),
      ...(refN2.has(moisN2(m)) ? { n2: chiffresN1([refN2.get(moisN2(m))!]) } : {}),
    };
  });

  function chiffresN1(liste: ReferenceMois[]): ChiffresN1 {
    const ca = liste.reduce((s, x) => s + x.ca, 0), depenses = liste.reduce((s, x) => s + x.depenses, 0), personnel = liste.reduce((s, x) => s + x.personnel, 0);
    return { ca, depenses, personnel, solde: ca - depenses - personnel };
  }
  const libellesT = ["juillet à septembre", "octobre à décembre", "janvier à mars", "avril à juin"];
  const trimestres: Trimestre[] = [0, 1, 2, 3].map((t) => {
    const ms = mois.slice(t * 3, t * 3 + 3);
    const ca = ms.reduce((s, x) => s + x.ca, 0), depenses = ms.reduce((s, x) => s + x.depenses, 0), personnel = ms.reduce((s, x) => s + x.personnel, 0);
    const reels = ms.filter((x) => x.statutCa === "realise").length;
    const refs = ms.map((x) => refN1.get(moisN1(x.mois))).filter((x): x is ReferenceMois => !!x);
    const refs2 = ms.map((x) => refN2.get(moisN2(x.mois))).filter((x): x is ReferenceMois => !!x);
    return { numero: (t + 1) as Trimestre["numero"], libelle: libellesT[t], mois: ms.map((x) => x.mois), ca, depenses, personnel, solde: ca - depenses - personnel, realise: reels === 3, partiel: reels > 0 && reels < 3,
      ...(refs.length === ms.length ? { n1: chiffresN1(refs) } : {}),
      ...(refs2.length === ms.length ? { n2: chiffresN1(refs2) } : {}) };
  });

  // ── Compte de résultat estimé ─────────────────────────────────────────
  const somme = (k: "ca" | "depenses" | "personnel") => mois.reduce((s, x) => s + x[k], 0);
  const cotisations = e.cotisationsExploitant ?? ref.cotisationsExploitant;
  const avances = e.avancesEte && e.avancesEte.reprisesEnJuillet > 0 ? (() => {
    const reprises = r0(e.avancesEte!.reprisesEnJuillet);
    const saisie = e.avancesEte!.estimeesFinExercice;
    const finExercice = r0(saisie !== undefined && Number.isFinite(saisie) && saisie >= 0 ? saisie : reprises * (tendance ?? 1));
    return { reprises, finExercice, saisie: saisie !== undefined && Number.isFinite(saisie) && saisie >= 0, net: reprises - finExercice };
  })() : null;
  const aides = e.aidesEmploi ?? 0;
  const lignes = [
    { libelle: "Chiffre d'affaires HT", montant: somme("ca") },
    ...(avances ? [{ libelle: "Avances de l'été : reprises en juillet − estimées au 30 juin", montant: avances.net, source: "produits constatés d'avance" }] : []),
    { libelle: "Autres produits et produits financiers", montant: ref.autresProduits + ref.produitsFinanciers, source: "bilan" },
    { libelle: "Aides à l'emploi (apprentissage)", montant: aides, source: "saisie" },
    { libelle: "Achats, charges externes, impôts et taxes", montant: -somme("depenses") },
    { libelle: "Salaires et charges des salariés", montant: -somme("personnel") },
    { libelle: "Rémunération de l'exploitant", montant: -ref.remunerationExploitant, source: "bilan" },
    { libelle: "Cotisations MSA de l'exploitant", montant: -cotisations, source: e.cotisationsExploitant !== undefined ? "prévision MSA" : "bilan" },
    { libelle: "Amortissements", montant: -(e.previsions?.amortissements ?? ref.amortissements), source: e.previsions ? "tableau d'amortissement" : "bilan" },
    { libelle: "Intérêts d'emprunts et autres charges", montant: -((e.previsions?.interets ?? ref.chargesFinancieres) + ref.autresCharges), source: e.previsions ? "échéanciers des emprunts" : "bilan" },
  ].map((l) => ({ ...l, montant: r0(l.montant) }));
  const resultatComptable = lignes.reduce((s, l) => s + l.montant, 0);
  const resultatFiscal = resultatComptable + ref.remunerationReintegree + ref.autresReintegrations;
  const partRealisee = ecoules.length / 12;

  return { mois, trimestres, tendance: tendance === null ? null : Math.round(tendance * 1000) / 1000, source: avecReference ? "grand-livre" as const : tendance !== null ? "celeris" as const : null,
    ratioDepenses: Math.round(ratioDepenses * 1000) / 1000, caRealise: r0(caRealise), caAnnuel: r0(caAnnuel),
    lignes, resultatComptable, resultatFiscal: r0(resultatFiscal), partRealisee, avertissements,
    avancesEte: avances };
}

/**
 * src/lib/projet-trois-ans.ts — projet du club sur trois exercices.
 *
 * Demande de Nicolas (30/11/2026) : « à terme, employer 2 salariés à plein
 * temps, connaître ma capacité à investir, ne pas payer trop d'impôt et de
 * charges sociales », à partir des indicateurs déjà dans l'application.
 *
 * Point de départ : le bilan au 30/06/2026 (lib/estimation-exercice) et le
 * tableau des emprunts du cabinet. Nicolas règle les hypothèses (chiffre
 * d'affaires, embauches, investissements, épargne de précaution) ; le calcul
 * rend, exercice par exercice (clos au 30 juin) :
 *   - le résultat, l'argent dégagé (CAF), les remboursements d'emprunts, ce
 *     qui reste pour investir et la trésorerie de fin d'exercice ;
 *   - impôt et cotisations dans deux régimes : l'EARL à l'impôt sur le
 *     revenu (aujourd'hui) et, pour comparaison, à l'impôt sur les sociétés.
 *
 * Tout est estimé (≈) : coût d'un salarié d'après la réduction générale de
 * cotisations 2026, impôt sur le revenu au barème sans réductions ni crédits,
 * MSA au barème 2026 de lib/prevision-msa, calculée sur le revenu de
 * l'exercice même (en réalité appelée l'année suivante). Les choix se
 * valident avec le cabinet ; l'écran sert à les préparer.
 *
 * Pur, sans autre import que lib/prevision-msa (tests/unit/projet-trois-ans.test.ts).
 */
import { assietteMsa, cotisationsMsa } from "./prevision-msa";

// ── Salariés ──────────────────────────────────────────────────────────────

/** SMIC horaire brut 2026 (bordereau MSA) et durée légale mensuelle. */
export const SMIC_HORAIRE = 12.02;
export const HEURES_MOIS = 151.67;
export const SMIC_MENSUEL = Math.round(SMIC_HORAIRE * HEURES_MOIS * 100) / 100;
/** Part salariale des cotisations d'un salarié agricole (≈) : net = brut × 0,79. */
const NET_SUR_BRUT = 0.79;
/** Cotisations patronales avant réduction générale (≈ régime agricole). */
const TAUX_PATRONAL_PLEIN = 0.32;
/** Ce qui reste dû même au SMIC (≈ : retraite complémentaire non couverte, prévoyance). */
const TAUX_PATRONAL_PLANCHER = 0.05;
/** Part employeur de la mutuelle obligatoire (≈ par mois, temps plein). */
const MUTUELLE_EMPLOYEUR = 25;

/**
 * Réduction générale dégressive 2026 (moins de 50 salariés) : coefficient
 * Tmin + Tdelta × [½ × (3 × SMIC / rémunération − 1)]^1,75 entre 1 et 3 SMIC.
 */
export function coefficientReductionGenerale(brutMensuel: number, quotite = 1): number {
  const smic = SMIC_MENSUEL * quotite;
  if (brutMensuel <= 0 || brutMensuel >= 3 * smic) return 0;
  const x = Math.max(0, Math.min(1, 0.5 * ((3 * smic) / Math.max(brutMensuel, smic) - 1)));
  return 0.02 + 0.3781 * Math.pow(x, 1.75);
}

/** Coût d'un salarié pour l'employeur, d'après le net mensuel voulu (≈). */
export function coutSalarie(netMensuel: number, quotite = 1) {
  const brutMensuel = Math.round((netMensuel / NET_SUR_BRUT) * 100) / 100;
  const taux = Math.max(TAUX_PATRONAL_PLANCHER, TAUX_PATRONAL_PLEIN - coefficientReductionGenerale(brutMensuel, quotite));
  const coutMensuel = Math.round(brutMensuel * (1 + taux) + MUTUELLE_EMPLOYEUR * quotite);
  return { brutMensuel, tauxCharges: Math.round(taux * 1000) / 1000, coutMensuel, coutAnnuel: coutMensuel * 12, auSmic: brutMensuel <= SMIC_MENSUEL * quotite * 1.001 };
}

// ── Emprunts ─────────────────────────────────────────────────────────────

export interface EmpruntExistant { nom: string; capitalRestant: number; fin: string }

/** Tableau des emprunts du bilan au 30/06/2026 (capital restant, dernière échéance). */
export const EMPRUNTS_30_06_2026: EmpruntExistant[] = [
  { nom: "2429090 (7 000 €)", capitalRestant: 1_567.40, fin: "2027-07" },
  { nom: "3323179 (1 827 €)", capitalRestant: 777.56, fin: "2027-04" },
  { nom: "2113548 (15 000 €)", capitalRestant: 1_032.86, fin: "2026-10" },
  { nom: "2493220 (7 000 €)", capitalRestant: 1_822.65, fin: "2027-09" },
  { nom: "2727939 (34 500 €)", capitalRestant: 20_454.22, fin: "2030-05" },
  { nom: "2932104 (7 900 €)", capitalRestant: 6_291.07, fin: "2033-12" },
  { nom: "29000257 (50 001 €)", capitalRestant: 39_691.57, fin: "2033-12" },
  { nom: "3232830 (5 200 €)", capitalRestant: 2_384.35, fin: "2027-10" },
  { nom: "790945 (10 000 €)", capitalRestant: 843.92, fin: "2026-11" },
  { nom: "3551300 (6 000 €)", capitalRestant: 5_110.95, fin: "2028-12" },
];

/** Mois (AAAA-MM) écoulés de `de` à `a` inclus. */
const nbMois = (de: string, a: string) => (+a.slice(0, 4) - +de.slice(0, 4)) * 12 + (+a.slice(5, 7) - +de.slice(5, 7)) + 1;
/** Mois de l'exercice clos le 30 juin `annee` : juillet annee-1 → juin annee. */
export function moisDeLExercice(annee: number): string[] {
  return Array.from({ length: 12 }, (_, i) => { const m = 7 + i; return m <= 12 ? `${annee - 1}-${String(m).padStart(2, "0")}` : `${annee}-${String(m - 12).padStart(2, "0")}`; });
}

/** Capital remboursé sur un exercice (amortissement linéaire mensuel jusqu'à la dernière échéance, ≈). */
export function capitalExistantSurExercice(emprunts: EmpruntExistant[], annee: number, depuis = "2026-07"): number {
  let total = 0;
  for (const e of emprunts) {
    const reste = nbMois(depuis, e.fin);
    if (reste <= 0) continue;
    const parMois = e.capitalRestant / reste;
    total += moisDeLExercice(annee).filter((m) => m >= depuis && m <= e.fin).length * parMois;
  }
  return Math.round(total);
}

/** Capital restant dû au début d'un exercice (≈). */
export function capitalRestantDebut(emprunts: EmpruntExistant[], annee: number, depuis = "2026-07"): number {
  let total = 0;
  for (let a = 2027; a < annee; a++) total += capitalExistantSurExercice(emprunts, a, depuis);
  return Math.max(0, Math.round(emprunts.reduce((s, e) => s + e.capitalRestant, 0) - total));
}

/** Échéance constante d'un emprunt (mensuelle). */
export function mensualite(montant: number, tauxAnnuel: number, dureeAnnees: number): number {
  const n = Math.max(1, Math.round(dureeAnnees * 12));
  const t = tauxAnnuel / 100 / 12;
  return t === 0 ? montant / n : (montant * t) / (1 - Math.pow(1 + t, -n));
}

/** Intérêts et capital d'un nouvel emprunt sur un exercice. */
export function nouvelEmpruntSurExercice(montant: number, tauxAnnuel: number, dureeAnnees: number, debut: string, annee: number) {
  const n = Math.max(1, Math.round(dureeAnnees * 12));
  const m = mensualite(montant, tauxAnnuel, dureeAnnees);
  const t = tauxAnnuel / 100 / 12;
  let reste = montant, interets = 0, capital = 0;
  const mois = new Set(moisDeLExercice(annee));
  for (let k = 0; k < n; k++) {
    const i = reste * t, c = m - i;
    const y = +debut.slice(0, 4), mm = +debut.slice(5, 7) + k;
    const cle = `${y + Math.floor((mm - 1) / 12)}-${String(((mm - 1) % 12) + 1).padStart(2, "0")}`;
    if (mois.has(cle)) { interets += i; capital += c; }
    reste -= c;
  }
  return { interets: Math.round(interets), capital: Math.round(capital), mensualite: Math.round(m) };
}

// ── Impôts ───────────────────────────────────────────────────────────────

/** Barème de l'impôt sur le revenu (revenus 2025), quotient familial plafonné, décote (≈). */
export function impotSurLeRevenu(revenuImposable: number, parts: number): number {
  const R = Math.max(0, revenuImposable);
  const brut = (p: number) => {
    const q = R / p;
    const tranches: [number, number][] = [[11_497, 0], [29_315, 0.11], [83_823, 0.3], [180_294, 0.41], [Infinity, 0.45]];
    let impot = 0, bas = 0;
    for (const [haut, taux] of tranches) { if (q > bas) impot += (Math.min(q, haut) - bas) * taux; bas = haut; }
    return impot * p;
  };
  const p = Math.max(1, parts);
  const avecParts = brut(p);
  const plafonne = Math.max(avecParts, brut(1) - 1_791 * (p - 1) * 2);
  const decote = plafonne < 1_982 ? Math.max(0, 897 - 0.4525 * plafonne) : 0;
  return Math.max(0, Math.round(plafonne - decote));
}

/** Impôt sur les sociétés : 15 % jusqu'à 42 500 €, 25 % au-delà. */
export function impotSurLesSocietes(benefice: number): number {
  if (benefice <= 0) return 0;
  return Math.round(Math.min(benefice, 42_500) * 0.15 + Math.max(0, benefice - 42_500) * 0.25);
}

// ── Hypothèses ───────────────────────────────────────────────────────────

/**
 * Dépenses de fonctionnement, poste par poste, d'après le compte de résultat
 * détaillé du bilan au 30/06/2026 (comptes 60 à 63). La CSG déductible de
 * l'exploitant (63781000, 2 231 €) n'y est pas : elle fait partie de ses
 * cotisations MSA, calculées à part. Total : 116 229,89 €.
 * `hausse` : évolution propre au poste (% par an) ; null = hausse générale.
 */
export interface PosteDepense { id: string; libelle: string; montant: number; hausse: number | null; comptes?: string }

export const POSTES_DEPENSES_2026: PosteDepense[] = [
  { id: "aliments", libelle: "Aliments, foin, paille, litière", montant: 18_149.87, hausse: null, comptes: "6014, 60314 (stock)" },
  { id: "veterinaire", libelle: "Vétérinaire et produits de soin", montant: 3_118.33, hausse: null, comptes: "60150, 62250" },
  { id: "marechal", libelle: "Maréchalerie, travail des chevaux", montant: 5_165.37, hausse: null, comptes: "60544, 60560" },
  { id: "carburant", libelle: "Carburant", montant: 3_708.18, hausse: null, comptes: "60640" },
  { id: "eau-electricite", libelle: "Eau et électricité", montant: 8_356.30, hausse: null, comptes: "60610, 60630" },
  { id: "equipement", libelle: "Petit équipement, sellerie, fournitures", montant: 13_639.75, hausse: null, comptes: "60660, 60662" },
  { id: "prestations", libelle: "Prestations extérieures", montant: 1_938.39, hausse: null, comptes: "60511, 60580" },
  { id: "loyers", libelle: "Loyer, véhicule, locations (TPE, imprimante, animaux)", montant: 17_878.99, hausse: null, comptes: "613" },
  { id: "entretien", libelle: "Entretien et réparations (matériel, véhicules, logiciels)", montant: 18_537.58, hausse: null, comptes: "615" },
  { id: "assurances", libelle: "Assurances", montant: 9_037.66, hausse: null, comptes: "616" },
  { id: "formation", libelle: "Formations, documentation, colloques", montant: 2_162.15, hausse: null, comptes: "618" },
  { id: "honoraires", libelle: "Comptable, juridique, GHN", montant: 5_267.02, hausse: null, comptes: "6226, 6227" },
  { id: "publicite", libelle: "Publicité et annonces", montant: 1_315.00, hausse: null, comptes: "623" },
  { id: "deplacements", libelle: "Déplacements, réceptions, transports", montant: 2_551.87, hausse: null, comptes: "624, 625" },
  { id: "telecom", libelle: "Téléphone, internet, poste", montant: 958.95, hausse: null, comptes: "626" },
  { id: "banque", libelle: "Banque et commissions CB", montant: 2_246.94, hausse: null, comptes: "627" },
  { id: "cotisations", libelle: "Cotisations (chevaux, professionnelles)", montant: 1_186.57, hausse: null, comptes: "628" },
  { id: "impots", libelle: "Impôts et taxes (hors CSG de l'exploitant)", montant: 1_010.97, hausse: null, comptes: "63" },
];

export interface Embauche { id: string; poste: string; netMensuel: number; quotite: number; debut: string; economieOccasionnels: number }
export interface Investissement {
  id: string; libelle: string; montant: number; date: string; dureeAmortissement: number;
  financement: "comptant" | "emprunt"; tauxEmprunt: number; dureeEmprunt: number;
  /** Achat déjà fait, lu dans Dépenses (lib/projet-immobilisations) : jamais enregistré avec les hypothèses. */
  source?: "depenses";
  compte?: string;
}

export interface HypothesesProjet {
  /** Exercices projetés : années de clôture (30 juin). */
  annees: number[];
  /** Chiffre d'affaires HT du premier exercice projeté. */
  caBase: number;
  croissanceCa: number;
  /** Dépenses de fonctionnement du premier exercice, poste par poste (hors personnel). */
  postesDepenses: PosteDepense[];
  hausseCharges: number;
  /** Coût des salariés actuels (salaires et charges), premier exercice. */
  personnelActuel: number;
  aideMontant: number;
  /** Dernier exercice (année de clôture) où l'aide à l'apprentissage est perçue. */
  aideJusquA: number;
  remunerationExploitant: number;
  autresProduits: number;
  autresCharges: number;
  /** Réintégrations et déductions fiscales nettes, hors rémunération (bilan 2026 : +5 099 − 4 917). */
  reintegrationsNettes: number;
  amortissementsExistants: number[];
  interetsExistantsPremier: number;
  /** Épargne de précaution déduite par exercice (impôt sur le revenu seulement). */
  epargnePrecaution: number[];
  partsFiscales: number;
  autresRevenusFoyer: number;
  tresorerieDebut: number;
  tresorerieMinimum: number;
  /**
   * Investissement courant (poneys, matériel) payé chaque exercice, hors
   * investissements listés ; amorti sur `dureeRenouvellement` ans à partir du
   * milieu de l'exercice (bilan 2026 : 19 802 € d'acquisitions).
   */
  renouvellementCourant: number;
  dureeRenouvellement: number;
  /**
   * Ce que Nicolas veut pour vivre, par an, après impôt sur le revenu. Les
   * retraits se calculent alors : ce revenu + l'impôt du foyer − la
   * rémunération déjà comptée. 0 = retraits saisis à la main ci-dessous.
   */
  revenuPourVivre: number;
  /** Retraits du compte courant d'associé en plus de la rémunération (bilan 2026 : 17 033 €), si revenuPourVivre = 0. */
  retraitsPersonnels: number;
  embauches: Embauche[];
  investissements: Investissement[];
  /** Cockpit : le premier exercice part du réel de l'année en cours (lib/cockpit-exercice). */
  alimenterAnneeEnCours: boolean;
}

export const HYPOTHESES_DEFAUT: HypothesesProjet = {
  annees: [2027, 2028, 2029],
  caBase: 298_084,
  croissanceCa: 0,
  postesDepenses: POSTES_DEPENSES_2026,
  hausseCharges: 2,
  // Occasionnels et extras ; les salariés en poste sont dans `embauches`
  // (arrivés avant juillet 2026). Plus d'apprenti depuis l'automne 2026.
  personnelActuel: 22_000,
  aideMontant: 0,
  aideJusquA: 2026,
  remunerationExploitant: 24_000,
  autresProduits: 779,
  autresCharges: 278,
  reintegrationsNettes: 182,
  // 2026-2027 : tableau du cabinet ; ensuite, recalculés sur la liste des
  // immobilisations du bilan (132 biens, linéaire au prorata : 28 446 € pour
  // 2025-2026 contre 29 205 € au bilan).
  amortissementsExistants: [23_375, 17_286, 8_027],
  interetsExistantsPremier: 3_097,
  epargnePrecaution: [0, 0, 0],
  partsFiscales: 2,
  autresRevenusFoyer: 0,
  tresorerieDebut: 68_096,
  tresorerieMinimum: 20_000,
  renouvellementCourant: 7_000,
  dureeRenouvellement: 5,
  revenuPourVivre: 36_000,
  retraitsPersonnels: 0,
  embauches: [
    { id: "monitrice", poste: "Monitrice (en poste)", netMensuel: 1_800, quotite: 1, debut: "2020-01", economieOccasionnels: 0 },
    { id: "salarie-25h", poste: "Salariée 25 h (en poste)", netMensuel: 1_030, quotite: 0.71, debut: "2020-01", economieOccasionnels: 0 },
  ],
  investissements: [],
  alimenterAnneeEnCours: true,
};

const nombre = (v: unknown, defaut: number, min = -1e8, max = 1e8) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : defaut; };
const mois = (v: unknown, defaut: string) => (typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : defaut);
const texte = (v: unknown, n = 80) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const trois = (v: unknown, defaut: number[]) => [0, 1, 2].map((i) => nombre(Array.isArray(v) ? v[i] : undefined, defaut[i], 0, 1e7));

/**
 * Postes relus. Ancien enregistrement (un seul total `depensesBase`, avant le
 * 30/11/2026) : les postes du bilan, ramenés à ce total au prorata.
 */
function lirePostes(v: unknown, ancienTotal: unknown): PosteDepense[] {
  if (Array.isArray(v) && v.length) return v.slice(0, 40).map((x: any, i: number) => ({
    id: texte(x?.id, 40) || `p${i + 1}`, libelle: texte(x?.libelle) || "Dépense",
    montant: nombre(x?.montant, 0, 0, 1e7),
    hausse: x?.hausse === null || x?.hausse === undefined || x?.hausse === "" ? null : nombre(x.hausse, 0, -50, 100),
    ...(texte(x?.comptes) ? { comptes: texte(x.comptes) } : {}),
  }));
  const base = POSTES_DEPENSES_2026.map((p) => ({ ...p }));
  const total = Number(ancienTotal);
  if (!Number.isFinite(total) || total <= 0) return base;
  const somme = base.reduce((s, p) => s + p.montant, 0);
  return base.map((p) => ({ ...p, montant: Math.round((p.montant * total) / somme * 100) / 100 }));
}

/** Total des dépenses de fonctionnement d'un exercice (rang i à partir de 0). */
export function depensesDeLExercice(postes: PosteDepense[], hausseGenerale: number, i: number) {
  const detail = postes.map((p) => ({ id: p.id, libelle: p.libelle, montant: Math.round(p.montant * Math.pow(1 + (p.hausse ?? hausseGenerale) / 100, i)) }));
  return { detail, total: detail.reduce((s, p) => s + p.montant, 0) };
}

/** Hypothèses relues (document Firestore ou formulaire) : bornées, complétées par défaut. */
export function lireHypotheses(v: any): HypothesesProjet {
  const d = HYPOTHESES_DEFAUT;
  if (!v || typeof v !== "object") return { ...d, postesDepenses: d.postesDepenses.map((p) => ({ ...p })), embauches: d.embauches.map((e) => ({ ...e })), investissements: [] };
  return {
    annees: d.annees,
    caBase: nombre(v.caBase, d.caBase, 0), croissanceCa: nombre(v.croissanceCa, d.croissanceCa, -50, 100),
    postesDepenses: lirePostes(v.postesDepenses, v.depensesBase), hausseCharges: nombre(v.hausseCharges, d.hausseCharges, -50, 100),
    personnelActuel: nombre(v.personnelActuel, d.personnelActuel, 0), aideMontant: nombre(v.aideMontant, d.aideMontant, 0),
    aideJusquA: Math.round(nombre(v.aideJusquA, d.aideJusquA, 2026, 2040)),
    remunerationExploitant: nombre(v.remunerationExploitant, d.remunerationExploitant, 0),
    autresProduits: nombre(v.autresProduits, d.autresProduits), autresCharges: nombre(v.autresCharges, d.autresCharges),
    reintegrationsNettes: nombre(v.reintegrationsNettes, d.reintegrationsNettes),
    amortissementsExistants: trois(v.amortissementsExistants, d.amortissementsExistants),
    interetsExistantsPremier: nombre(v.interetsExistantsPremier, d.interetsExistantsPremier, 0),
    epargnePrecaution: trois(v.epargnePrecaution, d.epargnePrecaution),
    partsFiscales: nombre(v.partsFiscales, d.partsFiscales, 1, 10), autresRevenusFoyer: nombre(v.autresRevenusFoyer, d.autresRevenusFoyer, 0),
    tresorerieDebut: nombre(v.tresorerieDebut, d.tresorerieDebut), tresorerieMinimum: nombre(v.tresorerieMinimum, d.tresorerieMinimum, 0),
    renouvellementCourant: nombre(v.renouvellementCourant, d.renouvellementCourant, 0),
    dureeRenouvellement: nombre(v.dureeRenouvellement, d.dureeRenouvellement, 1, 30), revenuPourVivre: nombre(v.revenuPourVivre, d.revenuPourVivre, 0, 1e6), retraitsPersonnels: nombre(v.retraitsPersonnels, d.retraitsPersonnels, 0),
    embauches: (Array.isArray(v.embauches) ? v.embauches : d.embauches).slice(0, 10).map((e: any, i: number) => ({
      id: texte(e?.id, 40) || `e${i + 1}`, poste: texte(e?.poste) || "Salarié",
      netMensuel: nombre(e?.netMensuel, 1_450, 0, 20_000), quotite: nombre(e?.quotite, 1, 0.1, 1),
      // Arrivée avant juillet 2026 : salarié déjà en poste.
      debut: mois(e?.debut, "2027-07"), economieOccasionnels: nombre(e?.economieOccasionnels, 0, 0, 1e6),
    })),
    alimenterAnneeEnCours: v.alimenterAnneeEnCours !== false,
    investissements: (Array.isArray(v.investissements) ? v.investissements : []).filter((x: any) => x?.source !== "depenses").slice(0, 20).map((x: any, i: number) => ({
      id: texte(x?.id, 40) || `i${i + 1}`, libelle: texte(x?.libelle) || "Investissement",
      montant: nombre(x?.montant, 0, 0, 1e7), date: mois(x?.date, "2027-01"),
      dureeAmortissement: nombre(x?.dureeAmortissement, 5, 1, 50),
      financement: x?.financement === "emprunt" ? "emprunt" : "comptant",
      tauxEmprunt: nombre(x?.tauxEmprunt, 4, 0, 20), dureeEmprunt: nombre(x?.dureeEmprunt, 7, 1, 30),
    })),
  };
}

// ── Calcul ───────────────────────────────────────────────────────────────

export interface RegimeFiscal {
  msa: number;
  impot: number;
  impotFoyer: number;
  resultatComptable: number;
  /** Revenu retenu par la MSA (avant abattement). */
  revenuMsa: number;
  totalPrelevements: number;
  caf: number;
  disponible: number;
  tresorerieFin: number;
  /** Ce qui reste à Nicolas pour vivre, après son impôt. */
  resteExploitant: number;
  /** Rémunération comptée en charges (à l'IS : celle qui lui laisse de quoi vivre). */
  remuneration: number;
}

export interface ExerciceProjete {
  annee: number;
  libelle: string;
  ca: number;
  depenses: number;
  depensesDetail: { id: string; libelle: string; montant: number }[];
  personnelActuel: number;
  nouveauxSalaries: number;
  economieOccasionnels: number;
  aides: number;
  amortissements: number;
  interets: number;
  capitalRembourse: number;
  investissementsComptant: number;
  renouvellementCourant: number;
  retraitsPersonnels: number;
  nouveauxEmprunts: number;
  /** Résultat avant rémunération de l'exploitant et ses cotisations. */
  resultatAvantExploitant: number;
  ir: RegimeFiscal;
  is: RegimeFiscal;
}

const moisPris = (debut: string, annee: number) => moisDeLExercice(annee).filter((m) => m >= debut).length;

export function projeter(h: HypothesesProjet, emprunts: EmpruntExistant[] = EMPRUNTS_30_06_2026) {
  const exercices: ExerciceProjete[] = [];
  let tresoIr = h.tresorerieDebut, tresoIs = h.tresorerieDebut;
  const encours0 = capitalRestantDebut(emprunts, h.annees[0]);
  h.annees.forEach((annee, i) => {
    const facteur = Math.pow(1 + h.hausseCharges / 100, i);
    const ca = Math.round(h.caBase * Math.pow(1 + h.croissanceCa / 100, i));
    const fonctionnement = depensesDeLExercice(h.postesDepenses, h.hausseCharges, i);
    const depenses = fonctionnement.total;
    const personnelActuel = Math.round(h.personnelActuel * facteur);
    let nouveauxSalaries = 0, economieOccasionnels = 0;
    for (const e of h.embauches) {
      const n = moisPris(e.debut, annee);
      nouveauxSalaries += coutSalarie(e.netMensuel, e.quotite).coutMensuel * n * facteur;
      economieOccasionnels += (e.economieOccasionnels * facteur * n) / 12;
    }
    const aides = annee <= h.aideJusquA ? h.aideMontant : 0;

    // Investissement courant : acheté au fil de chaque exercice (moitié
    // d'annuité la première année), amorti sur sa durée. Les achats déjà
    // faits (lus dans Dépenses) entament ce budget : seul le reste est prévu.
    const budgetCourant = (j: number) => Math.max(0, h.renouvellementCourant * Math.pow(1 + h.hausseCharges / 100, j)
      - h.investissements.filter((x) => x.source === "depenses" && moisDeLExercice(h.annees[j]).includes(x.date)).reduce((s2, x) => s2 + x.montant, 0));
    let amortRenouvellement = 0;
    for (let j = 0; j <= i; j++) {
      const montant = budgetCourant(j);
      const age = i - j, duree = Math.max(1, h.dureeRenouvellement);
      amortRenouvellement += (montant / duree) * (age === 0 ? 0.5 : age < duree ? 1 : age === duree ? 0.5 : 0);
    }
    let amortissements = (h.amortissementsExistants[i] ?? 0) + Math.round(amortRenouvellement), interets = 0, capital = capitalExistantSurExercice(emprunts, annee);
    const encours = capitalRestantDebut(emprunts, annee), encoursFin = Math.max(0, encours - capital);
    interets += encours0 > 0 ? Math.round(h.interetsExistantsPremier * ((encours + encoursFin) / 2) / ((encours0 + Math.max(0, encours0 - capitalExistantSurExercice(emprunts, h.annees[0]))) / 2)) : 0;
    let investissementsComptant = 0, nouveauxEmprunts = 0;
    for (const x of h.investissements) {
      // Amortissement linéaire à compter du mois d'achat.
      const pris = nbMois(x.date, moisDeLExercice(annee)[11]);
      const totalMois = Math.round(x.dureeAmortissement * 12);
      const avant = Math.max(0, nbMois(x.date, moisDeLExercice(annee)[0]) - 1);
      const dansExercice = Math.max(0, Math.min(pris, totalMois) - Math.min(avant, totalMois));
      amortissements += Math.round((x.montant / totalMois) * dansExercice);
      const achatCetExercice = moisDeLExercice(annee).includes(x.date);
      if (x.financement === "comptant") { if (achatCetExercice) investissementsComptant += x.montant; }
      else {
        if (achatCetExercice) nouveauxEmprunts += x.montant;
        const e = nouvelEmpruntSurExercice(x.montant, x.tauxEmprunt, x.dureeEmprunt, x.date, annee);
        interets += e.interets; capital += e.capital;
      }
    }
    nouveauxSalaries = Math.round(nouveauxSalaries); economieOccasionnels = Math.round(economieOccasionnels);
    const resultatAvantExploitant = ca + h.autresProduits - depenses - personnelActuel - nouveauxSalaries + economieOccasionnels + aides - amortissements - interets - h.autresCharges - h.remunerationExploitant;
    const renouvellementCourant = Math.round(budgetCourant(i));
    const sortiesHorsResultat = capital + investissementsComptant + renouvellementCourant;

    // EARL à l'impôt sur le revenu : la MSA (charge de l'exercice) dépend du
    // revenu, qui dépend de la MSA — quelques passes suffisent à se stabiliser.
    const dep = h.epargnePrecaution[i] ?? 0;
    let msaIr = 0, revenuIr = 0;
    for (let k = 0; k < 30; k++) {
      revenuIr = Math.round(resultatAvantExploitant - msaIr + h.remunerationExploitant + h.reintegrationsNettes - dep);
      const suivante = cotisationsMsa(assietteMsa(revenuIr)).total;
      if (Math.abs(suivante - msaIr) < 1) { msaIr = suivante; break; }
      msaIr = suivante;
    }
    const resultatIr = resultatAvantExploitant - msaIr;
    const impotFoyerIr = impotSurLeRevenu(Math.max(0, revenuIr) + h.autresRevenusFoyer, h.partsFiscales);
    const cafIr = resultatIr + amortissements;
    // Retraits : de quoi vivre + l'impôt du foyer, moins la rémunération déjà en charges.
    const retraitsIr = h.revenuPourVivre > 0 ? Math.max(0, h.revenuPourVivre + impotFoyerIr - h.remunerationExploitant) : h.retraitsPersonnels;
    const dispoIr = cafIr - sortiesHorsResultat - retraitsIr;
    tresoIr += dispoIr;

    // Pour comparaison : EARL à l'impôt sur les sociétés. Nicolas se verse
    // une rémunération (charge du club) assez haute pour vivre après son
    // impôt ; seule elle paie la MSA ; pas de dividende.
    let remIs = h.revenuPourVivre > 0 ? h.revenuPourVivre : h.remunerationExploitant + h.retraitsPersonnels;
    if (h.revenuPourVivre > 0) for (let k = 0; k < 30; k++) {
      const suivante = h.revenuPourVivre + impotSurLeRevenu(Math.round(remIs * 0.9) + h.autresRevenusFoyer, h.partsFiscales);
      if (Math.abs(suivante - remIs) < 1) { remIs = suivante; break; }
      remIs = suivante;
    }
    remIs = Math.round(remIs);
    const msaIs = cotisationsMsa(assietteMsa(remIs)).total;
    const avantExploitantIs = resultatAvantExploitant + h.remunerationExploitant - remIs;
    const avantIs = avantExploitantIs - msaIs + h.reintegrationsNettes;
    const is = impotSurLesSocietes(avantIs);
    const resultatIs = avantExploitantIs - msaIs - is;
    const impotFoyerIs = impotSurLeRevenu(Math.round(remIs * 0.9) + h.autresRevenusFoyer, h.partsFiscales);
    const cafIs = resultatIs + amortissements;
    const dispoIs = cafIs - sortiesHorsResultat;
    tresoIs += dispoIs;

    exercices.push({
      annee, libelle: `${annee - 1}-${annee}`, ca, depenses, depensesDetail: fonctionnement.detail, personnelActuel, nouveauxSalaries, economieOccasionnels, aides,
      amortissements, interets, capitalRembourse: capital, investissementsComptant, renouvellementCourant, retraitsPersonnels: retraitsIr, nouveauxEmprunts, resultatAvantExploitant,
      ir: { msa: msaIr, impot: 0, impotFoyer: impotFoyerIr, resultatComptable: resultatIr, revenuMsa: revenuIr, totalPrelevements: msaIr + impotFoyerIr, caf: cafIr, disponible: dispoIr, tresorerieFin: Math.round(tresoIr), resteExploitant: h.remunerationExploitant + retraitsIr - impotFoyerIr, remuneration: h.remunerationExploitant },
      is: { msa: msaIs, impot: is, impotFoyer: impotFoyerIs, resultatComptable: resultatIs, revenuMsa: h.remunerationExploitant, totalPrelevements: msaIs + is + impotFoyerIs, caf: cafIs, disponible: dispoIs, tresorerieFin: Math.round(tresoIs), resteExploitant: remIs - impotFoyerIs, remuneration: remIs },
    });
  });

  const alertes: string[] = [];
  for (const e of exercices) {
    if (e.ir.tresorerieFin < h.tresorerieMinimum) alertes.push(`${e.libelle} : trésorerie de fin d'exercice ${Math.round(e.ir.tresorerieFin).toLocaleString("fr-FR")} €, sous le minimum de ${h.tresorerieMinimum.toLocaleString("fr-FR")} € que tu t'es fixé.`);
    if (e.ir.disponible < 0) alertes.push(`${e.libelle} : l'activité ne couvre pas les remboursements, les achats payés comptant et tes retraits (${Math.round(e.ir.disponible).toLocaleString("fr-FR")} €).`);
  }
  if (h.epargnePrecaution.some((x) => x > 0)) alertes.push("Épargne de précaution : elle réduit l'impôt et la MSA de l'année, mais redevient imposable quand elle est utilisée (dans les 10 ans), et une partie doit rester en trésorerie. Conditions à vérifier avec le cabinet.");
  const dernier = exercices[exercices.length - 1];
  // Ce qui peut encore être investi comptant sur la période sans descendre
  // sous le minimum de trésorerie, à aucune fin d'exercice.
  const capaciteInvestissement = Math.max(0, Math.min(...exercices.map((e) => e.ir.tresorerieFin)) - h.tresorerieMinimum);
  const totaux = (r: "ir" | "is") => exercices.reduce((s, e) => s + e[r].totalPrelevements, 0);
  return {
    exercices, alertes, capaciteInvestissement,
    comparaison: { ir: totaux("ir"), is: totaux("is"), ecart: totaux("ir") - totaux("is"), tresorerieFinIr: dernier?.ir.tresorerieFin ?? 0, tresorerieFinIs: dernier?.is.tresorerieFin ?? 0 },
  };
}

export type ProjetCalcule = ReturnType<typeof projeter>;

/**
 * Emprunts prêt par prêt sur les exercices du projet (bloc « Emprunts » de
 * l'écran, 30/11/2026 : « où sont les remboursements d'emprunts ? ») :
 * capital remboursé chaque exercice, capital restant à la fin du dernier,
 * et les nouveaux emprunts des investissements.
 */
export function detailEmprunts(h: HypothesesProjet, emprunts: EmpruntExistant[] = EMPRUNTS_30_06_2026) {
  const existants = emprunts.map((e) => {
    const parExercice = h.annees.map((a) => capitalExistantSurExercice([e], a));
    const rembourse = parExercice.reduce((s, x) => s + x, 0);
    return { nom: e.nom, fin: e.fin, capitalDebut: Math.round(e.capitalRestant), parExercice, capitalFin: Math.max(0, Math.round(e.capitalRestant - rembourse)), nouveau: false };
  });
  const nouveaux = h.investissements.filter((x) => x.financement === "emprunt" && x.montant > 0).map((x) => {
    const parExercice = h.annees.map((a) => nouvelEmpruntSurExercice(x.montant, x.tauxEmprunt, x.dureeEmprunt, x.date, a).capital);
    const [y, m] = x.date.split("-").map(Number);
    const finMois = y * 12 + (m - 1) + Math.round(x.dureeEmprunt * 12) - 1;
    const fin = `${Math.floor(finMois / 12)}-${String((finMois % 12) + 1).padStart(2, "0")}`;
    return { nom: `${x.libelle} (nouveau)`, fin, capitalDebut: Math.round(x.montant), parExercice, capitalFin: Math.max(0, Math.round(x.montant - parExercice.reduce((s, v) => s + v, 0))), nouveau: true };
  });
  const lignes = [...existants, ...nouveaux];
  return {
    lignes,
    totalParExercice: h.annees.map((_, i) => lignes.reduce((s, l) => s + l.parExercice[i], 0)),
    capitalDebut: lignes.reduce((s, l) => s + (l.nouveau ? 0 : l.capitalDebut), 0),
    capitalFin: lignes.reduce((s, l) => s + l.capitalFin, 0),
  };
}

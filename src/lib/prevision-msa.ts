/**
 * src/lib/prevision-msa.ts — prévoir les cotisations MSA de l'exploitant.
 *
 * Demande de Nicolas (29/11/2026) : savoir combien il paiera de MSA avant
 * de le découvrir sur l'appel de novembre. Les cotisations d'une année N
 * sont calculées sur les revenus professionnels de l'année N-1 (option
 * « assiette annuelle », la sienne) ou sur la moyenne de N-1, N-2, N-3
 * (assiette triennale, le droit commun). Pour l'EARL, les revenus de
 * l'année N sont ceux de l'exercice clos au 30/06/N.
 *
 * Revenu professionnel = résultat fiscal (ligne XB de la 2151) moins la
 * déduction pour épargne de précaution (ligne XP). Depuis la réforme de
 * 2026, la MSA applique un abattement de 26 % : 35 394 € de résultat
 * fiscal 2025 → 26 192 € retenus sur le bordereau du 03/11/2026.
 *
 * Barème 2026 : taux et forfaits relevés sur ce bordereau, règles de la
 * notice jointe. Deux cotisations ont un taux progressif dont la formule
 * officielle n'a pas pu être lue (site de la MSA inaccessible) : maladie
 * et retraite complémentaire additionnelle. Leur taux est interpolé entre
 * les bornes de la notice et les points constatés sur les bordereaux
 * (`etalonnage`) — exact au point constaté, estimé ailleurs, et dit tel.
 * Chaque nouveau bordereau ajoute un point.
 *
 * Pur, sans import (tests/unit/prevision-msa.test.ts).
 */

export interface PointTaux { /** Assiette / PASS. */ r: number; /** Taux en %. */ taux: number; /** Constaté sur un bordereau (sinon : borne de la notice). */ constate?: boolean }

export interface BaremeMsa {
  annee: number;
  pass: number;
  smic: number;
  /** Abattement sur le revenu professionnel, et ses bornes en part du PASS (à confirmer). */
  abattement: { taux: number; minPass: number; maxPass: number };
  maladie: PointTaux[];
  /** Au-delà de 3 PASS : taux complémentaire sur la part au-delà. */
  maladieComplementaire: { seuilPass: number; taux: number };
  invalidite: { taux: number; minPass: number };
  ijAmexa: number;
  retraitePlafonnee: { taux: number; minSmic: number; maxPass: number };
  retraiteDeplafonnee: number;
  rco: { taux: number; minSmic: number };
  rcoAdditionnelle: PointTaux[];
  famille: { seuilPass: number; pleinPass: number; tauxMin: number; tauxMax: number };
  atexa: number;
  csgNonDeductible: number;
  csgDeductible: number;
  crds: number;
  fmse: number;
  vivea: number;
  source: string;
}

/** Barème 2026, d'après le bordereau d'appel du 03/11/2026 (MSA Côtes Normandes) et sa notice. */
export const BAREME_MSA_2026: BaremeMsa = {
  annee: 2026,
  pass: 48_060,
  smic: 12.02,
  abattement: { taux: 26, minPass: 0.0176, maxPass: 1.3 },
  maladie: [
    { r: 0.2, taux: 0.01 },
    { r: 26_192 / 48_060, taux: 3.312, constate: true },
    { r: 3, taux: 8.5 },
  ],
  maladieComplementaire: { seuilPass: 3, taux: 6.5 },
  invalidite: { taux: 1.1, minPass: 0.115 },
  ijAmexa: 250,
  retraitePlafonnee: { taux: 17.15, minSmic: 600, maxPass: 1 },
  retraiteDeplafonnee: 0.72,
  rco: { taux: 4, minSmic: 1_820 },
  rcoAdditionnelle: [
    { r: 0, taux: 0 },
    { r: 26_192 / 48_060, taux: 1.217, constate: true },
    { r: 2, taux: 3 },
  ],
  famille: { seuilPass: 1.1, pleinPass: 1.4, tauxMin: 0.01, tauxMax: 3.1 },
  atexa: 560,
  csgNonDeductible: 2.4,
  csgDeductible: 6.8,
  crds: 0.5,
  fmse: 20,
  vivea: 160,
  source: "Bordereau d'appel MSA du 03/11/2026 et sa notice",
};

const euro = (n: number) => Math.round(n);
const arrondiTaux = (t: number) => Math.round(t * 10_000) / 10_000;

/** Taux interpolé entre les points (et constant au-delà des extrêmes). */
export function tauxInterpole(points: PointTaux[], r: number): { taux: number; estime: boolean } {
  const pts = [...points].sort((a, b) => a.r - b.r);
  if (!pts.length) return { taux: 0, estime: true };
  const exact = pts.find((p) => p.constate && Math.abs(p.r - r) < 1e-6);
  if (exact) return { taux: exact.taux, estime: false };
  if (r <= pts[0].r) return { taux: r < pts[0].r ? 0 : pts[0].taux, estime: false };
  if (r >= pts[pts.length - 1].r) return { taux: pts[pts.length - 1].taux, estime: false };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (r <= b.r) return { taux: arrondiTaux(a.taux + ((r - a.r) / (b.r - a.r)) * (b.taux - a.taux)), estime: true };
  }
  return { taux: pts[pts.length - 1].taux, estime: true };
}

/** Revenu professionnel d'un exercice : résultat fiscal moins l'épargne de précaution déduite. */
export function revenuProfessionnel(e: { resultatFiscal: number; epargnePrecaution?: number }): number {
  return Math.round((Number(e.resultatFiscal) || 0) - (Number(e.epargnePrecaution) || 0));
}

/** Assiette MSA d'un revenu professionnel : abattement de 26 %, borné ; jamais négative. */
export function assietteMsa(revenu: number, b: BaremeMsa = BAREME_MSA_2026): number {
  if (revenu <= 0) return 0;
  const abattement = Math.min(Math.max(revenu * b.abattement.taux / 100, b.abattement.minPass * b.pass), b.abattement.maxPass * b.pass);
  return Math.max(0, euro(revenu - abattement));
}

export interface LigneCotisation {
  libelle: string;
  groupe: "sociales" | "etat" | "tiers";
  assiette: number | null;
  taux: number | null;
  montant: number;
  /** Taux interpolé : à confirmer sur le prochain bordereau. */
  estime?: boolean;
}

export interface CalculMsa { assiette: number; lignes: LigneCotisation[]; sociales: number; etat: number; tiers: number; total: number; estime: boolean }

/** Cotisations et contributions d'une année pour une assiette donnée (arrondies à l'euro, comme la MSA). */
export function cotisationsMsa(assiette: number, b: BaremeMsa = BAREME_MSA_2026): CalculMsa {
  const A = Math.max(0, Math.round(assiette));
  const r = A / b.pass;
  const lignes: LigneCotisation[] = [];
  const ligne = (libelle: string, groupe: LigneCotisation["groupe"], base: number | null, taux: number | null, montant: number, estime = false) =>
    lignes.push({ libelle, groupe, assiette: base, taux, montant: euro(montant), ...(estime ? { estime } : {}) });

  // Maladie : exonérée sous le premier seuil, progressive ensuite, complément au-delà de 3 PASS.
  const mal = tauxInterpole(b.maladie, r);
  const complement = A > b.maladieComplementaire.seuilPass * b.pass ? (A - b.maladieComplementaire.seuilPass * b.pass) * b.maladieComplementaire.taux / 100 : 0;
  ligne("Assurance maladie, maternité", "sociales", A, mal.taux, A * mal.taux / 100 + complement, mal.estime);
  const baseInvalidite = Math.max(A, b.invalidite.minPass * b.pass);
  ligne("Invalidité", "sociales", euro(baseInvalidite), b.invalidite.taux, baseInvalidite * b.invalidite.taux / 100);
  ligne("Indemnités journalières AMEXA", "sociales", null, null, b.ijAmexa);
  const baseAvi = Math.min(Math.max(A, b.retraitePlafonnee.minSmic * b.smic), b.retraitePlafonnee.maxPass * b.pass);
  ligne("Retraite de base plafonnée", "sociales", euro(baseAvi), b.retraitePlafonnee.taux, baseAvi * b.retraitePlafonnee.taux / 100);
  ligne("Retraite de base déplafonnée", "sociales", A, b.retraiteDeplafonnee, A * b.retraiteDeplafonnee / 100);
  const baseRco = Math.max(A, b.rco.minSmic * b.smic);
  ligne("Retraite complémentaire obligatoire", "sociales", euro(baseRco), b.rco.taux, baseRco * b.rco.taux / 100);
  const rcoAdd = tauxInterpole(b.rcoAdditionnelle, r);
  ligne("Retraite complémentaire additionnelle", "sociales", A, rcoAdd.taux, A * rcoAdd.taux / 100, rcoAdd.estime);
  const f = b.famille;
  const tauxFamille = r < f.seuilPass ? 0 : r >= f.pleinPass ? f.tauxMax
    : arrondiTaux(f.tauxMin + ((r - f.seuilPass) / (f.pleinPass - f.seuilPass)) * (f.tauxMax - f.tauxMin));
  ligne("Allocations familiales et logement", "sociales", A, tauxFamille, A * tauxFamille / 100, r > f.seuilPass && r < f.pleinPass);
  ligne("Accidents du travail (ATEXA)", "sociales", null, null, b.atexa);
  ligne("CSG non déductible", "etat", A, b.csgNonDeductible, A * b.csgNonDeductible / 100);
  ligne("CSG déductible", "etat", A, b.csgDeductible, A * b.csgDeductible / 100);
  ligne("CRDS", "etat", A, b.crds, A * b.crds / 100);
  ligne("Fonds de mutualisation (FMSE)", "tiers", null, null, b.fmse);
  ligne("Formation (VIVEA)", "tiers", null, null, b.vivea);

  const somme = (g: LigneCotisation["groupe"]) => lignes.filter((l) => l.groupe === g).reduce((s, l) => s + l.montant, 0);
  const sociales = somme("sociales"), etat = somme("etat"), tiers = somme("tiers");
  return { assiette: A, lignes, sociales, etat, tiers, total: sociales + etat + tiers, estime: lignes.some((l) => l.estime) };
}

export interface ExerciceMsa {
  /** Année des revenus = année de clôture de l'exercice (clos le 30/06). */
  annee: number;
  resultatFiscal: number;
  epargnePrecaution?: number;
  /** Bilan définitif signé, ou chiffres provisoires. */
  definitif?: boolean;
  source?: string;
}

/** Assiette des cotisations de l'année `anneeCotisation` selon l'option choisie ; null s'il manque une année. */
export function assietteDeLAnnee(exercices: ExerciceMsa[], anneeCotisation: number, option: "annuelle" | "triennale", b: BaremeMsa = BAREME_MSA_2026): { assiette: number; annees: number[] } | null {
  const annees = option === "annuelle" ? [anneeCotisation - 1] : [anneeCotisation - 1, anneeCotisation - 2, anneeCotisation - 3];
  const trouves = annees.map((a) => exercices.find((e) => e.annee === a));
  if (trouves.some((e) => !e)) return null;
  const assiettes = trouves.map((e) => assietteMsa(revenuProfessionnel(e!), b));
  return { assiette: euro(assiettes.reduce((s, x) => s + x, 0) / assiettes.length), annees };
}

/**
 * Complément à prévoir sur l'appel annuel : les prélèvements mensuels de
 * l'année sont calés sur les cotisations de l'année d'avant ; l'appel de
 * novembre réclame la différence (ou rembourse le trop-versé).
 */
export function complementAPrevoir(prevision: number, prelevementsDeLAnnee: number): { complement: number; parMois: number } {
  const complement = Math.round(prevision - prelevementsDeLAnnee);
  return { complement, parMois: complement > 0 ? Math.ceil(complement / 12) : 0 };
}

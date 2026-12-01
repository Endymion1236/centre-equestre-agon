/**
 * src/lib/epargne-precaution.ts — plafond de la déduction pour épargne de
 * précaution (DEP, art. 73 du CGI).
 *
 * Demande de Nicolas (01/12/2026) : que l'écran Prévision MSA dise si
 * l'épargne de précaution saisie (ou simulée) dépasse ce que la loi permet.
 *
 * Trois règles vérifiées :
 *  - plafond de l'exercice, par tranches du bénéfice imposable, revalorisé
 *    chaque année (le barème est celui de l'année de clôture) ;
 *  - plafond pluriannuel : les déductions pas encore réintégrées ne
 *    dépassent pas 150 000 € (l'application ne suit pas les reprises : elle
 *    additionne les déductions saisies, ce qui majore le cumul) ;
 *  - épargne à déposer sur le compte dédié : au moins la moitié de la somme
 *    déduite, dans les six mois de la clôture.
 *
 * Barème 2026 : seuils lus dans le BOFIP (BOI-BA-BASE-30-45-20 du
 * 12/08/2026) jusqu'à 92 317 € de bénéfice. Le site du BOFIP est
 * inaccessible depuis l'environnement de travail : la dernière tranche
 * (au-delà de 92 317 €) est déduite de la revalorisation des montants de la
 * loi, à un ou deux euros près, et dite « estimée ». **À compléter chaque
 * année** (`BAREMES_DEP`) : sans barème de l'année, le plus récent sert,
 * et le résultat est dit estimé.
 *
 * Le bénéfice que le cabinet retient pour le plafond est celui de la
 * liasse ; il peut différer un peu du résultat fiscal saisi ici. Un petit
 * dépassement est donc signalé « à faire confirmer », pas comme une faute.
 *
 * Pur, sans import (tests/unit/epargne-precaution.test.ts).
 */

export interface TrancheDep {
  /** Bénéfice à partir duquel la tranche s'applique. */
  de: number;
  /** Déduction acquise au bas de la tranche. */
  base: number;
  /** Part (en %) du bénéfice au-dessus de `de` qui s'ajoute. */
  taux: number;
  /** Montants déduits de la revalorisation, pas lus dans le texte. */
  estime?: boolean;
}

export interface BaremeDep {
  /** Année de clôture des exercices concernés. */
  annee: number;
  tranches: TrancheDep[];
  /** Total des déductions non encore réintégrées à ne pas dépasser. */
  plafondPluriannuel: number;
  source: string;
}

export const BAREMES_DEP: BaremeDep[] = [
  {
    annee: 2026,
    tranches: [
      { de: 0, base: 0, taux: 100 },
      { de: 33_234, base: 33_234, taux: 30 },
      { de: 61_544, base: 41_728, taux: 20 },
      { de: 92_317, base: 47_883, taux: 10, estime: true },
      { de: 123_090, base: 50_960, taux: 0, estime: true },
    ],
    plafondPluriannuel: 150_000,
    source: "BOFIP BOI-BA-BASE-30-45-20 du 12/08/2026 (dernière tranche estimée)",
  },
];

/** Écart en dessous duquel un dépassement est « à faire confirmer » plutôt qu'un dépassement franc. */
export const TOLERANCE_DEP = 100;

/** Barème de l'année de clôture ; à défaut le plus récent connu avant elle, sinon le plus ancien. */
export function baremeDep(annee: number, baremes: BaremeDep[] = BAREMES_DEP): { bareme: BaremeDep; autreAnnee: boolean } {
  const tries = [...baremes].sort((a, b) => a.annee - b.annee);
  const exact = tries.find((b) => b.annee === annee);
  if (exact) return { bareme: exact, autreAnnee: false };
  const avant = tries.filter((b) => b.annee < annee);
  return { bareme: avant.length ? avant[avant.length - 1] : tries[0], autreAnnee: true };
}

export interface PlafondDep {
  /** Déduction maximale de l'exercice, à l'euro inférieur. */
  plafond: number;
  /** Année du barème utilisé. */
  anneeBareme: number;
  /** Barème d'une autre année, ou tranche dont les montants sont déduits. */
  estime: boolean;
}

/** Déduction maximale d'un exercice clos l'année `annee` pour un bénéfice imposable donné. */
export function plafondDep(benefice: number, annee: number, baremes: BaremeDep[] = BAREMES_DEP): PlafondDep {
  const { bareme, autreAnnee } = baremeDep(annee, baremes);
  const b = Number(benefice) || 0;
  if (b <= 0) return { plafond: 0, anneeBareme: bareme.annee, estime: autreAnnee };
  let tranche = bareme.tranches[0];
  for (const t of bareme.tranches) if (b >= t.de) tranche = t;
  const plafond = Math.floor(tranche.base + ((b - tranche.de) * tranche.taux) / 100 + 1e-9);
  // Jamais plus que le bénéfice lui-même.
  return { plafond: Math.min(plafond, Math.floor(b)), anneeBareme: bareme.annee, estime: autreAnnee || !!tranche.estime };
}

export interface ControleDep extends PlafondDep {
  /** Épargne de précaution saisie pour l'exercice. */
  deduction: number;
  /** Ce que la déduction dépasse du plafond (0 si elle tient dedans). */
  depassement: number;
  /** « ok », « a-confirmer » (petit dépassement) ou « depasse ». */
  niveau: "ok" | "a-confirmer" | "depasse";
  /** Somme à déposer au moins sur le compte dédié (la moitié de la déduction). */
  epargneMinimale: number;
  /** Déductions saisies jusqu'à cet exercice compris (les reprises ne sont pas suivies). */
  cumul: number;
  plafondPluriannuel: number;
  cumulDepasse: boolean;
}

/**
 * Contrôle de l'épargne de précaution d'un exercice. `exercices` sert au
 * cumul : toutes les déductions des exercices jusqu'à celui-ci.
 */
export function controleDep(
  exercice: { annee: number; resultatFiscal: number; epargnePrecaution?: number },
  exercices: { annee: number; epargnePrecaution?: number }[] = [],
  baremes: BaremeDep[] = BAREMES_DEP,
): ControleDep {
  const deduction = Math.max(0, Math.round(Number(exercice.epargnePrecaution) || 0));
  const p = plafondDep(exercice.resultatFiscal, exercice.annee, baremes);
  const depassement = Math.max(0, deduction - p.plafond);
  const niveau = depassement === 0 ? "ok" : depassement <= TOLERANCE_DEP ? "a-confirmer" : "depasse";
  const autres = exercices.filter((e) => e.annee < exercice.annee).reduce((s, e) => s + Math.max(0, Math.round(Number(e.epargnePrecaution) || 0)), 0);
  const cumul = autres + deduction;
  const plafondPluriannuel = baremeDep(exercice.annee, baremes).bareme.plafondPluriannuel;
  return { ...p, deduction, depassement, niveau, epargneMinimale: Math.ceil(deduction / 2), cumul, plafondPluriannuel, cumulDepasse: cumul > plafondPluriannuel };
}

/**
 * src/lib/prevision-impot.ts — impôt sur le revenu du foyer de Nicolas, à
 * côté de sa MSA (demande du 30/11/2026 : « et le prévisionnel impôt ? »).
 *
 * L'EARL est à l'impôt sur le revenu : le bénéfice agricole d'une année N est
 * celui de l'exercice clos le 30/06/N (résultat fiscal moins l'épargne de
 * précaution, comme pour la MSA). Il est déclaré au printemps N+1 ; l'impôt
 * est payé par les acomptes mensuels du prélèvement à la source (calés sur la
 * dernière déclaration) et le solde de septembre N+1.
 *
 * Parts : Nicolas n'est ni marié ni pacsé ; Eliot et Ambre en garde alternée
 * (0,25 part chacun) → 1,5 part ; le troisième enfant, attendu en février
 * 2027, compte pour les revenus 2027 (situation au 31 décembre) → 2 parts.
 * Barème des revenus 2025 (lib/projet-trois-ans), sans réductions ni crédits
 * d'impôt : une estimation (≈). Pur (tests/unit/prevision-impot.test.ts).
 *
 * PER (01/12/2026) : Nicolas verse 327,74 € par mois (3 933 € par an). La
 * ligne GZ des bilans 2024 à 2026 (« cotisations facultatives aux nouveaux
 * plans d'épargne retraite ») est vide : le cabinet ne les déduit pas du
 * bénéfice agricole. Ils se déduisent alors du revenu global (déclaration
 * 2042, case 6NS), dans la limite de 10 % des revenus d'activité de l'année
 * (au moins 10 % du plafond de la Sécurité sociale) : estimation
 * `plafondPer`. Sans effet sur la MSA dans ce cas.
 */
import { revenuProfessionnel, type ExerciceMsa } from "./prevision-msa";
import { impotSurLeRevenu } from "./projet-trois-ans";

export interface FoyerFiscal {
  /** Parts fiscales par année de revenus. */
  parts: Record<string, number>;
  /** Autres revenus imposables du foyer par année (salaire, revenus fonciers…). */
  autresRevenus: Record<string, number>;
  /** Versements sur le PER par année (déduits du revenu global). */
  per: Record<string, number>;
  /**
   * Moyenne triennale (art. 75-0 B du CGI) : le bénéfice imposé d'une année
   * est la moyenne de ceux de l'année et des deux précédentes. La
   * déclaration corrective des revenus 2025 (08/09/2026) porte 24 643 € en
   * case 5HC (« régime général ou moyenne triennale ») pour un bénéfice de
   * 35 394 € (revenu social déclaré 35 395 €, part de 100 %) : c'est la
   * moyenne avec un bénéfice 2023 de 3 546 €. À confirmer par le cabinet.
   */
  moyenneTriennale: boolean;
  /** Bénéfices des années sans exercice dans la prévision (année → €). */
  beneficesAnterieurs: Record<string, number>;
}

/** Versement mensuel sur le PER (Nicolas, 01/12/2026). */
export const PER_MENSUEL = 327.74;
const PER_ANNUEL = Math.round(PER_MENSUEL * 12);

/** Plafond annuel de la Sécurité sociale, par année. */
export const PASS: Record<number, number> = { 2024: 46_368, 2025: 47_100, 2026: 48_060 };
const passDe = (annee: number) => PASS[annee] ?? PASS[Math.max(...Object.keys(PASS).map(Number))];

/** Plafond ≈ de déduction PER sur le revenu global : 10 % des revenus d'activité, entre 10 % du PASS et 10 % de 8 PASS. */
export const plafondPer = (annee: number, revenuActivite: number) =>
  Math.round(Math.min(Math.max(0.1 * Math.max(0, revenuActivite), 0.1 * passDe(annee)), 0.1 * 8 * passDe(annee)));

/**
 * Ce que disent les avis d'impôt reçus (01/12/2026 : avis de dégrèvement
 * 2026 sur les revenus 2025, après déclaration corrective du 08/09/2026) :
 * revenu agricole imposé 24 643 € (moyenne triennale, voir `moyenneTriennale`).
 * Le plafond PER disponible tient compte des plafonds non utilisés des trois
 * années précédentes.
 */
export const AVIS_IMPOT: Record<number, { revenuAgricoleDeclare: number; per: number; impot: number; tauxPrelevement: number; plafondPerAnneeSuivante: number }> = {
  2025: { revenuAgricoleDeclare: 24_643, per: 3_854, impot: 0, tauxPrelevement: 0, plafondPerAnneeSuivante: 14_751 },
};

/** Plafond PER de l'année : celui de l'avis de l'année précédente s'il est connu, sinon l'estimation. */
export const plafondPerDeLAnnee = (annee: number, revenuActivite: number) =>
  AVIS_IMPOT[annee - 1]?.plafondPerAnneeSuivante ?? plafondPer(annee, revenuActivite);

export const FOYER_DEFAUT: FoyerFiscal = { parts: { "2024": 1.5, "2025": 1.5, "2026": 1.5, "2027": 2, "2028": 2, "2029": 2 }, autresRevenus: {}, moyenneTriennale: true, beneficesAnterieurs: { "2023": 3_546 }, per: { "2025": 3_854, "2026": PER_ANNUEL, "2027": PER_ANNUEL, "2028": PER_ANNUEL, "2029": PER_ANNUEL } };

export const partsDeLAnnee = (f: FoyerFiscal, annee: number) => f.parts[String(annee)] ?? (annee >= 2027 ? 2 : 1.5);

export interface ImpotAnnee {
  annee: number;
  revenuAgricole: number;
  autresRevenus: number;
  /** Bénéfice imposé : celui de l'année, ou la moyenne triennale. */
  revenuImpose: number;
  /** PER versé, et la part déduite (dans la limite du plafond). */
  per: number;
  perDeduit: number;
  plafondPer: number;
  parts: number;
  impot: number;
  /** Part de l'impôt dans le revenu imposable. */
  tauxMoyen: number;
  /** Année où l'impôt est réglé (acomptes et solde). */
  payeEn: number;
  definitif: boolean;
  /** L'avis reçu pour cette année, s'il est connu. */
  avis: (typeof AVIS_IMPOT)[number] | null;
}

/**
 * Bénéfice imposé d'une année : moyenne de l'année et des deux précédentes
 * quand l'option est prise et que les trois sont connues (exercices de la
 * prévision, sinon bénéfices antérieurs saisis), sinon le bénéfice de l'année.
 */
export function revenuImposeDeLAnnee(annee: number, exercices: ExerciceMsa[], foyer: FoyerFiscal): number {
  const benef = (a: number) => {
    const e = exercices.find((x) => x.annee === a);
    if (e) return revenuProfessionnel(e);
    const v = foyer.beneficesAnterieurs?.[String(a)];
    return typeof v === "number" ? v : null;
  };
  const n = benef(annee);
  if (n === null) return 0;
  if (!foyer.moyenneTriennale) return Math.max(0, Math.round(n));
  const n1 = benef(annee - 1), n2 = benef(annee - 2);
  if (n1 === null || n2 === null) return Math.max(0, Math.round(n));
  return Math.max(0, Math.round((n + n1 + n2) / 3));
}

export function impotDeLAnnee(e: ExerciceMsa, foyer: FoyerFiscal, exercices: ExerciceMsa[] = [e]): ImpotAnnee {
  const revenuAgricole = Math.max(0, revenuProfessionnel(e));
  const revenuImpose = revenuImposeDeLAnnee(e.annee, exercices.some((x) => x.annee === e.annee) ? exercices.map((x) => (x.annee === e.annee ? e : x)) : [...exercices, e], foyer);
  const autresRevenus = Math.max(0, Math.round(foyer.autresRevenus[String(e.annee)] ?? 0));
  const parts = partsDeLAnnee(foyer, e.annee);
  const per = Math.max(0, Math.round(foyer.per?.[String(e.annee)] ?? 0));
  const plafond = plafondPerDeLAnnee(e.annee, revenuImpose + autresRevenus);
  const perDeduit = Math.min(per, plafond);
  const base = Math.max(0, revenuImpose + autresRevenus - perDeduit);
  const impot = impotSurLeRevenu(base, parts);
  return { annee: e.annee, revenuAgricole, revenuImpose, autresRevenus, per, perDeduit, plafondPer: plafond, parts, impot, tauxMoyen: base > 0 ? Math.round((impot / base) * 1000) / 10 : 0, payeEn: e.annee + 1, definitif: !!e.definitif, avis: AVIS_IMPOT[e.annee] ?? null };
}

export const impotDesExercices = (exercices: ExerciceMsa[], foyer: FoyerFiscal) => exercices.map((e) => impotDeLAnnee(e, foyer, exercices));

/** Foyer relu (document Firestore) : parts de 1 à 10, revenus positifs. */
export function lireFoyer(v: unknown): FoyerFiscal {
  const d = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const lire = (x: unknown, min: number, max: number) => {
    const out: Record<string, number> = {};
    if (x && typeof x === "object") for (const [k, val] of Object.entries(x as Record<string, unknown>)) {
      const n = Number(val);
      if (/^\d{4}$/.test(k) && String(val).trim() !== "" && Number.isFinite(n) && n >= min && n <= max) out[k] = Math.round(n * 100) / 100;
    }
    return out;
  };
  // Un enregistrement d'avant le 01/12/2026 n'a pas de PER : les versements par défaut s'appliquent.
  const per = d.per && typeof d.per === "object" ? lire(d.per, 0, 1_000_000) : { ...FOYER_DEFAUT.per };
  const beneficesAnterieurs = d.beneficesAnterieurs && typeof d.beneficesAnterieurs === "object" ? lire(d.beneficesAnterieurs, -10_000_000, 10_000_000) : { ...FOYER_DEFAUT.beneficesAnterieurs };
  return {
    parts: { ...FOYER_DEFAUT.parts, ...lire(d.parts, 1, 10) }, autresRevenus: lire(d.autresRevenus, 0, 10_000_000), per,
    moyenneTriennale: typeof d.moyenneTriennale === "boolean" ? d.moyenneTriennale : FOYER_DEFAUT.moyenneTriennale,
    beneficesAnterieurs,
  };
}

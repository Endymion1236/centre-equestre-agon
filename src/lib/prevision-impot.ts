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

export const FOYER_DEFAUT: FoyerFiscal = { parts: { "2024": 1.5, "2025": 1.5, "2026": 1.5, "2027": 2, "2028": 2, "2029": 2 }, autresRevenus: {}, per: { "2026": PER_ANNUEL, "2027": PER_ANNUEL, "2028": PER_ANNUEL, "2029": PER_ANNUEL } };

export const partsDeLAnnee = (f: FoyerFiscal, annee: number) => f.parts[String(annee)] ?? (annee >= 2027 ? 2 : 1.5);

export interface ImpotAnnee {
  annee: number;
  revenuAgricole: number;
  autresRevenus: number;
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
}

export function impotDeLAnnee(e: ExerciceMsa, foyer: FoyerFiscal): ImpotAnnee {
  const revenuAgricole = Math.max(0, revenuProfessionnel(e));
  const autresRevenus = Math.max(0, Math.round(foyer.autresRevenus[String(e.annee)] ?? 0));
  const parts = partsDeLAnnee(foyer, e.annee);
  const per = Math.max(0, Math.round(foyer.per?.[String(e.annee)] ?? 0));
  const plafond = plafondPer(e.annee, revenuAgricole + autresRevenus);
  const perDeduit = Math.min(per, plafond);
  const base = Math.max(0, revenuAgricole + autresRevenus - perDeduit);
  const impot = impotSurLeRevenu(base, parts);
  return { annee: e.annee, revenuAgricole, autresRevenus, per, perDeduit, plafondPer: plafond, parts, impot, tauxMoyen: base > 0 ? Math.round((impot / base) * 1000) / 10 : 0, payeEn: e.annee + 1, definitif: !!e.definitif };
}

export const impotDesExercices = (exercices: ExerciceMsa[], foyer: FoyerFiscal) => exercices.map((e) => impotDeLAnnee(e, foyer));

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
  return { parts: { ...FOYER_DEFAUT.parts, ...lire(d.parts, 1, 10) }, autresRevenus: lire(d.autresRevenus, 0, 10_000_000), per };
}

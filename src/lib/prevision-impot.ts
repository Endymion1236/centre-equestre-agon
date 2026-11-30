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
 */
import { revenuProfessionnel, type ExerciceMsa } from "./prevision-msa";
import { impotSurLeRevenu } from "./projet-trois-ans";

export interface FoyerFiscal {
  /** Parts fiscales par année de revenus. */
  parts: Record<string, number>;
  /** Autres revenus imposables du foyer par année (salaire, revenus fonciers…). */
  autresRevenus: Record<string, number>;
}

export const FOYER_DEFAUT: FoyerFiscal = { parts: { "2024": 1.5, "2025": 1.5, "2026": 1.5, "2027": 2, "2028": 2, "2029": 2 }, autresRevenus: {} };

export const partsDeLAnnee = (f: FoyerFiscal, annee: number) => f.parts[String(annee)] ?? (annee >= 2027 ? 2 : 1.5);

export interface ImpotAnnee {
  annee: number;
  revenuAgricole: number;
  autresRevenus: number;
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
  const base = revenuAgricole + autresRevenus;
  const impot = impotSurLeRevenu(base, parts);
  return { annee: e.annee, revenuAgricole, autresRevenus, parts, impot, tauxMoyen: base > 0 ? Math.round((impot / base) * 1000) / 10 : 0, payeEn: e.annee + 1, definitif: !!e.definitif };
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
  return { parts: { ...FOYER_DEFAUT.parts, ...lire(d.parts, 1, 10) }, autresRevenus: lire(d.autresRevenus, 0, 10_000_000) };
}

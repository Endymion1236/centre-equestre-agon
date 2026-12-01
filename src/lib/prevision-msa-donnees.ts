/**
 * src/lib/prevision-msa-donnees.ts — les chiffres saisis pour la prévision
 * MSA (exercices, option d'assiette, prélèvements), lus et nettoyés.
 * Pur, sans import d'écran ni de serveur (tests/unit/prevision-msa.test.ts).
 */
import type { ExerciceMsa } from "./prevision-msa";
import { FOYER_DEFAUT, lireFoyer, type FoyerFiscal } from "./prevision-impot";

export interface ParametresMsa {
  option: "annuelle" | "triennale";
  exercices: ExerciceMsa[];
  /** Prélèvements mensuels prévus par la MSA pour une année (total de l'année), quand on les connaît. */
  prelevements: Record<string, number>;
  /** Foyer fiscal pour l'impôt sur le revenu (lib/prevision-impot). */
  foyer: FoyerFiscal;
}

/**
 * Les bilans lus (liasse fiscale, imprimé 2151, lignes XB et XP) : 2025 et
 * 2026 le 29/11/2026, 2024 le 30/11/2026. Option triennale : demandée par le
 * cabinet le 30/11/2026 (cotisations sur la moyenne des trois dernières années).
 * Épargne de précaution 2026 : 30 000 €, choix de Nicolas du 01/12/2026 (le
 * projet de bilan du 23/11/2026 portait 46 387 €), à confirmer par le cabinet.
 */
export const PARAMETRES_MSA_DEFAUT: ParametresMsa = {
  option: "triennale",
  exercices: [
    { annee: 2024, resultatFiscal: 34_989, epargnePrecaution: 0, definitif: true, source: "Bilan au 30/06/2024" },
    { annee: 2025, resultatFiscal: 35_394, epargnePrecaution: 0, definitif: true, source: "Bilan au 30/06/2025, signé le 02/12/2025" },
    { annee: 2026, resultatFiscal: 84_610, epargnePrecaution: 30_000, definitif: false, source: "Bilan au 30/06/2026, version du 23/11/2026 ; épargne de précaution ramenée à 30 000 € le 01/12/2026 (46 387 € au bilan)" },
  ],
  prelevements: {},
  foyer: FOYER_DEFAUT,
};

const nombre = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) : Number.isFinite(Number(v)) && String(v).trim() !== "" ? Math.round(Number(v)) : null);

export function lireParametresMsa(v: unknown): ParametresMsa {
  const d = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const exercices: ExerciceMsa[] = [];
  for (const e of Array.isArray(d.exercices) ? d.exercices.slice(0, 20) : []) {
    const x = (e && typeof e === "object" ? e : {}) as Record<string, unknown>;
    const annee = nombre(x.annee), resultat = nombre(x.resultatFiscal);
    if (annee === null || annee < 2000 || annee > 2100 || resultat === null || Math.abs(resultat) > 10_000_000) continue;
    if (exercices.some((y) => y.annee === annee)) continue;
    exercices.push({ annee, resultatFiscal: resultat, epargnePrecaution: Math.max(0, nombre(x.epargnePrecaution) ?? 0),
      definitif: x.definitif === true, source: typeof x.source === "string" ? x.source.slice(0, 160) : "" });
  }
  // Un enregistrement antérieur à la lecture d'un bilan définitif le reçoit
  // (le bilan 2024, lu après coup) ; une année déjà saisie n'est jamais remplacée.
  if (exercices.length) for (const e of PARAMETRES_MSA_DEFAUT.exercices) {
    if (e.definitif && !exercices.some((y) => y.annee === e.annee)) exercices.push({ ...e });
  }
  exercices.sort((a, b) => a.annee - b.annee);
  const prelevements: Record<string, number> = {};
  if (d.prelevements && typeof d.prelevements === "object") {
    for (const [k, val] of Object.entries(d.prelevements as Record<string, unknown>)) {
      const n = nombre(val);
      if (/^\d{4}$/.test(k) && n !== null && n >= 0 && n < 1_000_000) prelevements[k] = n;
    }
  }
  return { option: d.option === "triennale" ? "triennale" : "annuelle", exercices, prelevements, foyer: lireFoyer(d.foyer) };
}

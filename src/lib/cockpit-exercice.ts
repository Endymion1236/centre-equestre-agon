/**
 * src/lib/cockpit-exercice.ts — le projet à trois ans alimenté par l'année
 * en cours, au fur et à mesure.
 *
 * Demande de Nicolas (30/11/2026) : « un cockpit qui s'auto-alimente sur les
 * données réelles au fur et à mesure de l'avancement de l'année ». Pour
 * l'exercice en cours, chaque poste de dépense = ce qui est déjà payé
 * (tableau des opérations, HT) + la part de son budget qui reste à courir ;
 * le chiffre d'affaires = l'estimation du point trimestriel (encaissé des
 * mois écoulés, puis mêmes mois de l'an dernier × la tendance). Les
 * exercices suivants partent de ces chiffres.
 *
 * La part du budget qui reste suit le calendrier des dépenses de 2025-2026
 * (Grand-Livre du cabinet : le foin, les assurances ne tombent pas en
 * douze mensualités égales). Pur (tests/unit/cockpit-exercice.test.ts).
 */
import { REFERENCE_MENSUELLE_2025_2026 } from "./estimation-exercice";
import type { PosteDepense } from "./projet-trois-ans";

/** Compte de charge (plan du cabinet) → poste du projet. null = pas une dépense de fonctionnement. */
export function posteDuCompte(compte: string): string | null {
  const c = String(compte || "");
  if (!/^6/.test(c) || /^64|^66|^67|^68|^69/.test(c)) return null; // personnel, financier, exceptionnel, amortissements, impôt
  const regles: [RegExp, string][] = [
    [/^6014|^6031|^60278/, "aliments"],
    [/^6015|^6225/, "veterinaire"],
    [/^60544|^6056/, "marechal"],
    [/^6064/, "carburant"],
    [/^6061|^6063/, "eau-electricite"],
    [/^6066/, "equipement"],
    [/^605|^604|^6058/, "prestations"],
    [/^613/, "loyers"],
    [/^615/, "entretien"],
    [/^616/, "assurances"],
    [/^618/, "formation"],
    [/^622/, "honoraires"],
    [/^623/, "publicite"],
    [/^624|^625/, "deplacements"],
    [/^626/, "telecom"],
    [/^627/, "banque"],
    [/^628/, "cotisations"],
    [/^63/, "impots"],
  ];
  for (const [re, id] of regles) if (re.test(c)) return id;
  return "autres";
}

/** Mois de l'exercice qui se termine le 30 juin `anneeFin` (juillet → juin). */
export function moisExercice(anneeFin: number): string[] {
  return Array.from({ length: 12 }, (_, i) => { const m = 7 + i; return m <= 12 ? `${anneeFin - 1}-${String(m).padStart(2, "0")}` : `${anneeFin}-${String(m - 12).padStart(2, "0")}`; });
}

/** Poids de chaque mois de l'exercice dans les dépenses de 2025-2026 (somme = 1). */
export function profilDepenses(anneeFin: number): Map<string, number> {
  const mois = moisExercice(anneeFin);
  const ref = new Map(REFERENCE_MENSUELLE_2025_2026.map((x) => [x.mois.slice(5, 7), x.depenses]));
  const valeurs = mois.map((m) => Math.max(0, ref.get(m.slice(5, 7)) ?? 0));
  const total = valeurs.reduce((s, x) => s + x, 0);
  return new Map(mois.map((m, i) => [m, total > 0 ? valeurs[i] / total : 1 / 12]));
}

export interface ReelsMois { mois: string; parPoste: Record<string, number>; masse?: number }

export interface LignePosteCockpit {
  id: string;
  libelle: string;
  /** Budget de l'année (le poste du projet). */
  budget: number;
  /** Déjà payé, HT, sur les mois tenus dans l'application. */
  realise: number;
  /** Mois écoulés tenus par le cabinet (avant l'application) : estimés sur le budget. */
  estimeMoisNonTenus: number;
  /** Budget des mois à venir. */
  resteAVenir: number;
  /** Estimation de l'année = réalisé + estimé + reste. */
  annee: number;
  /** Budget prévu à date (mois écoulés). */
  budgetADate: number;
  ecartADate: number;
}

export function cockpitExercice(p: {
  anneeFin: number;
  dernierMoisClos: string;
  depensesDepuis: string;
  postes: PosteDepense[];
  reels: ReelsMois[];
}) {
  const mois = moisExercice(p.anneeFin);
  const poids = profilDepenses(p.anneeFin);
  const ecoules = mois.filter((m) => m <= p.dernierMoisClos);
  const avenir = mois.filter((m) => m > p.dernierMoisClos);
  const tenus = ecoules.filter((m) => m >= p.depensesDepuis);
  const nonTenus = ecoules.filter((m) => m < p.depensesDepuis);
  const reels = new Map(p.reels.map((r) => [r.mois, r.parPoste]));
  const part = (ms: string[]) => ms.reduce((s, m) => s + (poids.get(m) ?? 0), 0);
  const r0 = (n: number) => Math.round(n);

  const postes = [...p.postes];
  // Dépenses payées hors des postes connus : un poste « Autres » apparaît.
  const autres = tenus.reduce((s, m) => s + (reels.get(m)?.autres ?? 0), 0);
  if (autres > 0 && !postes.some((x) => x.id === "autres")) postes.push({ id: "autres", libelle: "Autres dépenses", montant: 0, hausse: null });

  const lignes: LignePosteCockpit[] = postes.map((x) => {
    const realise = tenus.reduce((s, m) => s + (reels.get(m)?.[x.id] ?? 0), 0);
    const estimeMoisNonTenus = x.montant * part(nonTenus);
    const resteAVenir = x.montant * part(avenir);
    const budgetADate = x.montant * part(ecoules);
    const realiseADate = realise + estimeMoisNonTenus;
    return {
      id: x.id, libelle: x.libelle, budget: r0(x.montant), realise: r0(realise), estimeMoisNonTenus: r0(estimeMoisNonTenus),
      resteAVenir: r0(resteAVenir), annee: r0(realiseADate + resteAVenir), budgetADate: r0(budgetADate), ecartADate: r0(realiseADate - budgetADate),
    };
  });
  const somme = (k: keyof LignePosteCockpit) => lignes.reduce((s, l) => s + (l[k] as number), 0);
  const masseReelle = tenus.concat(nonTenus).reduce((s, m) => s + (p.reels.find((r) => r.mois === m)?.masse ?? 0), 0);
  return {
    moisEcoules: ecoules.length,
    moisTenus: tenus.length,
    lignes,
    totaux: { budget: somme("budget"), realise: somme("realise"), annee: somme("annee"), budgetADate: somme("budgetADate"), ecartADate: somme("ecartADate") },
    masseReelle: r0(masseReelle),
    /** Postes de l'année en cours pour le projet : montant = estimation de l'année. */
    postesAlimentes: postes.map((x) => ({ ...x, montant: lignes.find((l) => l.id === x.id)!.annee })),
  };
}

export type Cockpit = ReturnType<typeof cockpitExercice>;

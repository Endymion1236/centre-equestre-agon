/**
 * src/lib/prevision-tresorerie.ts — solde de banque prévu sur les mois à venir.
 *
 * Demande du 28/12/2026 (« un conseiller financier », volet alertes de
 * trésorerie). Pas de modèle compliqué : le club vit au rythme des saisons
 * (forfaits en septembre, creux de l'hiver, stages de l'été), et les relevés
 * de fin de mois saisis dans Trésorerie remontent à 2018. Le solde prévu d'un
 * mois = solde du mois précédent + la variation HABITUELLE de ce mois-là
 * (médiane des trois dernières années connues). Les comptes « hors total »
 * (épargne de précaution) ne comptent pas, comme à l'écran Trésorerie.
 *
 * Pur, sans import (tests/unit/prevision-tresorerie.test.ts).
 */

export interface ReleveTresorerie { mois: string; compte: string; montant: number }

export interface MoisPrevu {
  mois: string;
  /** Solde prévu en fin de mois. */
  solde: number;
  /** Variation habituelle retenue pour ce mois. */
  variation: number;
  /** Années ayant servi au calcul (« 2025 », « 2024 »…). */
  annees: string[];
}

export interface PrevisionTresorerie {
  /** Dernier mois dont le solde est connu. */
  dernierMois: string | null;
  dernierSolde: number | null;
  mois: MoisPrevu[];
  /** Mois le plus bas de la période prévue. */
  creux: MoisPrevu | null;
  alertes: { niveau: "rouge" | "orange" | "jaune"; texte: string }[];
}

export const SEUIL_ALERTE_DEFAUT = 5000;

const moisSuivant = (m: string, n = 1) => {
  const [a, mm] = m.split("-").map(Number);
  const t = (a * 12 + (mm - 1)) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
};
const eur = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} €`;
const nomMois = (m: string) => ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"][Number(m.slice(5, 7)) - 1] + " " + m.slice(0, 4);

function mediane(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const i = Math.floor(s.length / 2);
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
}

/** Total de fin de mois, comptes « hors total » exclus. */
export function totauxParMois(releves: ReleveTresorerie[], horsTotal: string[] = []): Map<string, number> {
  const exclus = new Set(horsTotal);
  const t = new Map<string, number>();
  for (const r of releves) {
    if (!/^\d{4}-\d{2}$/.test(r.mois) || exclus.has(r.compte)) continue;
    t.set(r.mois, (t.get(r.mois) || 0) + (Number(r.montant) || 0));
  }
  return t;
}

export function prevoirTresorerie(p: {
  releves: ReleveTresorerie[];
  horsTotal?: string[];
  /** Mois en cours (AAAA-MM, heure de Paris). */
  moisCourant: string;
  horizon?: number;
  seuil?: number;
}): PrevisionTresorerie {
  const horizon = p.horizon ?? 3;
  const seuil = p.seuil ?? SEUIL_ALERTE_DEFAUT;
  const totaux = totauxParMois(p.releves, p.horsTotal);
  const connus = [...totaux.keys()].filter((m) => m < p.moisCourant).sort();
  const dernierMois = connus[connus.length - 1] ?? null;
  const alertes: PrevisionTresorerie["alertes"] = [];
  if (!dernierMois) {
    return { dernierMois: null, dernierSolde: null, mois: [], creux: null, alertes: [{ niveau: "jaune", texte: "Aucun solde de fin de mois saisi dans Trésorerie : impossible de prévoir." }] };
  }
  const dernierSolde = totaux.get(dernierMois)!;
  // Relevés en retard : la prévision part d'un solde ancien.
  const retard = (() => { let n = 0; let m = dernierMois; while (m < p.moisCourant) { m = moisSuivant(m); n++; } return n - 1; })();
  if (retard >= 2) alertes.push({ niveau: "jaune", texte: `Dernier solde de banque saisi : fin ${nomMois(dernierMois)}. Saisissez les relevés suivants (Comptabilité → Trésorerie) pour une prévision juste.` });

  const mois: MoisPrevu[] = [];
  let solde = dernierSolde;
  // Du mois qui suit le dernier connu jusqu'à `horizon` mois après le mois courant.
  let m = moisSuivant(dernierMois);
  const fin = moisSuivant(p.moisCourant, horizon - 1);
  while (m <= fin) {
    const variations: number[] = [], annees: string[] = [];
    for (let k = 1; k <= 6 && variations.length < 3; k++) {
      const meme = moisSuivant(m, -12 * k), avant = moisSuivant(meme, -1);
      if (totaux.has(meme) && totaux.has(avant)) { variations.push(totaux.get(meme)! - totaux.get(avant)!); annees.push(meme.slice(0, 4)); }
    }
    const variation = variations.length ? Math.round(mediane(variations)) : 0;
    solde = Math.round(solde + variation);
    mois.push({ mois: m, solde, variation, annees });
    m = moisSuivant(m);
  }
  const aVenir = mois.filter((x) => x.mois >= p.moisCourant);
  const creux = aVenir.length ? aVenir.reduce((a, b) => (b.solde < a.solde ? b : a)) : null;
  if (creux && creux.solde < 0) {
    alertes.push({ niveau: "rouge", texte: `Découvert prévu : environ ${eur(creux.solde)} fin ${nomMois(creux.mois)} (d'après les mêmes mois des années passées). Prévoir dès maintenant : facilité de caisse, report d'un achat, relance des impayés.` });
  } else if (creux && creux.solde < seuil) {
    alertes.push({ niveau: "orange", texte: `Trésorerie basse prévue : environ ${eur(creux.solde)} fin ${nomMois(creux.mois)}, sous votre seuil de ${eur(seuil)}.` });
  }
  if (aVenir.some((x) => x.annees.length === 0)) alertes.push({ niveau: "jaune", texte: "Pas d'historique pour certains mois : la prévision les compte sans variation." });
  return { dernierMois, dernierSolde, mois, creux, alertes };
}

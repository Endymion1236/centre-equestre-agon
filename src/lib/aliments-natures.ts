/**
 * src/lib/aliments-natures.ts — foin, paille, copeaux et aliments, séparés.
 *
 * Demande de Nicolas (29/11/2026), en lisant le bilan 2026 : « paille passée
 * de 2 212 € à 0, c'est impossible ». Tout partait sur un compte choisi
 * d'après le nom du fournisseur : une facture Agrial de paille finissait en
 * « aliments concentrés », un foin et une paille du même agriculteur en
 * « aliments grossiers ». Pour suivre ce que coûte chaque chose (analytique),
 * l'application distingue désormais quatre natures, chacune son compte :
 *
 *   foin      → 60143000 Aliments grossiers (foin, enrubanné, luzerne)
 *   paille    → 60278100 Paille
 *   copeaux   → 60142000 Litières (copeaux, granulés de litière, chanvre, lin)
 *   aliments  → 60141000 Aliments concentrés (granulés, floconnés, orge,
 *               avoine, mash, compléments)
 *
 * D'où vient la nature d'une dépense, par ordre de priorité :
 *   1. le choix fait à la main sur la ligne dans Dépenses (`natureAliment`) ;
 *   2. le détail lu sur la facture (`naturesAliments` de l'extraction) : une
 *      facture qui mélange paille et granulés est répartie entre les comptes,
 *      au prorata de ce que la facture attribue à chacun ;
 *   3. un mot du libellé ou du fournisseur (« foin », « paille »…) ;
 *   4. sinon, le compte du fournisseur (Lacolley : foin ; Agrial : aliments).
 *
 * Pur, sans import (tests/unit/aliments-natures.test.ts).
 */

export type NatureAliment = "foin" | "paille" | "copeaux" | "aliments";

export const NATURES_ALIMENTS: { nature: NatureAliment; libelle: string; compte: string; exemples: string }[] = [
  { nature: "foin", libelle: "Foin", compte: "60143000", exemples: "foin, enrubanné, luzerne, round de foin" },
  { nature: "paille", libelle: "Paille", compte: "60278100", exemples: "paille, round de paille" },
  { nature: "copeaux", libelle: "Copeaux et litière", compte: "60142000", exemples: "copeaux, granulés de litière, chanvre, lin" },
  { nature: "aliments", libelle: "Aliments (granulés, floconnés…)", compte: "60141000", exemples: "granulés, floconnés, orge, avoine, mash, compléments" },
];

export const POSTE_ALIMENTS = "Aliments, litières, paille";

const COMPTE_NATURE: Record<NatureAliment, string> = { foin: "60143000", paille: "60278100", copeaux: "60142000", aliments: "60141000" };
export const compteDeNature = (n: NatureAliment) => COMPTE_NATURE[n];
export const libelleNature = (n: NatureAliment) => NATURES_ALIMENTS.find((x) => x.nature === n)!.libelle;
export const estNatureAliment = (v: unknown): v is NatureAliment => typeof v === "string" && v in COMPTE_NATURE;

const norm = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Nature d'après un texte (libellé bancaire, fournisseur, désignation) ; null si rien de net. */
export function natureDuTexte(texte: unknown): NatureAliment | null {
  const t = norm(texte);
  // Litière d'abord : « granulés de litière », « paille de lin » sont des litières.
  if (/(copeau|litiere|\bliti\b|chanvre|paille de lin|granules? de (bois|litiere)|miscanthus)/.test(t)) return "copeaux";
  if (/\bpailles?\b/.test(t)) return "paille";
  if (/(\bfoins?\b|enrubanne|luzerne|\bregain\b|fourrage)/.test(t)) return "foin";
  if (/(granule|floconne|\borge\b|avoine|\bmash\b|aliment|complement|mineraux|\bmais\b|son de ble|pulpe|tourteau|concentre)/.test(t)) return "aliments";
  return null;
}

export interface PartNature { nature: NatureAliment; ht: number }

/** Détail lu sur une facture : natures connues, montants positifs, regroupés par nature. */
export function nettoyerNatures(v: unknown): PartNature[] {
  if (!Array.isArray(v)) return [];
  const parNature = new Map<NatureAliment, number>();
  for (const x of v.slice(0, 20)) {
    const nature = (x as any)?.nature;
    const ht = Number((x as any)?.ht);
    if (!estNatureAliment(nature) || !Number.isFinite(ht) || ht <= 0 || ht > 1e7) continue;
    parNature.set(nature, (parNature.get(nature) || 0) + ht);
  }
  return [...parNature].map(([nature, ht]) => ({ nature, ht: Math.round(ht * 100) / 100 }));
}

export interface LigneAliment {
  poste?: string;
  fournisseur?: string;
  natureAliment?: string | null;
  piece?: { extraction?: { naturesAliments?: unknown } | null } | null;
}

export type OrigineNature = "choix" | "facture" | "libelle";

/**
 * Répartition d'une dépense d'aliments entre natures, en parts de 0 à 1.
 * Vide quand rien ne permet de trancher : le compte du fournisseur s'applique.
 */
export function naturesDeLaLigne(l: LigneAliment): { parts: { nature: NatureAliment; part: number }[]; origine: OrigineNature | null } {
  if (estNatureAliment(l.natureAliment)) return { parts: [{ nature: l.natureAliment, part: 1 }], origine: "choix" };
  const lues = nettoyerNatures(l.piece?.extraction?.naturesAliments);
  const total = lues.reduce((s, x) => s + x.ht, 0);
  if (lues.length && total > 0) return { parts: lues.map((x) => ({ nature: x.nature, part: x.ht / total })), origine: "facture" };
  const n = natureDuTexte(l.fournisseur);
  return n ? { parts: [{ nature: n, part: 1 }], origine: "libelle" } : { parts: [], origine: null };
}

/**
 * Montant HT (en centimes) réparti entre comptes : la somme retombe exactement
 * sur le total (la dernière part prend l'arrondi), condition d'une écriture
 * équilibrée dans le FEC.
 */
export function repartirCentimes(totalCentimes: number, parts: { nature: NatureAliment; part: number }[]): { nature: NatureAliment; compte: string; centimes: number }[] {
  const utiles = parts.filter((p) => p.part > 0);
  if (!utiles.length) return [];
  const somme = utiles.reduce((s, p) => s + p.part, 0);
  let reste = totalCentimes;
  return utiles.map((p, i) => {
    const c = i === utiles.length - 1 ? reste : Math.round((totalCentimes * p.part) / somme);
    reste -= c;
    return { nature: p.nature, compte: COMPTE_NATURE[p.nature], centimes: c };
  }).filter((x) => x.centimes !== 0);
}

/** Totaux TTC payés par nature (analytique), pour une liste de dépenses. */
export function bilanAliments(lignes: (LigneAliment & { montant: number; rapprochementExclu?: boolean })[]) {
  const totaux: Record<NatureAliment | "non-precise", number> = { foin: 0, paille: 0, copeaux: 0, aliments: 0, "non-precise": 0 };
  let nombre = 0;
  for (const l of lignes) {
    if (l.poste !== POSTE_ALIMENTS || l.rapprochementExclu || !(l.montant > 0)) continue;
    nombre++;
    const { parts } = naturesDeLaLigne(l);
    if (!parts.length) { totaux["non-precise"] += l.montant; continue; }
    for (const r of repartirCentimes(Math.round(l.montant * 100), parts)) totaux[r.nature] += r.centimes / 100;
  }
  const arr = (n: number) => Math.round(n * 100) / 100;
  return { nombre, foin: arr(totaux.foin), paille: arr(totaux.paille), copeaux: arr(totaux.copeaux), aliments: arr(totaux.aliments), nonPrecise: arr(totaux["non-precise"]), total: arr(Object.values(totaux).reduce((s, x) => s + x, 0)) };
}

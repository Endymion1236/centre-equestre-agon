/**
 * src/lib/produits-constates-avance.ts — ce qui a été vendu avant la
 * clôture pour des prestations qui ont lieu après.
 *
 * Demande de Nicolas (29/11/2026) : « pour la clôture de juin, il faudra
 * isoler tous les produits constatés d'avance ». Une vente entre dans le
 * chiffre d'affaires de l'exercice à sa date d'émission (règle du FEC,
 * lib/envoi-comptable-utils). La part qui rémunère des séances, stages ou
 * forfaits postérieurs à la clôture doit être reportée sur l'exercice
 * suivant : c'est le produit constaté d'avance (compte 487), en HT.
 *
 * Par ligne de vente :
 *  - séance ou stage daté : part = jours après la clôture / jours de la ligne ;
 *  - forfait annuel (saison septembre → juin) : part = mois de la saison
 *    après la clôture / 10 ; un forfait de la saison suivante, vendu avant
 *    la clôture, est reporté en entier ;
 *  - carte de séances : part = séances non encore prises à la clôture /
 *    séances de la carte (les séances prises après la clôture, d'après
 *    l'historique de la carte, comptent comme restantes) ;
 *  - ligne sans date (cotisation, licence, article…) : rien n'est reporté.
 * Les bons cadeaux ne sont pas des ventes (argent reçu d'avance, au passif) :
 * hors de ce calcul.
 *
 * Pur, sans import (tests/unit/produits-constates-avance.test.ts).
 */

export type NaturePca = "seance" | "stage" | "forfait" | "carte";

export interface LignePca {
  activityTitle?: string;
  /** HT de la ligne, déjà ramené au total de la facture (lignesAuTotal). */
  priceHT: number;
  priceTTC: number;
  creneauId?: string | null;
  creneauIds?: string[] | null;
  stageDates?: { date?: string }[] | null;
  date?: string | null;
  cardId?: string | null;
}

export interface CommandePca {
  id: string;
  famille: string;
  facture?: string | null;
  /** Date d'émission (AAAA-MM-JJ, heure de Paris). */
  dateEmission: string;
  lignes: LignePca[];
  /** Commande d'inscription annuelle (forfait). */
  forfait?: boolean;
  /** Saison du forfait : année de la rentrée (2026 = septembre 2026 → juin 2027). */
  saisonForfait?: number | null;
}

export interface CartePca { totalSessions: number; history?: { date?: string; creneauDate?: string; credit?: boolean; presence?: string; annule?: boolean }[] }

export interface DetailPca {
  commandeId: string;
  famille: string;
  facture: string;
  dateEmission: string;
  libelle: string;
  nature: NaturePca;
  ht: number;
  ttc: number;
  /** Part reportée, de 0 à 1. */
  part: number;
  pcaHT: number;
  pcaTTC: number;
  explication: string;
}

const c2 = (n: number) => Math.round(n * 100) / 100;
const jour = (v?: string | null) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : "");

/** Mois de la saison (septembre de `saison` → juin de `saison + 1`) postérieurs à la clôture. */
export function moisDeSaisonApres(saison: number, dateCloture: string): number {
  let n = 0;
  for (let i = 0; i < 10; i++) {
    const annee = i < 4 ? saison : saison + 1;
    const mm = i < 4 ? 9 + i : i - 3;
    const premierDuMois = `${annee}-${String(mm).padStart(2, "0")}-01`;
    if (premierDuMois > dateCloture) n++;
  }
  return n;
}

export function calculerPca(params: {
  dateCloture: string;
  commandes: CommandePca[];
  /** Date (AAAA-MM-JJ) de chaque créneau cité par une ligne. */
  datesCreneaux: Record<string, string>;
  cartes: Record<string, CartePca>;
}) {
  const { dateCloture } = params;
  const details: DetailPca[] = [];
  const nonDatees: { commandeId: string; libelle: string; ht: number }[] = [];

  for (const cmd of params.commandes) {
    if (!jour(cmd.dateEmission) || cmd.dateEmission > dateCloture) continue;
    for (const l of cmd.lignes) {
      const ht = Number(l.priceHT) || 0, ttc = Number(l.priceTTC) || 0;
      if (!ht) continue;
      const base = { commandeId: cmd.id, famille: cmd.famille, facture: cmd.facture || "", dateEmission: cmd.dateEmission, libelle: l.activityTitle || "", ht: c2(ht), ttc: c2(ttc) };
      const ajouter = (nature: NaturePca, part: number, explication: string) => {
        if (part <= 0) return;
        const p = Math.min(1, part);
        details.push({ ...base, nature, part: Math.round(p * 1000) / 1000, pcaHT: c2(ht * p), pcaTTC: c2(ttc * p), explication });
      };

      // Carte de séances : séances pas encore prises à la date de clôture.
      if (l.cardId && params.cartes[l.cardId]) {
        const carte = params.cartes[l.cardId];
        const total = Number(carte.totalSessions) || 0;
        if (total <= 0) continue;
        const prisesAvant = (carte.history || []).filter((h) => !h.credit && h.presence !== "absent" && !h.annule
          && (jour(h.creneauDate) || jour(h.date)) && (jour(h.creneauDate) || jour(h.date)) <= dateCloture).length;
        const restantes = Math.max(0, total - prisesAvant);
        ajouter("carte", restantes / total, `${restantes} séance${restantes > 1 ? "s" : ""} sur ${total} non prise${restantes > 1 ? "s" : ""} au ${dateCloture.split("-").reverse().join("/")}`);
        continue;
      }

      // Forfait annuel : mois de la saison restant après la clôture.
      if (cmd.forfait && cmd.saisonForfait) {
        const reste = moisDeSaisonApres(cmd.saisonForfait, dateCloture);
        ajouter("forfait", reste / 10, reste === 10
          ? `forfait de la saison ${cmd.saisonForfait}-${cmd.saisonForfait + 1}, qui n'a pas commencé`
          : `${reste} mois de saison sur 10 après la clôture`);
        continue;
      }

      // Séance ou stage daté.
      const dates = [
        ...(l.stageDates || []).map((d) => jour(d.date)),
        ...(l.creneauIds || []).map((id) => jour(params.datesCreneaux[id])),
      ].filter(Boolean);
      if (!dates.length) {
        const d = jour(l.creneauId ? params.datesCreneaux[l.creneauId] : null) || jour(l.date);
        if (d) dates.push(d);
      }
      const uniques = [...new Set(dates)];
      if (!uniques.length) { nonDatees.push({ commandeId: cmd.id, libelle: l.activityTitle || "", ht: c2(ht) }); continue; }
      const apres = uniques.filter((d) => d > dateCloture).length;
      ajouter(uniques.length > 1 ? "stage" : "seance", apres / uniques.length,
        uniques.length > 1 ? `${apres} jour${apres > 1 ? "s" : ""} sur ${uniques.length} après la clôture` : `séance du ${uniques[0].split("-").reverse().join("/")}`);
    }
  }

  const parNature = (n: NaturePca) => {
    const ls = details.filter((d) => d.nature === n);
    return { nombre: ls.length, ht: c2(ls.reduce((s, d) => s + d.pcaHT, 0)), ttc: c2(ls.reduce((s, d) => s + d.pcaTTC, 0)) };
  };
  return {
    dateCloture,
    details: details.sort((a, b) => a.nature.localeCompare(b.nature) || a.famille.localeCompare(b.famille, "fr")),
    totaux: { seance: parNature("seance"), stage: parNature("stage"), forfait: parNature("forfait"), carte: parNature("carte") },
    totalHT: c2(details.reduce((s, d) => s + d.pcaHT, 0)),
    totalTTC: c2(details.reduce((s, d) => s + d.pcaTTC, 0)),
    nonDatees,
  };
}

export type EtatPca = ReturnType<typeof calculerPca>;

const LIBELLE_NATURE: Record<NaturePca, string> = { seance: "Séance", stage: "Stage", forfait: "Forfait annuel", carte: "Carte de séances" };

/** CSV pour le cabinet : une ligne par vente reportée. */
export function csvPca(etat: EtatPca): string {
  const champ = (v: unknown) => { const t = v == null ? "" : String(v); return /[;"\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const n = (x: number) => x.toFixed(2).replace(".", ",");
  const tete = ["Nature", "Famille", "Facture", "Date d'émission", "Prestation", "HT vendu", "Part reportée", "Produit constaté d'avance HT", "TTC correspondant", "Explication"];
  const lignes = etat.details.map((d) => [LIBELLE_NATURE[d.nature], d.famille, d.facture, d.dateEmission.split("-").reverse().join("/"), d.libelle, n(d.ht), `${Math.round(d.part * 100)} %`, n(d.pcaHT), n(d.pcaTTC), d.explication].map(champ).join(";"));
  return [tete.join(";"), ...lignes, ["Total", "", "", "", "", "", "", n(etat.totalHT), n(etat.totalTTC), ""].map(champ).join(";")].join("\n") + "\n";
}

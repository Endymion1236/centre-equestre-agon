/**
 * src/lib/vacances-scolaires.ts — quelles zones sont en vacances scolaires.
 *
 * Demande de Nicolas (30/11/2026) : « sur le planning hebdomadaire, marque-moi
 * dans quelle zone de vacances on est, afin que je puisse m'organiser pour mes
 * stages ». Agon-Coutainville vit des vacanciers de toutes les zones : une
 * semaine où seule la zone C est en vacances ne se prépare pas comme une
 * semaine de vacances de la zone B (la nôtre, académie de Caen).
 *
 * Calendrier officiel (arrêtés du 22/10/2025 pour 2026-2027 et du 21/07/2026
 * pour 2027-2028, education.gouv.fr / service-public.gouv.fr). Une période
 * court du samedi « fin des cours » à la veille du jour de reprise. Hiver 2028
 * des zones A et C : déduit de l'ordre de départ (B, C, A), à confirmer.
 * À compléter chaque année quand le calendrier suivant paraît.
 * Pur, sans import (tests/unit/vacances-scolaires.test.ts).
 */

export type Zone = "A" | "B" | "C";
/** Zone du club : académie de Caen. */
export const ZONE_DU_CLUB: Zone = "B";
/**
 * Zones affichées sur le planning (Nicolas, 30/11/2026 : « surtout la zone de
 * Paris et la zone B ; le sud, je m'en fiche un peu »). La zone A n'est pas
 * montrée ; elle reste dans le calendrier.
 */
export const ZONES_SUIVIES: Zone[] = ["B", "C"];
export const NOM_ZONE: Record<Zone, string> = { A: "Zone A", B: "Zone B (nous)", C: "Zone C (Paris)" };

export interface PeriodeScolaire {
  nom: string;
  zones: Zone[];
  /** Premier jour de vacances (AAAA-MM-JJ, souvent le samedi). */
  debut: string;
  /** Jour de reprise des cours (non compris). */
  reprise: string;
  aConfirmer?: boolean;
}

const TOUTES: Zone[] = ["A", "B", "C"];

export const CALENDRIER_SCOLAIRE: PeriodeScolaire[] = [
  // 2025-2026
  { nom: "Toussaint", zones: TOUTES, debut: "2025-10-18", reprise: "2025-11-03" },
  { nom: "Noël", zones: TOUTES, debut: "2025-12-20", reprise: "2026-01-05" },
  { nom: "Hiver", zones: ["A"], debut: "2026-02-07", reprise: "2026-02-23" },
  { nom: "Hiver", zones: ["B"], debut: "2026-02-14", reprise: "2026-03-02" },
  { nom: "Hiver", zones: ["C"], debut: "2026-02-21", reprise: "2026-03-09" },
  { nom: "Printemps", zones: ["A"], debut: "2026-04-04", reprise: "2026-04-20" },
  { nom: "Printemps", zones: ["B"], debut: "2026-04-11", reprise: "2026-04-27" },
  { nom: "Printemps", zones: ["C"], debut: "2026-04-18", reprise: "2026-05-04" },
  { nom: "Pont de l'Ascension", zones: TOUTES, debut: "2026-05-14", reprise: "2026-05-18" },
  { nom: "Été", zones: TOUTES, debut: "2026-07-04", reprise: "2026-09-01" },
  // 2026-2027
  { nom: "Toussaint", zones: TOUTES, debut: "2026-10-17", reprise: "2026-11-02" },
  { nom: "Noël", zones: TOUTES, debut: "2026-12-19", reprise: "2027-01-04" },
  { nom: "Hiver", zones: ["C"], debut: "2027-02-06", reprise: "2027-02-22" },
  { nom: "Hiver", zones: ["A"], debut: "2027-02-13", reprise: "2027-03-01" },
  { nom: "Hiver", zones: ["B"], debut: "2027-02-20", reprise: "2027-03-08" },
  { nom: "Printemps", zones: ["C"], debut: "2027-04-03", reprise: "2027-04-19" },
  { nom: "Printemps", zones: ["A"], debut: "2027-04-10", reprise: "2027-04-26" },
  { nom: "Printemps", zones: ["B"], debut: "2027-04-17", reprise: "2027-05-03" },
  { nom: "Pont de l'Ascension", zones: TOUTES, debut: "2027-05-06", reprise: "2027-05-10" },
  { nom: "Été", zones: TOUTES, debut: "2027-07-03", reprise: "2027-09-02" },
  // 2027-2028
  { nom: "Toussaint", zones: TOUTES, debut: "2027-10-23", reprise: "2027-11-08" },
  { nom: "Noël", zones: TOUTES, debut: "2027-12-18", reprise: "2028-01-03" },
  { nom: "Hiver", zones: ["B"], debut: "2028-02-05", reprise: "2028-02-21" },
  { nom: "Hiver", zones: ["C"], debut: "2028-02-12", reprise: "2028-02-28", aConfirmer: true },
  { nom: "Hiver", zones: ["A"], debut: "2028-02-19", reprise: "2028-03-06", aConfirmer: true },
  { nom: "Printemps", zones: ["B"], debut: "2028-04-08", reprise: "2028-04-24" },
  { nom: "Printemps", zones: ["C"], debut: "2028-04-15", reprise: "2028-05-02" },
  { nom: "Printemps", zones: ["A"], debut: "2028-04-22", reprise: "2028-05-09" },
  { nom: "Pont de l'Ascension", zones: TOUTES, debut: "2028-05-25", reprise: "2028-05-29" },
  { nom: "Été", zones: TOUTES, debut: "2028-07-04", reprise: "2028-09-01", aConfirmer: true },
];

/** Dernier jour couvert par le calendrier : au-delà, rien n'est affirmé. */
export const CALENDRIER_CONNU_JUSQUA = "2028-08-31";

const jourAvant = (d: string) => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); };
const ecartJours = (de: string, a: string) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000);
const fr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Zones suivies en vacances un jour donné (AAAA-MM-JJ). */
export function zonesEnVacances(jour: string, calendrier: PeriodeScolaire[] = CALENDRIER_SCOLAIRE, zonesSuivies: Zone[] = ZONES_SUIVIES): Zone[] {
  const z = new Set<Zone>();
  for (const p of calendrier) if (jour >= p.debut && jour < p.reprise) p.zones.forEach((x) => z.add(x));
  return (["A", "B", "C"] as Zone[]).filter((x) => z.has(x) && zonesSuivies.includes(x));
}

export interface VacancesSemaine {
  nom: string;
  zones: Zone[];
  debut: string;
  /** Dernier jour de vacances. */
  fin: string;
  /** Jours de la semaine affichée couverts (0 à 7). */
  joursDansLaSemaine: number;
  aConfirmer: boolean;
  /** Texte court : « Zones A et C · Hiver du 13/02 au 28/02 ». */
  libelle: string;
}

/** Libellé des zones d'une période ; « Toutes les zones » quand elle les couvre toutes. */
const listeZones = (z: Zone[], toutes: boolean) => toutes ? "Toutes les zones" : z.map((x) => NOM_ZONE[x]).join(" et ");
/** Zones suivies d'une période (vide : période à ne pas montrer). */
const suiviesDe = (p: PeriodeScolaire, zonesSuivies: Zone[]) => p.zones.filter((z) => zonesSuivies.includes(z));

/**
 * Périodes qui touchent la semaine (sept jours, AAAA-MM-JJ, lundi → dimanche),
 * les zones d'une même période regroupées quand leurs dates sont identiques.
 */
export function vacancesDeLaSemaine(jours: string[], calendrier: PeriodeScolaire[] = CALENDRIER_SCOLAIRE, zonesSuivies: Zone[] = ZONES_SUIVIES): VacancesSemaine[] {
  const premier = jours[0], dernier = jours[jours.length - 1];
  return calendrier
    .filter((p) => p.debut <= dernier && jourAvant(p.reprise) >= premier && suiviesDe(p, zonesSuivies).length > 0)
    .sort((a, b) => a.debut.localeCompare(b.debut) || a.zones.join().localeCompare(b.zones.join()))
    .map((p) => {
      const fin = jourAvant(p.reprise);
      const couverts = jours.filter((j) => j >= p.debut && j <= fin).length;
      return {
        nom: p.nom, zones: suiviesDe(p, zonesSuivies), debut: p.debut, fin, joursDansLaSemaine: couverts, aConfirmer: !!p.aConfirmer,
        libelle: `${listeZones(suiviesDe(p, zonesSuivies), p.zones.length === 3)} · ${p.nom} du ${fr(p.debut)} au ${fr(fin)}${p.aConfirmer ? " (à confirmer)" : ""}`,
      };
    });
}

/** Prochaines vacances après `jour` (pour une semaine sans vacances) : la plus proche d'une zone suivie. */
export function prochainesVacances(jour: string, calendrier: PeriodeScolaire[] = CALENDRIER_SCOLAIRE, depuis = jour, zonesSuivies: Zone[] = ZONES_SUIVIES) {
  const suivantes = calendrier.filter((p) => p.debut > jour && suiviesDe(p, zonesSuivies).length > 0).sort((a, b) => a.debut.localeCompare(b.debut));
  if (!suivantes.length) return null;
  const p = suivantes[0];
  // Délai compté depuis `depuis` (le lundi de la semaine affichée).
  const semaines = Math.round(ecartJours(depuis, p.debut) / 7);
  return { nom: p.nom, zones: suiviesDe(p, zonesSuivies), debut: p.debut, semaines, libelle: `${listeZones(suiviesDe(p, zonesSuivies), p.zones.length === 3)} · ${p.nom} à partir du ${fr(p.debut)}${semaines >= 1 ? ` (dans ${semaines} semaine${semaines > 1 ? "s" : ""})` : ""}` };
}

export interface JourCalendrier {
  /** AAAA-MM-JJ. */
  jour: string;
  /** Jour du mois affiché (sinon : fin du mois précédent ou début du suivant). */
  duMois: boolean;
  zones: Zone[];
  /** Nom des vacances (« Noël »…), pour l'infobulle. */
  vacances: string | null;
}

/**
 * Grille d'un mois pour le petit calendrier « Aller à une date » du planning
 * (demande du 15/12/2026) : semaines du lundi au dimanche, zones suivies en
 * vacances chaque jour. `mois` de 1 à 12.
 */
export function grilleMois(annee: number, mois: number, calendrier: PeriodeScolaire[] = CALENDRIER_SCOLAIRE, zonesSuivies: Zone[] = ZONES_SUIVIES): JourCalendrier[][] {
  const premier = new Date(Date.UTC(annee, mois - 1, 1, 12));
  const decalage = (premier.getUTCDay() + 6) % 7;
  const t = new Date(premier);
  t.setUTCDate(1 - decalage);
  const semaines: JourCalendrier[][] = [];
  do {
    const semaine: JourCalendrier[] = [];
    for (let i = 0; i < 7; i++) {
      const jour = t.toISOString().slice(0, 10);
      const zones = zonesEnVacances(jour, calendrier, zonesSuivies);
      const p = zones.length ? calendrier.find((x) => jour >= x.debut && jour < x.reprise && x.zones.some((z) => zones.includes(z))) : null;
      semaine.push({ jour, duMois: t.getUTCMonth() === mois - 1, zones, vacances: p ? p.nom : null });
      t.setUTCDate(t.getUTCDate() + 1);
    }
    semaines.push(semaine);
  } while (t.getUTCMonth() === mois - 1);
  return semaines;
}

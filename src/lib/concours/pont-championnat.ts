// =============================================================================
// Pont avec le championnat de la Manche (application à part, championnat-manche/)
// -----------------------------------------------------------------------------
// Par copier-coller d'un petit texte (pas de lien entre les deux bases) :
//  - « Copier pour le championnat » : les équipes engagées à ce concours (ou
//    toutes celles de la saison), avec cavaliers et poneys → « Mes équipes » du
//    championnat les reprend (format championnat-manche/equipes@1) ;
//  - « Coller les horaires du championnat » : les passages copiés depuis
//    « Ma journée » du championnat (format championnat-manche/horaires@1) posent
//    l'heure et la durée de chaque équipe dans l'organisation du concours.
// Logique pure, testée par tests/unit/pont-championnat.test.ts.
// =============================================================================

import { categorieAuConcours, type ResultatConcours, type SaisonPonyGames } from "./saisons";
import { engagerEquipes, minutes, poserDuree, poserHeure } from "./saison-organisation";

export const FORMAT_EQUIPES = "championnat-manche/equipes@1";
export const FORMAT_HORAIRES = "championnat-manche/horaires@1";

const cle = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Texte à coller dans « Mes équipes » du championnat. */
export function exporterPourChampionnat(s: SaisonPonyGames, r: ResultatConcours): string {
  const engagements = r.engagements ?? [];
  const ids = engagements.length ? engagements.map((g) => g.equipeId) : s.equipes.map((e) => e.id);
  const equipes = ids.map((id) => s.equipes.find((e) => e.id === id)).filter((e): e is NonNullable<typeof e> => !!e).map((e) => {
    const g = engagements.find((x) => x.equipeId === e.id);
    const cav = e.cavalierIds.map((cid) => s.cavaliers.find((c) => c.id === cid)).filter((c): c is NonNullable<typeof c> => !!c);
    const { categorie, indice } = categorieAuConcours(r, e);
    return {
      nom: e.nom, categorie, indice,
      cavaliers: cav.map((c) => [c.prenom, c.nom].filter(Boolean).join(" ").trim()),
      poneys: cav.map((c) => g?.poneys?.[c.id] || ""),
    };
  });
  return JSON.stringify({ format: FORMAT_EQUIPES, equipes });
}

export interface ResultatCollage {
  concours: ResultatConcours;
  posees: string[];
  /** Équipes du championnat introuvables dans la saison (nom différent). */
  inconnues: string[];
  /** Tours suivants d'une équipe (le logiciel du club ne garde qu'un horaire par équipe). */
  autresTours: string[];
  erreur?: string;
}

/** Applique les horaires copiés depuis « Ma journée » du championnat. */
export function appliquerHorairesChampionnat(s: SaisonPonyGames, r: ResultatConcours, texte: string): ResultatCollage {
  const vide = { concours: r, posees: [], inconnues: [], autresTours: [] };
  let d: { format?: string; passages?: { equipe: string; debut: string; fin: string; tour?: number }[] };
  try { d = JSON.parse(texte.trim()); } catch { return { ...vide, erreur: "Texte non reconnu : utilisez « Copier pour le logiciel du club » dans Ma journée du championnat." }; }
  if (d.format !== FORMAT_HORAIRES || !Array.isArray(d.passages)) return { ...vide, erreur: "Ce texte ne vient pas de « Ma journée » du championnat." };
  let c = r;
  const posees: string[] = [], inconnues: string[] = [], autresTours: string[] = [], vues = new Set<string>();
  for (const p of [...d.passages].sort((a, b) => (minutes(a.debut) ?? 0) - (minutes(b.debut) ?? 0))) {
    const e = s.equipes.find((x) => cle(x.nom) === cle(p.equipe));
    if (!e) { if (!inconnues.includes(p.equipe)) inconnues.push(p.equipe); continue; }
    if (vues.has(e.id)) { autresTours.push(`${e.nom} à ${p.debut}`); continue; }
    vues.add(e.id);
    if (!(c.engagements ?? []).some((g) => g.equipeId === e.id)) c = engagerEquipes(s, c, [e.id]);
    c = poserHeure(c, e.id, p.debut);
    const duree = (minutes(p.fin) ?? 0) - (minutes(p.debut) ?? 0);
    if (duree > 0) c = poserDuree(s, c, e.id, duree);
    posees.push(`${e.nom} à ${p.debut}`);
  }
  return { concours: c, posees, inconnues, autresTours };
}

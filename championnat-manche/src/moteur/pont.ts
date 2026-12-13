/**
 * Pont avec le logiciel d'un club (Agon : « Saisons de Pony Games »), par
 * copier-coller d'un petit texte : pas de lien entre les deux bases.
 *
 *  - equipes@1 : le logiciel du club copie ses équipes (nom, catégorie, indice,
 *    cavaliers, poneys) → « Mes équipes » du championnat les reprend ;
 *  - horaires@1 : « Ma journée » copie les passages du club (équipe, heures,
 *    piste) → le logiciel du club pose les heures de passage.
 *
 * Aucun import d'application : testé par tests/unit/championnat-pont.test.ts.
 */
import type { EquipeSaisie } from "./preparation";
import type { LigneSession } from "./journee";

export const FORMAT_EQUIPES = "championnat-manche/equipes@1";
export const FORMAT_HORAIRES = "championnat-manche/horaires@1";

export interface EquipeExportee { nom: string; categorie: string; indice?: string; cavaliers: string[]; poneys: string[] }

const cle = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Épreuve du règlement d'après la catégorie et l'indice écrits dans le logiciel
 * du club (« Paire minime », « Club 2 »…). null = à choisir à la main.
 */
export function epreuveDepuisCategorie(categorie: string, indice = ""): string | null {
  const c = cle(categorie), i = cle(indice);
  const paire = /paire/.test(c);
  if (/elite/.test(i) || /elite/.test(c)) return paire ? "paire-elite" : "indice1";
  if (/\b1\b/.test(i)) return paire ? "paire-i1" : "indice1";
  if (/decouverte|serie ?4/.test(c)) return "serie4";
  if (/serie ?5/.test(c)) return "serie5";
  if (paire) {
    if (/poussin/.test(c)) return "paire-p2";
    if (/benjamin|minime/.test(c)) return "paire-bm2";
    if (/cadet|junior|open|senior|club/.test(c)) return "paire-cjc2";
    return null;
  }
  if (/poussin/.test(c)) return "poussins";
  if (/benjamin/.test(c)) return "benjamins";
  if (/minime/.test(c)) return "minimes";
  if (/cadet/.test(c)) return "cadets";
  if (/junior/.test(c)) return "juniors";
  if (/open|senior|club|adulte/.test(c)) return "club";
  return null;
}

/** Texte collé depuis le logiciel du club → équipes du championnat (années de naissance à compléter, ou par la mémoire). */
export function importerEquipesClub(texte: string, ouvertes: string[], nouvelId: () => string): { equipes: EquipeSaisie[]; ignorees: string[]; erreur?: string } {
  let donnees: { format?: string; equipes?: EquipeExportee[] };
  try { donnees = JSON.parse(texte.trim()); } catch { return { equipes: [], ignorees: [], erreur: "Texte non reconnu : utilisez « Copier pour le championnat » dans le logiciel du club." }; }
  if (donnees.format !== FORMAT_EQUIPES || !Array.isArray(donnees.equipes)) return { equipes: [], ignorees: [], erreur: "Ce texte ne vient pas de « Copier pour le championnat »." };
  const equipes: EquipeSaisie[] = [], ignorees: string[] = [];
  for (const e of donnees.equipes) {
    const ep = epreuveDepuisCategorie(String(e.categorie || ""), String(e.indice || ""));
    if (!ep || !ouvertes.includes(ep)) { ignorees.push(`${e.nom} (${[e.categorie, e.indice].filter(Boolean).join(", ")}${ep ? " : épreuve non ouverte" : " : épreuve à choisir"})`); continue; }
    const cav = (e.cavaliers || []).map(String);
    equipes.push({ id: nouvelId(), epreuveId: ep, nom: String(e.nom || "").trim(), cavaliers: cav.map((nom) => ({ nom, naissance: null })), poneys: cav.map((_, k) => String(e.poneys?.[k] || "")) });
  }
  return { equipes, ignorees };
}

/** Passages du club (« Ma journée ») → texte à coller dans le logiciel du club. */
export function exporterHorairesClub(sessions: LigneSession[], concours: { nom: string; date: string }): string {
  return JSON.stringify({
    format: FORMAT_HORAIRES, concours: { nom: concours.nom, date: concours.date },
    passages: sessions.flatMap((s) => s.passages.map((p) => ({ equipe: p.equipe, epreuves: s.epreuveIds, tour: s.tour, piste: s.piste, debut: p.debut, fin: p.fin, echauffement: p.echauffement, preparation: p.prepa }))),
  });
}

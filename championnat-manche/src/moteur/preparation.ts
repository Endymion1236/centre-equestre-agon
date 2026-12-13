/**
 * Des données saisies dans l'application (clubs, concours, engagements) aux
 * entrées du moteur des horaires, et retour : trajets, épreuves ouvertes,
 * équipes, vérification du règlement, montants d'engagement, fiches par club.
 *
 * Un cavalier ou un poney est identifié par son club et son nom : la « Léa »
 * d'Agon et celle de Saint-Lô sont deux personnes ; « Caramel » écrit
 * « caramel » dans une autre équipe du même club reste le même poney.
 *
 * Aucun import d'application : testé par tests/unit/championnat-horaires.test.ts.
 */
import { genererHoraires, type CategorieConcours, type ClubConcours, type EquipeEngagee, type Horaires, type ReglesConcours } from "./horaires";
import { EPREUVES_2026_2027, LIGNES_PAR_DEFAUT, MATURITE_EPREUVES, MAX_PARTICIPATIONS_PAR_DEFAUT, TARIFS_2026_2027, verifierEngagements, type AlerteEngagement, type EpreuveReglement } from "./reglement";

// ── Ce qui est rangé dans la base ────────────────────────────────────────

export interface Club {
  id: string;
  nom: string;
  commune?: string;
  /** Position (Base Adresse Nationale), pour le temps de trajet. */
  lat?: number | null;
  lon?: number | null;
  /** Adresses des personnes qui gèrent le club dans l'application. */
  responsables: string[];
}

export interface EpreuveOuverte {
  id: string;
  dureeMin: number;
  passagesParEquipe: number;
  /** Session partagée avec les épreuves du même groupe (vide = seule). */
  groupe?: string;
}

export interface Concours {
  id: string;
  nom: string;
  /** AAAA-MM-JJ */
  date: string;
  clubHoteId: string;
  debut: string;
  pistes: number;
  /** Lignes par défaut (et des pistes non précisées). */
  lignes: number;
  /** Lignes de chaque piste quand elles diffèrent (piste 1, piste 2…). */
  lignesParPiste?: number[];
  /** Dimensions de chaque piste en mètres (les grands vont sur les plus grandes). */
  dimensionsPistes?: { longueur?: number | null; largeur?: number | null }[];
  pause?: { debut: string; fin: string } | null;
  echauffementMin: number;
  reposPoneyMin: number;
  maxPassagesPoney: number;
  departAuPlusTot: string;
  installationMin: number;
  /** Participations d'un cavalier dans la journée (3 par défaut). */
  maxParticipations?: number;
  epreuves: EpreuveOuverte[];
  /** Jeux de chaque épreuve, un par ligne (règlement : communiqués le mercredi qui précède). */
  jeux?: Record<string, string>;
  /** Temps de trajet corrigés à la main (minutes), par club. */
  trajetsManuels?: Record<string, number>;
  statut: "inscriptions" | "clos" | "publie";
  /** Date limite d'engagement (règlement : le lundi qui précède). */
  dateLimite?: string;
}

export interface CavalierSaisi { nom: string; naissance?: number | null }
export interface EquipeSaisie {
  id: string;
  epreuveId: string;
  nom: string;
  cavaliers: CavalierSaisi[];
  poneys: string[];
}
export interface Engagement { clubId: string; equipes: EquipeSaisie[] }

// ── Réglages d'un nouveau concours ───────────────────────────────────────

export function concoursParDefaut(p: { id: string; nom: string; date: string; clubHoteId: string }): Concours {
  return {
    ...p, debut: "09:00", pistes: 1, lignes: LIGNES_PAR_DEFAUT, pause: { debut: "12:30", fin: "13:30" },
    echauffementMin: 30, reposPoneyMin: 30, maxPassagesPoney: 3, departAuPlusTot: "06:30", installationMin: 60,
    maxParticipations: MAX_PARTICIPATIONS_PAR_DEFAUT,
    epreuves: EPREUVES_2026_2027.map((e) => ({ id: e.id, dureeMin: e.dureeMin, passagesParEquipe: 1 })),
    statut: "inscriptions",
  };
}

/** Le lundi qui précède la date du concours (date limite des engagements, règlement p. 4). */
export function lundiPrecedent(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  if (isNaN(d.getTime())) return "";
  const recul = ((d.getUTCDay() + 6) % 7) || 7; // lundi = 0 ; un concours le lundi → le lundi d'avant
  d.setUTCDate(d.getUTCDate() - recul);
  return d.toISOString().slice(0, 10);
}

// ── Trajets ──────────────────────────────────────────────────────────────

/** Minutes de route approchées entre deux points : vol d'oiseau × 1,3, à 65 km/h, arrondies à 5 min. */
export function trajetEstime(a: { lat?: number | null; lon?: number | null }, b: { lat?: number | null; lon?: number | null }): number | null {
  if (a.lat == null || a.lon == null || b.lat == null || b.lon == null) return null;
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  const km = 2 * R * Math.asin(Math.sqrt(h)) * 1.3;
  return Math.round((km / 65) * 60 / 5) * 5;
}

/** Temps de trajet de chaque club vers le lieu (le club qui accueille : 0), corrections manuelles d'abord. */
export function trajetsDuConcours(concours: Concours, clubs: Club[]): Record<string, number> {
  const hote = clubs.find((c) => c.id === concours.clubHoteId);
  const res: Record<string, number> = {};
  for (const c of clubs) {
    const manuel = concours.trajetsManuels?.[c.id];
    res[c.id] = manuel != null && Number.isFinite(manuel) ? manuel
      : c.id === concours.clubHoteId ? 0
      : (hote ? trajetEstime(c, hote) : null) ?? 60;
  }
  return res;
}

// ── Vers le moteur ───────────────────────────────────────────────────────

const cle = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
/** Identifiant d'un cavalier ou d'un poney dans le moteur : club + nom sans accents ni majuscules. */
export const identite = (clubId: string, nom: string) => `${clubId}:${cle(nom)}`;

/** Lignes de chaque piste du concours (la valeur commune pour une piste non précisée). */
export function lignesDesPistes(concours: Pick<Concours, "pistes" | "lignes" | "lignesParPiste">): number[] {
  return Array.from({ length: Math.max(1, concours.pistes) }, (_, i) => Math.max(1, concours.lignesParPiste?.[i] ?? concours.lignes));
}

/**
 * Taille comparée des pistes : la surface quand longueur et largeur sont
 * connues pour toutes, sinon le nombre de lignes (une piste à 5 lignes est plus
 * large qu'une à 3).
 */
export function taillesDesPistes(concours: Pick<Concours, "pistes" | "lignes" | "lignesParPiste" | "dimensionsPistes">): number[] {
  const n = Math.max(1, concours.pistes);
  const dims = Array.from({ length: n }, (_, i) => concours.dimensionsPistes?.[i]);
  if (dims.every((d) => d?.longueur && d?.largeur)) return dims.map((d) => d!.longueur! * d!.largeur!);
  return lignesDesPistes(concours);
}

export function epreuvesDuConcours(concours: Concours, reglement: EpreuveReglement[] = EPREUVES_2026_2027): CategorieConcours[] {
  const lignesMax = Math.max(...lignesDesPistes(concours));
  return concours.epreuves.map((o) => {
    const r = reglement.find((e) => e.id === o.id);
    return { id: o.id, nom: r?.nom || o.id, maturite: MATURITE_EPREUVES[o.id] ?? 0.5, couloirs: lignesMax, dureeMin: o.dureeMin, passagesParEquipe: Math.max(1, o.passagesParEquipe), groupe: o.groupe?.trim() || undefined };
  });
}

export function entreeMoteur(concours: Concours, clubs: Club[], engagements: Engagement[]) {
  const trajets = trajetsDuConcours(concours, clubs);
  const engages = new Set(engagements.filter((e) => e.equipes.length).map((e) => e.clubId));
  const clubsMoteur: ClubConcours[] = clubs.filter((c) => engages.has(c.id)).map((c) => ({ id: c.id, nom: c.nom, trajetMin: trajets[c.id] ?? 0 }));
  const ouvertes = new Set(concours.epreuves.map((e) => e.id));
  const equipes: EquipeEngagee[] = engagements.flatMap((g) => g.equipes.filter((q) => ouvertes.has(q.epreuveId)).map((q) => ({
    id: `${g.clubId}/${q.id}`,
    clubId: g.clubId,
    categorieId: q.epreuveId,
    nom: q.nom,
    cavaliers: q.cavaliers.map((c) => c.nom).filter((n) => n.trim()).map((n) => identite(g.clubId, n)),
    poneys: q.poneys.filter((p) => p.trim()).map((p) => identite(g.clubId, p)),
  })));
  const regles: ReglesConcours = {
    debut: concours.debut, pistes: concours.pistes, lignesParPiste: lignesDesPistes(concours), taillesPistes: taillesDesPistes(concours), pause: concours.pause || null,
    echauffementMin: concours.echauffementMin, reposPoneyMin: concours.reposPoneyMin, maxPassagesPoney: concours.maxPassagesPoney,
    departAuPlusTot: concours.departAuPlusTot, installationMin: concours.installationMin,
  };
  return { clubs: clubsMoteur, categories: epreuvesDuConcours(concours), equipes, regles };
}

/** Les horaires du concours, avec des messages où les identifiants « club:nom » redeviennent lisibles. */
export function calculerHoraires(concours: Concours, clubs: Club[], engagements: Engagement[], essais = 300): Horaires {
  const entree = entreeMoteur(concours, clubs, engagements);
  const h = genererHoraires({ ...entree, essais });
  return { ...h, alertes: h.alertes.map((a) => ({ ...a, message: nomsLisibles(a.message, engagements, clubs) })) };
}

/** Remplace les identifiants « club:nom » du moteur par « Nom (Club) », tels qu'ils ont été saisis. */
export function nomsLisibles(texte: string, engagements: Engagement[], clubs: Club[]): string {
  const table = new Map<string, string>();
  const nomClub = new Map(clubs.map((c) => [c.id, c.nom]));
  for (const g of engagements) for (const q of g.equipes) {
    for (const c of q.cavaliers) if (c.nom.trim() && !table.has(identite(g.clubId, c.nom))) table.set(identite(g.clubId, c.nom), `${c.nom.trim()} (${nomClub.get(g.clubId) || g.clubId})`);
    for (const p of q.poneys) if (p.trim() && !table.has(identite(g.clubId, p))) table.set(identite(g.clubId, p), `${p.trim()} (${nomClub.get(g.clubId) || g.clubId})`);
  }
  let res = texte;
  for (const [id, nom] of [...table.entries()].sort((a, b) => b[0].length - a[0].length)) res = res.split(id).join(nom);
  return res;
}

// ── Règlement, montants, fiches ──────────────────────────────────────────

/** Règlement vérifié pour un club : participations, âges, effectifs (les épreuves non ouvertes sont signalées). */
export function verifierClub(concours: Concours, engagement: Engagement): AlerteEngagement[] {
  const ouvertes = new Set(concours.epreuves.map((e) => e.id));
  const naissances: Record<string, number | undefined> = {};
  for (const q of engagement.equipes) for (const c of q.cavaliers) if (c.naissance) naissances[c.nom.trim()] = c.naissance;
  const alertes = verifierEngagements(
    engagement.equipes.map((q) => ({ id: q.id, nom: q.nom, categorieId: q.epreuveId, cavaliers: q.cavaliers.map((c) => c.nom.trim()) })),
    EPREUVES_2026_2027, naissances, concours.maxParticipations ?? MAX_PARTICIPATIONS_PAR_DEFAUT);
  for (const q of engagement.equipes) if (!ouvertes.has(q.epreuveId))
    alertes.push({ niveau: "bloquant", message: `« ${q.nom} » : cette épreuve n'est pas ouverte sur ce concours.` });
  for (const q of engagement.equipes) {
    const vus = new Map<string, number>();
    for (const p of q.poneys.map(cle).filter(Boolean)) vus.set(p, (vus.get(p) || 0) + 1);
    for (const [p, n] of vus) if (n > 1) alertes.push({ niveau: "bloquant", message: `« ${q.nom} » : le poney ${p} est noté ${n} fois dans la même équipe.` });
  }
  alertes.push(...alertesHomonymes(engagement));
  return alertes;
}

/**
 * Homonymes (demande de Nicolas du 13/12/2026) : un même nom = une même personne
 * pour le calcul. Deux années de naissance pour un même nom trahissent deux
 * cavaliers distincts ; un prénom seul expose à la confusion.
 */
export function alertesHomonymes(engagement: Engagement): AlerteEngagement[] {
  const annees = new Map<string, { nom: string; ans: Set<number> }>();
  const prenomsSeuls = new Map<string, string>();
  for (const q of engagement.equipes) for (const c of q.cavaliers) {
    const nom = c.nom.trim(); if (!nom) continue;
    const k = cle(nom);
    const v = annees.get(k) || annees.set(k, { nom, ans: new Set() }).get(k)!;
    if (c.naissance) v.ans.add(c.naissance);
    if (!/\s/.test(nom) && !prenomsSeuls.has(k)) prenomsSeuls.set(k, nom);
  }
  const res: AlerteEngagement[] = [];
  for (const { nom, ans } of annees.values()) if (ans.size > 1)
    res.push({ niveau: "bloquant", message: `« ${nom} » est noté(e) né(e) en ${[...ans].sort().join(" et en ")} : s'il s'agit de deux cavaliers, écrivez leur nom de famille (ex. « ${nom} Martin ») ; sinon corrigez l'année.` });
  if (prenomsSeuls.size) {
    const liste = [...prenomsSeuls.values()].sort((a, b) => a.localeCompare(b, "fr"));
    res.push({ niveau: "attention", message: `Prénom seul pour ${liste.length > 4 ? `${liste.slice(0, 4).join(", ")}…` : liste.join(", ")} : écrivez « Prénom Nom » pour éviter qu'un homonyme soit pris pour la même personne (deux endroits à la fois).` });
  }
  return res;
}

/** Montants d'engagement d'un club (55 € l'équipe, 30 € la paire) et reversement à la finale. */
export function montantsClub(engagement: Engagement) {
  const format = new Map(EPREUVES_2026_2027.map((e) => [e.id, e.format]));
  let equipes = 0, paires = 0;
  for (const q of engagement.equipes) (format.get(q.epreuveId) === "paire" ? paires++ : equipes++);
  const t = TARIFS_2026_2027;
  return { equipes, paires, total: equipes * t.engagement.equipe + paires * t.engagement.paire, reversementFinale: equipes * t.reversementFinale.equipe + paires * t.reversementFinale.paire };
}

/** Noms déjà saisis par un club (cavaliers et poneys) : proposés à la saisie pour écrire pareil partout. */
export function nomsDuClub(engagement: Engagement | undefined) {
  // Une seule proposition par personne ou par poney : la première écriture rencontrée.
  const cav = new Map<string, { nom: string; naissance?: number | null }>(), pon = new Map<string, string>();
  for (const q of engagement?.equipes || []) {
    for (const c of q.cavaliers) if (c.nom.trim() && !cav.has(cle(c.nom))) cav.set(cle(c.nom), { nom: c.nom.trim(), naissance: c.naissance });
    for (const p of q.poneys) if (p.trim() && !pon.has(cle(p))) pon.set(cle(p), p.trim());
  }
  return { cavaliers: [...cav.values()], poneys: [...pon.values()].sort((a, b) => a.localeCompare(b, "fr")) };
}

/** Ce que voit un club une fois les horaires publiés : ses manches, dans l'ordre, avec ses équipes. */
export function ficheClub(h: Horaires, clubId: string, equipes: { id: string; nom: string; clubId: string; epreuveId: string }[]) {
  const miennes = new Set(equipes.filter((e) => e.clubId === clubId).map((e) => e.id));
  const nom = new Map(equipes.map((e) => [e.id, e]));
  return {
    bilan: h.clubs.find((c) => c.clubId === clubId) || null,
    manches: h.manches.filter((m) => m.equipeIds.some((id) => miennes.has(id))).map((m) => ({
      ...m,
      miennes: m.equipeIds.filter((id) => miennes.has(id)).map((id) => nom.get(id)?.nom || id),
      adversaires: m.equipeIds.filter((id) => !miennes.has(id)).length,
    })),
  };
}

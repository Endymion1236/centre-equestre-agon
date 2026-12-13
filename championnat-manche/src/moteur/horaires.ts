/**
 * Moteur des horaires d'un concours du championnat de la Manche (Pony Games).
 *
 * Demande de Nicolas du 13/12/2026 : un outil commun aux clubs pour créer
 * les horaires d'un concours « en fonction des cavaliers, des poneys, du
 * nombre de passages et de la distance des clubs ».
 *
 * Le format (réponses de Nicolas) :
 *   - une MANCHE réunit plusieurs équipes de la même catégorie, côte à côte
 *     dans des couloirs (souvent de clubs différents) ;
 *   - une équipe court `passagesParEquipe` manches dans la journée ;
 *   - le nombre de PISTES en parallèle se règle à chaque concours.
 *
 * Contraintes dures (jamais violées) :
 *   - une piste ne court qu'une manche à la fois, et rien pendant la pause ;
 *   - un club ne court pas avant d'être arrivé et installé
 *     (départ au plus tôt + temps de trajet + installation) ;
 *   - un cavalier ou un poney n'est pas à deux endroits : il est pris pendant
 *     l'échauffement et la manche ;
 *   - un poney se repose entre deux manches, et ne fait pas plus de
 *     `maxPassagesPoney` manches dans la journée ;
 *   - les manches d'une équipe se suivent dans l'ordre (tour 1, puis 2…).
 * Préférences (pesées dans le score, le moins est le mieux) :
 *   - les passages d'un même club sont regroupés (moins d'attente sur place) ;
 *   - les clubs éloignés finissent tôt (retour avant la nuit) ;
 *   - la journée finit tôt.
 *
 * Méthode : les équipes d'une catégorie sont réparties en manches (par tour,
 * en rapprochant les clubs de même éloignement), puis les manches sont
 * placées au plus tôt, piste par piste, dans un ordre de priorité ; on essaie
 * plusieurs ordres (tirage reproductible) et on garde le meilleur score.
 *
 * Aucun import : testé seul (tests/unit/championnat-horaires.test.ts dans
 * l'application du club, qui le fait tourner avec sa suite).
 */

// ── Données d'entrée ──────────────────────────────────────────────────────

export interface ClubConcours {
  id: string;
  nom: string;
  /** Temps de trajet du club jusqu'au lieu du concours, en minutes. */
  trajetMin: number;
}

export interface CategorieConcours {
  id: string;
  nom: string;
  /** Équipes côte à côte dans une manche (nombre de couloirs). */
  couloirs: number;
  /** Durée d'une manche, en minutes. */
  dureeMin: number;
  /** Manches courues par chaque équipe dans la journée. */
  passagesParEquipe: number;
  /**
   * Session partagée : les catégories qui portent le même `groupe` courent dans
   * les mêmes manches (règlement : « si plusieurs catégories jouent lors d'une
   * même session », chaque équipe reste classée dans sa catégorie). Absent =
   * la catégorie court seule.
   */
  groupe?: string;
  /**
   * Âge et niveau de l'épreuve, de 0 (les plus jeunes) à 1 (les grands) : les
   * plus jeunes vont de préférence sur les plus petites pistes.
   */
  maturite?: number;
}

export interface EquipeEngagee {
  id: string;
  clubId: string;
  categorieId: string;
  nom: string;
  /** Noms (ou identifiants) des cavaliers : un même nom = une même personne. */
  cavaliers: string[];
  /** Poneys de l'équipe ; un poney partagé par deux équipes porte le même nom dans les deux. */
  poneys: string[];
}

export interface ReglesConcours {
  /** Première manche possible (« 08:30 »). */
  debut: string;
  pistes: number;
  /** Pause du midi, sans manche (facultative). */
  pause?: { debut: string; fin: string } | null;
  /** Cavaliers et poneys pris avant chaque manche (échauffement). */
  echauffementMin: number;
  /** Repos d'un poney entre la fin d'une manche et l'échauffement de la suivante. */
  reposPoneyMin: number;
  maxPassagesPoney: number;
  /** Heure de départ du club la plus matinale qu'on accepte (« 06:30 »). */
  departAuPlusTot: string;
  /** Temps d'arrivée à la première manche : décharger, préparer, s'échauffer. */
  installationMin: number;
  /**
   * Lignes (couloirs) de chaque piste, si elles diffèrent : une manche ne va que
   * sur une piste qui a au moins autant de lignes que d'équipes. Absent = toutes
   * les pistes conviennent.
   */
  lignesParPiste?: number[];
  /**
   * Taille de chaque piste (surface en m², ou toute mesure comparable) : les
   * grands vont de préférence sur les plus grandes. Absent = pistes égales.
   */
  taillesPistes?: number[];
  /** Pas des horaires (5 min). */
  pasMin?: number;
  /** Poids des préférences (valeurs par défaut sinon). */
  poids?: Partial<PoidsScore>;
}

export interface PoidsScore {
  /** Par minute d'amplitude de la journée d'un club (première → dernière manche). */
  regrouper: number;
  /** Par minute de fin de journée d'un club, × (trajet / 60). */
  libererLoin: number;
  /** Par minute de fin du concours. */
  finConcours: number;
  /**
   * Minutes d'attente acceptées pour éviter la pire piste (les plus jeunes sur la
   * plus grande, ou l'inverse) : au-delà, la manche part quand même sur l'autre.
   */
  terrain: number;
}

const POIDS_DEFAUT: PoidsScore = { regrouper: 1, libererLoin: 0.6, finConcours: 0.5, terrain: 45 };

// ── Résultat ──────────────────────────────────────────────────────────────

export interface MancheHoraire {
  id: string;
  /** Première catégorie de la manche (la seule, sauf session partagée). */
  categorieId: string;
  /** Toutes les catégories courues dans la manche (session partagée). */
  categorieIds: string[];
  tour: number;
  /** 1, 2… dans la catégorie et le tour. */
  numero: number;
  piste: number;
  debut: string;
  fin: string;
  equipeIds: string[];
}

export interface BilanClub {
  clubId: string;
  /** Heure d'arrivée conseillée (installation avant la première manche). */
  arrivee: string | null;
  premiere: string | null;
  derniere: string | null;
  /** Fin de la dernière manche + trajet : retour approximatif. */
  retour: string | null;
  /** Sessions (manches) où le club court : il y fournit un juge et un placeur (règlement). */
  manches: number;
}

export interface Alerte {
  niveau: "bloquant" | "attention";
  message: string;
}

export interface Horaires {
  manches: MancheHoraire[];
  clubs: BilanClub[];
  alertes: Alerte[];
  /** Fin de la dernière manche. */
  fin: string | null;
  score: number;
}

// ── Heures ───────────────────────────────────────────────────────────────

export function enMinutes(h: string | undefined | null): number | null {
  const m = String(h || "").trim().match(/^(\d{1,2})[:h](\d{2})$/);
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return v >= 0 && v < 24 * 60 ? v : null;
}
export function enHeure(min: number): string {
  const m = Math.max(0, Math.round(min));
  return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

// ── Manches : répartition des équipes ────────────────────────────────────

interface MancheAPlacer {
  id: string;
  categorieId: string;
  categorieIds: string[];
  tour: number;
  numero: number;
  duree: number;
  equipes: EquipeEngagee[];
  /** Moyenne de l'âge des épreuves de ses équipes (0 jeunes → 1 grands), si connu. */
  maturite?: number;
}

/** n équipes en manches de ≤ c couloirs, de tailles équilibrées (7 en 4 couloirs → 4 + 3). */
export function taillesManches(n: number, c: number): number[] {
  if (n <= 0) return [];
  const nb = Math.ceil(n / Math.max(1, c));
  const base = Math.floor(n / nb), reste = n % nb;
  return Array.from({ length: nb }, (_, i) => base + (i < reste ? 1 : 0));
}

/**
 * n équipes découpées au rythme des pistes (5 lignes puis 3 lignes puis 5…), pour
 * que chaque piste reçoive des manches à sa taille ; la dernière manche ne reste
 * pas seule (au moins 2 équipes quand c'est possible).
 */
export function taillesSelonMotif(n: number, motif: number[]): number[] {
  const m = motif.filter((x) => x > 0);
  if (n <= 0) return [];
  if (!m.length) return [n];
  const res: number[] = [];
  let reste = n, i = 0;
  while (reste > 0) { const t = Math.min(reste, m[i % m.length]); res.push(t); reste -= t; i++; }
  if (res.length > 1 && res[res.length - 1] < 2) {
    const k = res.indexOf(Math.max(...res.slice(0, -1)));
    if (res[k] > 2) { res[k]--; res[res.length - 1]++; }
  }
  return res;
}

/**
 * Manches de chaque catégorie et de chaque tour. Les équipes sont rangées par
 * éloignement de leur club (les plus proches d'abord), puis découpées : une
 * manche réunit des clubs d'éloignement voisin, qui peuvent courir à la même
 * heure. D'un tour à l'autre, l'ordre est décalé pour varier les adversaires.
 */
export function composerManches(categories: CategorieConcours[], equipes: EquipeEngagee[], clubs: ClubConcours[], alea?: () => number, motif?: number[]): MancheAPlacer[] {
  const trajet = new Map(clubs.map((c) => [c.id, c.trajetMin]));
  const res: MancheAPlacer[] = [];
  // Sessions : les catégories d'un même groupe courent ensemble, les autres seules.
  const sessions = new Map<string, CategorieConcours[]>();
  for (const cat of categories) {
    const cle = cat.groupe ? `g:${cat.groupe}` : `c:${cat.id}`;
    (sessions.get(cle) || sessions.set(cle, []).get(cle)!).push(cat);
  }
  for (const [cle, cats] of sessions) {
    const ids = new Set(cats.map((c) => c.id));
    const rangCat = new Map(cats.map((c, i) => [c.id, i]));
    const liste = equipes.filter((e) => ids.has(e.categorieId))
      .sort((a, b) => (trajet.get(a.clubId) ?? 0) - (trajet.get(b.clubId) ?? 0) || a.clubId.localeCompare(b.clubId)
        || (rangCat.get(a.categorieId)! - rangCat.get(b.categorieId)!) || a.id.localeCompare(b.id));
    if (!liste.length) continue;
    // Une session partagée prend les couloirs du plus petit et la durée du plus long.
    const couloirs = Math.min(...cats.map((c) => c.couloirs));
    const duree = Math.max(...cats.map((c) => c.dureeMin));
    const passages = Math.max(...cats.map((c) => Math.max(1, c.passagesParEquipe)));
    const base = cats.length === 1 ? cats[0].id : cle.slice(2);
    const decoupe = (n: number) => (motif && motif.length > 1 ? taillesSelonMotif(n, motif.map((x) => Math.min(x, couloirs))) : taillesManches(n, couloirs));
    const tailles = decoupe(liste.length);
    for (let tour = 1; tour <= passages; tour++) {
      // Décalage d'une demi-manche par tour : les voisins changent, l'éloignement reste proche.
      // Avec `alea` (recherche), le décalage des tours suivants est tiré au sort.
      const decal = tour === 1 || tailles.length < 2 ? 0
        : alea ? Math.floor(alea() * liste.length)
        : Math.floor(((tour - 1) * tailles[0]) / 2) % liste.length;
      // Une équipe qui court moins de tours que la session s'arrête à ses tours.
      const ordre = [...liste.slice(decal), ...liste.slice(0, decal)]
        .filter((e) => tour <= Math.max(1, cats.find((c) => c.id === e.categorieId)!.passagesParEquipe));
      const taillesTour = tour === 1 ? tailles : decoupe(ordre.length);
      let i = 0;
      taillesTour.forEach((t, k) => {
        const membres = ordre.slice(i, i + t);
        const catIds = [...new Set(membres.map((e) => e.categorieId))];
        const ages = membres.map((e) => cats.find((c) => c.id === e.categorieId)?.maturite).filter((x): x is number => x != null);
        const maturite = ages.length ? ages.reduce((a, b) => a + b, 0) / ages.length : undefined;
        res.push({ id: `${base}-t${tour}-m${k + 1}`, categorieId: catIds[0], categorieIds: catIds, tour, numero: k + 1, duree, equipes: membres, maturite });
        i += t;
      });
    }
  }
  return res;
}

// ── Placement ────────────────────────────────────────────────────────────

/** Tirage reproductible (mulberry32). */
function hasard(graine: number) {
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Occupation { debut: number; fin: number }
const chevauche = (a: Occupation, b: Occupation) => a.debut < b.fin && b.debut < a.fin;

interface Essai { places: { m: MancheAPlacer; piste: number; debut: number }[]; nonPlacees: MancheAPlacer[]; ecartTerrain: number }

/**
 * Rang de chaque piste de 0 (la plus petite) à 1 (la plus grande) ; null si
 * toutes les pistes sont de même taille (pas de préférence).
 */
export function rangsPistes(tailles: number[] | undefined, pistes: number): number[] | null {
  if (!tailles) return null;
  const t = Array.from({ length: Math.max(1, pistes) }, (_, i) => tailles[i] ?? 0);
  const distinctes = [...new Set(t)].sort((a, b) => a - b);
  if (distinctes.length < 2) return null;
  return t.map((x) => distinctes.indexOf(x) / (distinctes.length - 1));
}

function placer(ordre: MancheAPlacer[], regles: ReglesConcours, arriveeClub: Map<string, number>, poids: PoidsScore = POIDS_DEFAUT): Essai {
  const rangs = rangsPistes(regles.taillesPistes, regles.pistes);
  let ecartTerrain = 0;
  const pas = regles.pasMin || 5;
  const debut0 = enMinutes(regles.debut) ?? 8 * 60;
  const pause = regles.pause ? { debut: enMinutes(regles.pause.debut) ?? 0, fin: enMinutes(regles.pause.fin) ?? 0 } : null;
  const finPiste = Array.from({ length: Math.max(1, regles.pistes) }, () => debut0);
  const cav = new Map<string, Occupation[]>();
  const pon = new Map<string, Occupation[]>();
  const finTourEquipe = new Map<string, number>(); // équipe → fin de sa dernière manche placée
  const places: Essai["places"] = [];
  const nonPlacees: MancheAPlacer[] = [];
  const LIMITE = 23 * 60;

  for (const m of ordre) {
    // Au plus tôt : arrivée des clubs, tour précédent de chaque équipe (+ repos).
    let auPlusTot = debut0;
    for (const e of m.equipes) {
      auPlusTot = Math.max(auPlusTot, arriveeClub.get(e.clubId) ?? debut0);
      const prec = finTourEquipe.get(e.id);
      if (prec !== undefined) auPlusTot = Math.max(auPlusTot, prec + regles.reposPoneyMin + regles.echauffementMin);
    }
    auPlusTot = Math.ceil(auPlusTot / pas) * pas;
    let meilleur: { piste: number; debut: number; cout: number; ecart: number } | null = null;
    for (let p = 0; p < finPiste.length; p++) {
      if (m.equipes.length > (regles.lignesParPiste?.[p] ?? Infinity)) continue; // piste trop étroite
      let t = Math.max(auPlusTot, Math.ceil(finPiste[p] / pas) * pas);
      while (t + m.duree <= LIMITE) {
        const fen = { debut: t, fin: t + m.duree };
        if (pause && chevauche(fen, pause)) { t = Math.ceil(pause.fin / pas) * pas; continue; }
        const pris = { debut: t - regles.echauffementMin, fin: t + m.duree };
        const priseP = { debut: t - regles.echauffementMin, fin: t + m.duree + regles.reposPoneyMin };
        const conflit = m.equipes.some((e) =>
          e.cavaliers.some((c) => (cav.get(c) || []).some((o) => chevauche(o, pris)))
          || e.poneys.some((po) => (pon.get(po) || []).some((o) => chevauche(o, priseP))));
        if (!conflit) break;
        t += pas;
      }
      if (t + m.duree > LIMITE) continue;
      // Les grands sur les grandes pistes : écart d'âge et de taille converti en minutes d'attente.
      const ecart = rangs && m.maturite != null ? Math.abs(m.maturite - rangs[p]) * poids.terrain : 0;
      const cout = t + ecart;
      if (!meilleur || cout < meilleur.cout || (cout === meilleur.cout && t < meilleur.debut)) meilleur = { piste: p, debut: t, cout, ecart };
    }
    if (!meilleur) { nonPlacees.push(m); continue; }
    const { piste, debut } = meilleur;
    ecartTerrain += meilleur.ecart;
    finPiste[piste] = debut + m.duree;
    for (const e of m.equipes) {
      for (const c of e.cavaliers) (cav.get(c) || cav.set(c, []).get(c)!).push({ debut: debut - regles.echauffementMin, fin: debut + m.duree });
      for (const po of e.poneys) (pon.get(po) || pon.set(po, []).get(po)!).push({ debut: debut - regles.echauffementMin, fin: debut + m.duree + regles.reposPoneyMin });
      finTourEquipe.set(e.id, debut + m.duree);
    }
    places.push({ m, piste, debut });
  }
  return { places, nonPlacees, ecartTerrain };
}

function scoreEssai(e: Essai, clubs: ClubConcours[], poids: PoidsScore): number {
  if (e.nonPlacees.length) return Number.POSITIVE_INFINITY;
  let score = 0, finMax = 0;
  for (const c of clubs) {
    const miennes = e.places.filter((p) => p.m.equipes.some((q) => q.clubId === c.id));
    if (!miennes.length) continue;
    const debut = Math.min(...miennes.map((p) => p.debut));
    const fin = Math.max(...miennes.map((p) => p.debut + p.m.duree));
    score += poids.regrouper * (fin - debut) + poids.libererLoin * fin * (c.trajetMin / 60);
    finMax = Math.max(finMax, fin);
  }
  return score + poids.finConcours * finMax + e.ecartTerrain;
}

/**
 * Les horaires du concours. `essais` ordres différents sont tentés (le premier
 * est l'ordre naturel : tour, puis éloignement) ; le meilleur score gagne.
 */
export function genererHoraires(entree: {
  clubs: ClubConcours[];
  categories: CategorieConcours[];
  equipes: EquipeEngagee[];
  regles: ReglesConcours;
  essais?: number;
  graine?: number;
}): Horaires {
  const { clubs, categories, equipes, regles } = entree;
  const poids = { ...POIDS_DEFAUT, ...(regles.poids || {}) };
  const alertes: Alerte[] = [];
  const debut0 = enMinutes(regles.debut);
  if (debut0 === null) alertes.push({ niveau: "bloquant", message: "Heure de début du concours invalide." });

  // Équipes sans club ou catégorie connue : écartées et signalées.
  const idsClubs = new Set(clubs.map((c) => c.id)), idsCat = new Set(categories.map((c) => c.id));
  const valides = equipes.filter((e) => {
    const ok = idsClubs.has(e.clubId) && idsCat.has(e.categorieId);
    if (!ok) alertes.push({ niveau: "attention", message: `Équipe « ${e.nom} » ignorée : club ou catégorie inconnus.` });
    return ok;
  });

  // Poneys : nombre de manches prévues dans la journée.
  const passagesCat = new Map(categories.map((c) => [c.id, Math.max(1, c.passagesParEquipe)]));
  const usagePoney = new Map<string, number>();
  for (const e of valides) for (const p of new Set(e.poneys)) usagePoney.set(p, (usagePoney.get(p) || 0) + (passagesCat.get(e.categorieId) || 1));
  for (const [p, n] of usagePoney) if (n > regles.maxPassagesPoney)
    alertes.push({ niveau: "bloquant", message: `Le poney « ${p} » ferait ${n} manches (maximum ${regles.maxPassagesPoney}) : changer de poney dans une équipe.` });

  // Arrivée possible de chaque club : départ au plus tôt + trajet + installation.
  const depart = enMinutes(regles.departAuPlusTot) ?? 6 * 60;
  const arrivee = new Map(clubs.map((c) => [c.id, depart + Math.max(0, c.trajetMin) + regles.installationMin]));

  const manches = composerManches(categories, valides, clubs);
  const trajet = new Map(clubs.map((c) => [c.id, c.trajetMin]));
  const eloignement = (m: MancheAPlacer) => Math.max(0, ...m.equipes.map((e) => trajet.get(e.clubId) ?? 0));
  const naturel = [...manches].sort((a, b) => a.tour - b.tour || eloignement(a) - eloignement(b) || a.id.localeCompare(b.id));

  const alea = hasard(entree.graine ?? 1976);
  const lignesPistes = (regles.lignesParPiste || []).slice(0, Math.max(1, regles.pistes)).filter((n) => n > 0);
  const largeurs = [...new Set(lignesPistes)].sort((a, b) => a - b);
  let meilleur = placer(naturel, regles, arrivee, poids);
  let meilleurScore = scoreEssai(meilleur, clubs, poids);
  const essais = Math.max(1, entree.essais ?? 300);
  for (let k = 1; k < essais; k++) {
    // Un essai sur deux recompose aussi les manches des tours suivants ; quand les
    // pistes n'ont pas toutes autant de lignes, il essaie aussi des manches à la
    // taille d'une piste plus étroite, pour qu'elle serve.
    const capacite = largeurs.length > 1 && k % 4 === 3 ? largeurs[Math.floor(alea() * largeurs.length)] : Infinity;
    const cats = capacite === Infinity ? categories : categories.map((c) => ({ ...c, couloirs: Math.min(c.couloirs, capacite) }));
    const motif = largeurs.length > 1 && k % 4 === 1 ? lignesPistes : undefined;
    const jeu = k % 2 ? composerManches(cats, valides, clubs, alea, motif) : manches;
    // Ordre bruité : tour d'abord (les tours se suivent), puis éloignement et hasard.
    const ordre = [...jeu].map((m) => ({ m, cle: m.tour * 10000 + eloignement(m) * (0.5 + alea()) + alea() * 120 }))
      .sort((a, b) => a.cle - b.cle).map((x) => x.m);
    const essai = placer(ordre, regles, arrivee, poids);
    const s = scoreEssai(essai, clubs, poids);
    if (s < meilleurScore) { meilleur = essai; meilleurScore = s; }
  }

  for (const m of meilleur.nonPlacees)
    alertes.push({ niveau: "bloquant", message: `Manche ${m.numero} (${m.categorieIds.map((id) => categories.find((c) => c.id === id)?.nom).join(" + ")}, tour ${m.tour}) impossible à placer avant 23 h : un cavalier ou un poney est pris ailleurs, ou aucune piste n'a assez de lignes (${m.equipes.length} équipes).` });

  const resultat: MancheHoraire[] = meilleur.places
    .sort((a, b) => a.debut - b.debut || a.piste - b.piste)
    .map(({ m, piste, debut }) => ({ id: m.id, categorieId: m.categorieId, categorieIds: m.categorieIds, tour: m.tour, numero: m.numero, piste: piste + 1, debut: enHeure(debut), fin: enHeure(debut + m.duree), equipeIds: m.equipes.map((e) => e.id) }));

  const bilan: BilanClub[] = clubs.map((c) => {
    const miennes = meilleur.places.filter((p) => p.m.equipes.some((q) => q.clubId === c.id));
    if (!miennes.length) return { clubId: c.id, arrivee: null, premiere: null, derniere: null, retour: null, manches: 0 };
    const d = Math.min(...miennes.map((p) => p.debut)), f = Math.max(...miennes.map((p) => p.debut + p.m.duree));
    return { clubId: c.id, arrivee: enHeure(d - regles.installationMin), premiere: enHeure(d), derniere: enHeure(f), retour: enHeure(f + c.trajetMin), manches: miennes.length };
  });

  const fin = meilleur.places.length ? enHeure(Math.max(...meilleur.places.map((p) => p.debut + p.m.duree))) : null;
  return { manches: resultat, clubs: bilan, alertes, fin, score: Math.round(meilleurScore) };
}

// ── Vérification d'horaires retouchés à la main ──────────────────────────

/**
 * Contrôle des horaires (après une retouche) : chevauchements de piste,
 * cavalier ou poney à deux endroits, repos d'un poney, pause, arrivée d'un club.
 */
export function verifierHoraires(h: Pick<Horaires, "manches">, equipes: EquipeEngagee[], clubs: ClubConcours[], regles: ReglesConcours): Alerte[] {
  const alertes: Alerte[] = [];
  const eq = new Map(equipes.map((e) => [e.id, e]));
  const fen = h.manches.map((m) => ({ m, debut: enMinutes(m.debut) ?? 0, fin: enMinutes(m.fin) ?? 0 }));
  const depart = enMinutes(regles.departAuPlusTot) ?? 6 * 60;
  const pause = regles.pause ? { debut: enMinutes(regles.pause.debut) ?? 0, fin: enMinutes(regles.pause.fin) ?? 0 } : null;
  const nomClub = new Map(clubs.map((c) => [c.id, c.nom]));
  for (let i = 0; i < fen.length; i++) {
    const a = fen[i];
    if (pause && chevauche(a, pause)) alertes.push({ niveau: "attention", message: `Manche de ${a.m.debut} (piste ${a.m.piste}) pendant la pause.` });
    const lignes = regles.lignesParPiste?.[a.m.piste - 1];
    if (lignes != null && a.m.equipeIds.length > lignes)
      alertes.push({ niveau: "bloquant", message: `Piste ${a.m.piste} : manche de ${a.m.debut} à ${a.m.equipeIds.length} équipes pour ${lignes} lignes.` });
    if (a.m.piste > Math.max(1, regles.pistes))
      alertes.push({ niveau: "bloquant", message: `Manche de ${a.m.debut} sur la piste ${a.m.piste}, qui n'existe pas (${regles.pistes} piste(s)).` });
    for (const id of a.m.equipeIds) {
      const e = eq.get(id); if (!e) continue;
      const c = clubs.find((x) => x.id === e.clubId);
      if (c && a.debut < depart + c.trajetMin + regles.installationMin)
        alertes.push({ niveau: "attention", message: `${nomClub.get(e.clubId)} : manche de ${a.m.debut} avant son arrivée possible (${enHeure(depart + c.trajetMin + regles.installationMin)}).` });
    }
    for (let j = i + 1; j < fen.length; j++) {
      const b = fen[j];
      if (a.m.piste === b.m.piste && chevauche(a, b)) alertes.push({ niveau: "bloquant", message: `Piste ${a.m.piste} : manches de ${a.m.debut} et ${b.m.debut} se chevauchent.` });
      const ea = a.m.equipeIds.map((x) => eq.get(x)).filter(Boolean) as EquipeEngagee[];
      const eb = b.m.equipeIds.map((x) => eq.get(x)).filter(Boolean) as EquipeEngagee[];
      const pa = { debut: a.debut - regles.echauffementMin, fin: a.fin }, pb = { debut: b.debut - regles.echauffementMin, fin: b.fin };
      for (const c of new Set(ea.flatMap((e) => e.cavaliers))) if (eb.some((e) => e.cavaliers.includes(c)) && chevauche(pa, pb))
        alertes.push({ niveau: "bloquant", message: `${c} est attendu à ${a.m.debut} et à ${b.m.debut}.` });
      const qa = { debut: pa.debut, fin: a.fin + regles.reposPoneyMin }, qb = { debut: pb.debut, fin: b.fin + regles.reposPoneyMin };
      for (const p of new Set(ea.flatMap((e) => e.poneys))) if (eb.some((e) => e.poneys.includes(p)) && chevauche(qa, qb))
        alertes.push({ niveau: "bloquant", message: `Le poney ${p} n'a pas son repos entre ${a.m.debut} et ${b.m.debut}.` });
    }
  }
  return alertes;
}

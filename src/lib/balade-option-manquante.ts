/**
 * src/lib/balade-option-manquante.ts — une balade trop peu remplie pour
 * laquelle l'option « petit comité » ne partira pas, ou n'est pas partie.
 *
 * Le cas (27/12/2026) : promenade du lundi 28 avec une seule cavalière, aucun
 * email « maintien avec supplément / report / avoir » envoyé 48 h avant, et
 * rien ne l'a signalé — découvert la veille, trop tard pour le délai annoncé
 * aux familles. L'envoi du soir (`api/cron/balades-petit-groupe`) passe en
 * silence sur une balade dans trois cas, tous invisibles :
 *
 *   1. l'activité n'a pas de « Participants minimum » (Activités → Seuil de
 *      rentabilité) : sans minimum, la balade n'est jamais examinée ;
 *   2. l'envoi n'a pas tourné ce soir-là (aucune garantie d'exécution du
 *      planificateur), ou il a échoué ;
 *   3. l'option est éteinte dans Paramètres.
 *
 * Ce module ne répare rien et n'envoie rien : il dit à la veille du matin
 * quelles balades des trois prochains jours sont concernées, et pourquoi —
 * à temps pour régler le minimum ou appeler la famille.
 *
 * Pur (tests/unit/balade-option-manquante.test.ts).
 */
import { compterInscritsConfirmes, dansPeriodePetitGroupe } from "./balade-petit-groupe";

/** Sans minimum réglé, on signale une balade de un ou deux cavaliers. */
export const PEU_DE_CAVALIERS = 2;
/** On regarde d'aujourd'hui à dans trois jours. */
export const JOURS_SURVEILLES = 3;

export type RaisonOptionManquante = "sans-minimum" | "non-envoyee" | "option-eteinte";

export interface BaladeSansOption {
  creneauId: string;
  date: string;
  raison: RaisonOptionManquante;
  ligne: string;
}

const decaler = (iso: string, n: number): string => {
  const [a, m, j] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, j + n, 12)).toISOString().slice(0, 10);
};
const dateFr = (iso: string) => iso.split("-").reverse().slice(0, 2).join("/");

export function baladesSansOption(p: {
  /** Jour de l'analyse, heure de Paris (« AAAA-MM-JJ »). */
  aujourdhui: string;
  creneaux: any[];
  /** Catalogue : le minimum se lit sur l'activité, pas sur le créneau. */
  activites: any[];
  /** Interrupteur de Paramètres (« Balades petit comité »). */
  actif: boolean;
}): BaladeSansOption[] {
  const J = p.aujourdhui;
  const fin = decaler(J, JOURS_SURVEILLES);
  const demain = decaler(J, 1);
  const parId = new Map<string, any>((p.activites || []).map((a) => [String(a?.id || ""), a]));
  const cas: BaladeSansOption[] = [];

  const balades = (p.creneaux || [])
    .filter((c) => c?.activityType === "balade" && typeof c.date === "string" && c.date >= J && c.date <= fin)
    .sort((a, b) => `${a.date} ${a.startTime || ""}`.localeCompare(`${b.date} ${b.startTime || ""}`));

  for (const c of balades) {
    if (c.status === "closed" || c.status === "cancelled" || c.annule === true || c.cancelled === true) continue;
    // Privatisation : vendue à la sortie, le nombre de cavaliers n'y change rien.
    if (c.tarifForfaitaire) continue;
    // Déjà proposée aux familles : l'envoi a fait son travail.
    if (c.petitGroupePropose) continue;
    if (!dansPeriodePetitGroupe(c.date)) continue;
    const inscrits = compterInscritsConfirmes(c);
    if (inscrits === 0) continue;

    const act = c.activityId ? parId.get(String(c.activityId)) : null;
    const minimum = typeof act?.minParticipants === "number" && act.minParticipants >= 2 ? act.minParticipants : 0;
    const familles = [...new Set((c.enrolled || []).filter((e: any) => e && !e.pending).map((e: any) => e.familyName).filter(Boolean))];
    const qui = familles.length ? ` (${familles.join(", ")})` : "";
    const tete = `${c.activityTitle || "Balade"} — ${dateFr(c.date)} ${c.startTime || ""}`.trim();
    const ajouter = (raison: RaisonOptionManquante, suite: string) =>
      cas.push({ creneauId: String(c.id || ""), date: c.date, raison, ligne: `${tete} : ${suite}` });

    if (minimum === 0) {
      if (inscrits > PEU_DE_CAVALIERS) continue;
      ajouter("sans-minimum",
        `${inscrits} cavalier${inscrits > 1 ? "s" : ""}${qui}, et aucun « Participants minimum » réglé sur ${act ? `l'activité « ${act.title || c.activityTitle || "?"} »` : "son activité (introuvable au catalogue)"} : l'option petit comité ne partira pas`);
      continue;
    }
    if (inscrits >= minimum) continue;

    if (!p.actif) {
      ajouter("option-eteinte", `${inscrits}/${minimum} inscrits${qui}, mais l'option petit comité est éteinte dans Paramètres : aucun email ne partira`);
      continue;
    }
    // L'envoi du soir vise le surlendemain : pour une balade d'aujourd'hui ou
    // de demain, il aurait déjà dû passer.
    if (c.date <= demain) {
      ajouter("non-envoyee",
        `${inscrits}/${minimum} inscrits${qui}, option petit comité jamais envoyée (elle devait partir le ${dateFr(decaler(c.date, -2))} au soir) : appeler la famille`);
    }
  }
  return cas;
}

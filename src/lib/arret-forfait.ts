/**
 * src/lib/arret-forfait.ts — un cavalier au forfait annuel arrête en cours
 * d'année (Forfaits → « Désinscrire de tous les cours », route
 * api/admin/unenroll-annual).
 *
 * Question de Nicolas du 06/12/2026 : « si un cavalier en prélèvement SEPA
 * veut arrêter en cours d'année, on fait comment ? ». La relecture a montré
 * deux défauts :
 *   - l'avoir était calculé comme « payé × séances retirées / séances
 *     totales ». Juste pour un forfait payé d'avance ; faux pour un
 *     prélèvement mensuel : la famille qui a payé 3 mensualités sur 10 et
 *     suivi 12 séances sur 30 recevait un avoir de 117 €, alors qu'elle n'a
 *     payé que ce qu'elle a consommé (et même moins) ;
 *   - le serveur créait cet avoir tout seul, puis l'écran en proposait un
 *     second : deux avoirs pour un seul arrêt.
 * Désormais l'avoir proposé = ce qui a été payé − ce qui a été consommé
 * (prix × séances passées / séances de l'année), jamais négatif ; le reste
 * dû éventuel est affiché ; un seul avoir, créé seulement si Nicolas le valide.
 *
 * « Consommé » compte toutes les séances passées de la saison où le cavalier
 * était inscrit, présent ou non : une séance manquée sans prévenir est due
 * (CGV_COURS_ANNUELS) ; les arrêts médicaux passent par leur propre bouton.
 *
 * Pur (tests/unit/arret-forfait.test.ts).
 */

const c2 = (n: number) => Math.round(n * 100) / 100;

/** 1er septembre de la saison du jour (AAAA-MM-JJ, heure de Paris). */
export function debutSaison(jour: string): string {
  const [a, m] = jour.split("-").map(Number);
  return `${m >= 9 ? a : a - 1}-09-01`;
}

/** Une séance passée du forfait : cours clôturé de la saison, avant aujourd'hui, où le cavalier était inscrit. */
export function seancePasseeDuForfait(
  creneau: { date?: unknown; status?: unknown; activityType?: unknown; enrolled?: unknown },
  childId: string,
  debut: string,
  jour: string,
): boolean {
  const date = String(creneau.date || "");
  if (creneau.status !== "closed" || creneau.activityType === "stage" || creneau.activityType === "stage_journee") return false;
  if (!(date >= debut && date < jour)) return false;
  return Array.isArray(creneau.enrolled) && creneau.enrolled.some((e: any) => e?.childId === childId);
}

export interface AvoirArret {
  /** Avoir proposé : payé − consommé, jamais négatif. */
  avoir: number;
  /** Valeur des séances passées. */
  consomme: number;
  /** Ce que la famille doit encore pour les séances passées (prélèvements en retard). */
  resteDu: number;
  /** Payé retenu (plafonné au prix du forfait). */
  paye: number;
}

export function avoirArretForfait(p: { prix: number; paye: number; faites: number; restantes: number }): AvoirArret {
  const prix = Math.max(0, Number(p.prix) || 0);
  const total = Math.max(0, Number(p.faites) || 0) + Math.max(0, Number(p.restantes) || 0);
  const paye = c2(prix > 0 ? Math.min(Math.max(0, Number(p.paye) || 0), prix) : Math.max(0, Number(p.paye) || 0));
  // Sans prix ni séances connues, on ne sait pas ce qui a été consommé : rien n'est proposé.
  if (prix <= 0 || total <= 0) return { avoir: 0, consomme: 0, resteDu: 0, paye };
  const consomme = c2(prix * (Math.max(0, Number(p.faites) || 0) / total));
  return { avoir: c2(Math.max(0, paye - consomme)), consomme, resteDu: c2(Math.max(0, consomme - paye)), paye };
}

/** Une commande de forfait non soldée qu'on ne peut pas simplement annuler. */
export function commandeAGarder(p: { paidAmount?: unknown; invoiceNumber?: unknown }): string | null {
  if ((Number(p.paidAmount) || 0) > 0) return "déjà en partie réglée";
  if (/^F-\d{4}-\d+$/i.test(String(p.invoiceNumber || "").trim())) return "facture déjà numérotée (un avoir est nécessaire)";
  return null;
}

/**
 * Commande de la saison : passée depuis le 1er mai qui précède la saison (les
 * inscriptions annuelles commencent avant septembre). Sans date : comptée.
 */
export function commandeDeLaSaison(secondes: number | null | undefined, debut: string): boolean {
  if (!secondes) return true;
  const mai = Date.parse(`${Number(debut.slice(0, 4))}-05-01T00:00:00+02:00`);
  return secondes * 1000 >= mai;
}

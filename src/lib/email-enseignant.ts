/**
 * src/lib/email-enseignant.ts — le seul email qu'un enseignant peut faire partir.
 *
 * `/api/send-email` envoie n'importe quel texte à n'importe quelle adresse au
 * nom du club : il reste réservé aux administrateurs. Mais un enseignant qui
 * crée une fiche client (demande du 23/12/2026) doit déclencher le même email
 * de bienvenue que le bureau — sans lui, la famille ne sait pas qu'elle a un
 * espace à ouvrir.
 *
 * Règle : pour un enseignant, UN gabarit (la bienvenue), rattaché à une fiche.
 * Le serveur relit la fiche et réécrit lui-même le destinataire, l'objet et
 * le texte : rien de ce que le navigateur envoie n'est repris.
 *
 * Module sans import.
 */

export const GABARIT_BIENVENUE = "bienvenueNouvelleFamille";

export interface DemandeEmailEnseignant {
  template?: unknown;
  familyId?: unknown;
}

/** Un enseignant a-t-il le droit de demander cet envoi ? */
export function envoiPermisEnseignant(demande: DemandeEmailEnseignant): boolean {
  return demande.template === GABARIT_BIENVENUE
    && typeof demande.familyId === "string" && demande.familyId.trim().length > 0;
}

export interface FicheBienvenue {
  parentName?: unknown;
  parentEmail?: unknown;
  status?: unknown;
}

/**
 * À qui et sous quel nom part la bienvenue, d'après la fiche relue en base.
 * `null` : pas d'envoi (fiche absente, absorbée par une fusion, sans adresse).
 */
export function destinataireBienvenue(fiche: FicheBienvenue | null | undefined): { to: string; parentName: string } | null {
  if (!fiche || fiche.status === "merged") return null;
  const to = String(fiche.parentEmail ?? "").trim().toLowerCase();
  if (!to.includes("@")) return null;
  return { to, parentName: String(fiche.parentName ?? "").trim() };
}

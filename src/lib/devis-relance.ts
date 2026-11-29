/**
 * src/lib/devis-relance.ts — relancer un client sur un devis resté sans réponse.
 *
 * Demande de Nicolas (29/11/2026) : dans Devis, pouvoir envoyer un email de
 * relance rédigé par l'IA à partir d'une consigne (« relance aimable », « il
 * expire vendredi », « proposer un appel »…). L'IA propose ; Nicolas relit,
 * corrige et envoie. Rien ne part sans lui.
 *
 * Ce module : ce qu'on dit à l'IA du devis (calculé côté serveur, depuis la
 * base), la lecture de sa réponse, et la mise en paragraphes du texte relu.
 * Pur, sans import (tests/unit/devis-relance.test.ts).
 */

export type StatutDevisRelance = "draft" | "sent" | "accepted" | "refused" | "converted";

/** Seul un devis envoyé, sans réponse, se relance. */
export function peutRelancer(statut: StatutDevisRelance | string | undefined): boolean {
  return statut === "sent";
}

export interface DevisPourRelance {
  numero: string;
  familyName?: string;
  serviceFacture?: string;
  items?: { label?: string; qty?: number; priceTTC?: number; remisePct?: number }[];
  totalTTC?: number;
  /** Date d'envoi, AAAA-MM-JJ (heure de Paris). */
  envoyeLe?: string | null;
  validUntil?: string | null;
  /** Le client répond par un lien (établissement sans espace famille). */
  lienReponse?: boolean;
  relances?: { le?: string }[];
}

export interface ContexteRelance {
  numero: string;
  client: string;
  service: string;
  prestations: string[];
  totalTTC: string;
  envoyeLe: string;
  joursDepuisEnvoi: number | null;
  valableJusquau: string;
  joursAvantExpiration: number | null;
  expire: boolean;
  relancesDejaEnvoyees: number;
  derniereRelanceLe: string;
  commentRepondre: string;
}

const jourFr = (v?: string | null) => (v && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10).split("-").reverse().join("/") : "");
const ecartJours = (de: string, a: string) =>
  Math.round((Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10)) - Date.UTC(+de.slice(0, 4), +de.slice(5, 7) - 1, +de.slice(8, 10))) / 86_400_000);
const euros = (n: number) => `${(Math.round(n * 100) / 100).toFixed(2).replace(".", ",")} €`;

/** Ce que l'IA sait du devis, à la date `aujourdHui` (AAAA-MM-JJ, Paris). */
export function contexteRelance(d: DevisPourRelance, aujourdHui: string): ContexteRelance {
  const envoi = d.envoyeLe && /^\d{4}-\d{2}-\d{2}/.test(d.envoyeLe) ? d.envoyeLe.slice(0, 10) : "";
  const fin = d.validUntil && /^\d{4}-\d{2}-\d{2}/.test(d.validUntil) ? d.validUntil.slice(0, 10) : "";
  const relances = (d.relances || []).map((r) => (r.le || "").slice(0, 10)).filter(Boolean).sort();
  const prestations = (d.items || []).filter((i) => (i.label || "").trim()).map((i) => {
    const qty = Number(i.qty) || 1;
    const total = qty * (Number(i.priceTTC) || 0) * (1 - (Number(i.remisePct) || 0) / 100);
    return `${qty > 1 ? `${qty} × ` : ""}${(i.label || "").trim()} — ${euros(total)}`;
  });
  return {
    numero: d.numero,
    client: (d.familyName || "").trim(),
    service: (d.serviceFacture || "").trim(),
    prestations,
    totalTTC: euros(Number(d.totalTTC) || 0),
    envoyeLe: jourFr(envoi),
    joursDepuisEnvoi: envoi ? ecartJours(envoi, aujourdHui) : null,
    valableJusquau: jourFr(fin),
    joursAvantExpiration: fin ? ecartJours(aujourdHui, fin) : null,
    expire: !!fin && fin < aujourdHui,
    relancesDejaEnvoyees: relances.length,
    derniereRelanceLe: jourFr(relances[relances.length - 1]),
    commentRepondre: d.lienReponse
      ? "un bouton « Accepter ou refuser ce devis » est ajouté automatiquement sous le message"
      : "depuis son espace famille, rubrique Paiements, ou en appelant le centre équestre",
  };
}

/** Consignes proposées en un clic. */
export const CONSIGNES_RELANCE: { libelle: string; consigne: string }[] = [
  { libelle: "Relance aimable", consigne: "Relance courte et aimable : demander si le devis a bien été reçu et s'il a des questions." },
  { libelle: "Avant expiration", consigne: "Rappeler la date de fin de validité du devis et proposer de le confirmer avant." },
  { libelle: "Proposer un appel", consigne: "Proposer d'en parler par téléphone pour ajuster le devis si besoin." },
  { libelle: "Dernière relance", consigne: "Dernière relance, polie : sans réponse, nous libérerons les places réservées." },
];

/** Le message envoyé à l'IA. */
export function promptRelance(ctx: ContexteRelance, consigne: string): string {
  return `Tu rédiges, pour le Centre Équestre d'Agon-Coutainville, un email de relance à un client qui n'a pas encore répondu à un devis.

Le devis (JSON) : ${JSON.stringify(ctx)}

Consigne du gérant : ${(consigne || "").trim() || "relance courte et aimable."}

Règles :
- En français, vouvoiement, ton cordial et professionnel, 4 à 8 lignes.
- Reprends le numéro du devis et ce qu'il contient en une phrase, sans recopier toutes les lignes.
- N'invente rien : aucune remise, aucune date, aucun prix, aucune disponibilité qui ne figure pas dans le devis ou la consigne.
- Si le devis a expiré, dis qu'il peut être réédité sur simple demande, sans promettre les mêmes conditions.
- Pour répondre, le client procède ainsi : ${ctx.commentRepondre}. Ne mets aucun lien ni adresse web.
- Pas de formule d'en-tête du type « Objet : », pas de signature : elle est ajoutée automatiquement.
- Commence par « Bonjour » suivi du nom du client s'il est connu.

Réponds UNIQUEMENT avec un objet JSON : {"objet": "…", "message": "…"} — l'objet de l'email (court, avec le numéro du devis) et le texte, paragraphes séparés par une ligne vide.`;
}

/** Lit la réponse de l'IA ; texte brut accepté en secours. */
export function lireRedaction(texte: string, numero: string): { objet: string; message: string } {
  const objetParDefaut = `Votre devis ${numero} — Centre Équestre d'Agon-Coutainville`;
  const brut = (texte || "").trim();
  const json = brut.match(/\{[\s\S]*\}/);
  if (json) {
    try {
      const v = JSON.parse(json[0]);
      const message = typeof v.message === "string" ? v.message.trim() : "";
      if (message) return { objet: (typeof v.objet === "string" && v.objet.trim()) || objetParDefaut, message };
    } catch { /* texte brut ci-dessous */ }
  }
  return { objet: objetParDefaut, message: brut.replace(/^objet\s*:.*\n+/i, "").trim() };
}

/** Texte relu → paragraphes HTML échappés (les retours simples deviennent <br/>). */
export function paragraphesRelance(message: string): string[] {
  const echappe = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return (message || "").replace(/\r\n/g, "\n").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
    .map((p) => echappe(p).replace(/\n/g, "<br/>"));
}

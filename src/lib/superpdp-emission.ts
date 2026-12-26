/**
 * src/lib/superpdp-emission.ts — envoi d'une facture client sur Super PDP.
 *
 * Demande du 26/12/2026 : l'onglet Factur-X disait « déposer sur Cecurity »,
 * mais la plateforme retenue est Super PDP (10/11/2026). Le PDF Factur-X du
 * club part directement par l'API (POST /v1.beta/invoices, format détecté par
 * la plateforme, qui l'achemine au client et transmet l'e-reporting).
 *
 * Ce module décide seulement : peut-on envoyer cette facture, et que garder de
 * la réponse. Pur, sans import (tests/unit/superpdp-emission.test.ts).
 */

export const PAR_SUPERPDP = "Super PDP";

const COMPTES_PROS = ["asso", "collectivite", "entreprise"];

export interface FactureAEnvoyer {
  invoiceNumber?: string | null;
  status?: string;
  facturxDeposeLe?: unknown;
  superpdpEnvoiEnCours?: unknown;
}
export interface ClientAEnvoyer { accountType?: unknown; siren?: unknown; siret?: unknown }

const siren = (f: ClientAEnvoyer | null | undefined) => {
  const s = String(f?.siren ?? "").replace(/\D/g, "");
  if (/^\d{9}$/.test(s)) return s;
  const t = String(f?.siret ?? "").replace(/\D/g, "");
  return /^\d{14}$/.test(t) ? t.slice(0, 9) : null;
};

/** Raison de ne pas envoyer, en clair ; null si la facture peut partir. */
export function refusEnvoi(p: FactureAEnvoyer | null | undefined, client: ClientAEnvoyer | null | undefined, maintenant = Date.now()): string | null {
  if (!p) return "Facture introuvable.";
  if (!p.invoiceNumber) return "Pas de numéro de facture : seule une facture définitive part sur la plateforme.";
  if (p.status === "cancelled") return "Facture annulée : rien à envoyer (l'avoir la contrepasse).";
  if (p.facturxDeposeLe) return "Facture déjà déposée sur la plateforme.";
  const enCours = ms(p.superpdpEnvoiEnCours);
  if (enCours && maintenant - enCours < 2 * 60_000) return "Envoi déjà en cours pour cette facture : patientez une minute.";
  if (!client || !COMPTES_PROS.includes(String(client.accountType || ""))) return "Client particulier : sa facture ne passe pas par la plateforme.";
  if (!siren(client)) return "Le SIREN de ce client manque sur sa fiche : la plateforme en a besoin pour trouver son adresse de facturation. Ajoutez-le (fiche du client), puis renvoyez.";
  return null;
}

function ms(v: unknown): number | null {
  const a = v as any;
  if (!a) return null;
  if (typeof a.toMillis === "function") return a.toMillis();
  if (typeof a.seconds === "number") return a.seconds * 1000;
  if (a instanceof Date) return a.getTime();
  const n = Date.parse(String(a));
  return Number.isFinite(n) ? n : null;
}

/** Référence donnée à la plateforme : le numéro de facture, unique dans la séquence. */
export const referenceExterne = (invoiceNumber: string) => String(invoiceNumber).trim();

/** Rapport du validateur de la plateforme → message lisible, ou null si valide. */
export function lireValidation(rapport: any): string | null {
  const r = Array.isArray(rapport?.data) ? rapport.data[0] : rapport;
  if (!r || r.is_valid === true) return null;
  const erreurs: string[] = [];
  // Réponse réelle (26/12/2026) : data[0].subreports[].failures[] = { rule, message }.
  const liste = Array.isArray(r.subreports)
    ? r.subreports.flatMap((sr: any) => (Array.isArray(sr?.failures) ? sr.failures : []))
    : (r.errors ?? r.failed_assertions ?? r.messages ?? []);
  if (Array.isArray(liste)) {
    for (const e of liste.slice(0, 5)) {
      const texte = typeof e === "string" ? e : String(e?.message || "").startsWith(`[${e?.rule}]`) || String(e?.message || "").startsWith(String(e?.rule || "§"))
        ? String(e.message).replace(/\s+/g, " ")
        : [e?.id || e?.rule || e?.code, String(e?.text || e?.message || "").replace(/\s+/g, " ")].filter(Boolean).join(" : ");
      if (texte) erreurs.push(String(texte).slice(0, 200));
    }
  }
  // Erreur générale du fichier (ex. « Erreur lors de l'extraction du fichier
  // factur-x.xml », 26/12/2026) : citée telle quelle, sinon le message restait vague.
  if (!erreurs.length && r.error) erreurs.push(String(r.error).replace(/\s+/g, " ").slice(0, 300));
  return `La plateforme refuse ce Factur-X${erreurs.length ? " : " + erreurs.join(" · ") : " (contrôle EN 16931 non passé)"}.`;
}

/** Ce qu'on garde de la réponse d'envoi sur la facture. */
export function suiviEnvoi(reponse: any): { superpdpId: number | null; superpdpStatut: string } {
  const id = Number(reponse?.id);
  const ev = Array.isArray(reponse?.events) ? [...reponse.events].sort((a, b) => (a?.id || 0) - (b?.id || 0)).pop() : null;
  return { superpdpId: Number.isFinite(id) && id > 0 ? id : null, superpdpStatut: String(ev?.status_text || ev?.status_code || "reçue par la plateforme") };
}

/**
 * Refus d'envoi de la plateforme, en clair. Cas vu le 26/12/2026 : « pre-check:
 * receiver address <…> does not exist in peppol directory » = le client n'a
 * pas (encore) de plateforme pour recevoir des factures électroniques.
 */
export function messageEnvoiRefuse(brut: string): string {
  const t = String(brut || "");
  const m = /receiver address <([^>]+)> does not exist/i.exec(t);
  if (m) return `Ce client (${m[1]}) n'est pas inscrit dans l'annuaire de la facturation électronique : il n'a pas encore de plateforme pour recevoir ses factures. Rien n'est parti. Envoyez-lui la facture en PDF par email comme d'habitude (l'envoi électronique n'est obligatoire pour le club qu'à partir du 01/09/2027), puis réessayez plus tard.`;
  return t;
}

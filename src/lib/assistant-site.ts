/**
 * src/lib/assistant-site.ts — la petite bulle d'aide du site vitrine
 * (demande de Nicolas du 06/12/2026 : « un petit bot sur le site vitrine qui
 * pop pour proposer une aide »).
 *
 * Même savoir que la borne (lib/borne-prompt : infos, tarifs, sécurité des
 * promenades), en LECTURE SEULE : il renseigne et envoie vers la bonne page,
 * il n'inscrit, ne réserve ni n'encaisse rien. Ouvert à tous sans compte, donc
 * bridé (longueur, nombre d'échanges, débit par visiteur et par jour).
 *
 * Sans import : lisible côté navigateur. Testé (tests/unit/assistant-site.test.ts).
 */

export const DOC_REGLAGE_ASSISTANT_SITE = "assistant-site";

/** Une question de visiteur, au plus. */
export const LONGUEUR_MAX_QUESTION = 500;
/** Échanges gardés dans une conversation (questions + réponses). */
export const MESSAGES_MAX = 16;
/** Délai avant que la bulle se propose (le visiteur a eu le temps de regarder). */
export const DELAI_BULLE_MS = 12_000;

/** Débits : par visiteur, et pour tout le site sur 24 h (plafond de dépense). */
export const LIMITE_VISITEUR = { limit: 20, windowMs: 10 * 60_000 };
export const LIMITE_JOURNEE = { limit: 600, windowMs: 24 * 3600_000 };

export const MESSAGE_ACCUEIL = "Bonjour ! Je suis Câlin, l'assistant du club. Une question sur les stages, les balades, les cours ou les tarifs ?";

export const SUGGESTIONS = [
  "Quels stages pendant les vacances ?",
  "Une balade à cheval sur la plage ?",
  "Mon enfant de 4 ans peut-il monter ?",
  "Combien coûte l'année de cours ?",
];

/** Pages où la bulle se propose : le site vitrine, pas les espaces connectés ni les outils. */
const HORS_VITRINE = ["/admin", "/espace-cavalier", "/espace-moniteur", "/espace-assistant", "/borne", "/montoir", "/cabinet", "/payer", "/connexion-magique", "/lancement", "/desabonnement", "/satisfaction", "/devis", "/challenge"];
export function bulleSurLaPage(chemin: string | null | undefined): boolean {
  const c = String(chemin || "/");
  return !HORS_VITRINE.some((p) => c === p || c.startsWith(p + "/"));
}

/** Liens que l'assistant peut proposer : pages internes du site, rien d'autre. */
const LIENS_PERMIS = ["/espace-cavalier", "/activites", "/tarifs", "/contact", "/offrir-un-bon", "/planning", "/balade", "/mini-ferme", "/installations", "/galerie", "/equipe"];
export function lienPermis(href: unknown): href is string {
  if (typeof href !== "string" || !href.startsWith("/") || href.startsWith("//") || /[\s\\]/.test(href)) return false;
  const chemin = href.split(/[?#]/)[0];
  return LIENS_PERMIS.some((p) => chemin === p || chemin.startsWith(p + "/"));
}

export interface MessageAssistant { role: "user" | "assistant"; content: string }

/**
 * La conversation reçue du navigateur, remise d'aplomb : rôles connus,
 * textes non vides et bornés, alternance stricte, dernier message = visiteur.
 * null si rien d'exploitable.
 */
export function conversationPropre(v: unknown): MessageAssistant[] | null {
  if (!Array.isArray(v)) return null;
  const res: MessageAssistant[] = [];
  for (const m of v.slice(-MESSAGES_MAX)) {
    const role = (m as any)?.role, texte = typeof (m as any)?.content === "string" ? (m as any).content.trim() : "";
    if ((role !== "user" && role !== "assistant") || !texte) continue;
    const content = texte.slice(0, role === "user" ? LONGUEUR_MAX_QUESTION : 2000);
    if (res.length && res[res.length - 1].role === role) res[res.length - 1] = { role, content };
    else res.push({ role, content });
  }
  while (res.length && res[0].role !== "user") res.shift();
  return res.length && res[res.length - 1].role === "user" ? res : null;
}

/** Réponse du modèle (JSON demandé) → texte et liens permis ; texte brut sinon. */
export function lireReponseAssistant(brut: string): { text: string; liens: { label: string; href: string }[] } {
  const nettoye = String(brut || "").replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "").trim();
  try {
    const d = JSON.parse(nettoye);
    if (d && typeof d.text === "string" && d.text.trim()) {
      const liens = (Array.isArray(d.liens) ? d.liens : [])
        .filter((l: any) => lienPermis(l?.href) && typeof l?.label === "string" && l.label.trim())
        .slice(0, 3)
        .map((l: any) => ({ label: String(l.label).trim().slice(0, 40), href: String(l.href) }));
      return { text: d.text.trim(), liens };
    }
  } catch { /* texte brut */ }
  return { text: nettoye, liens: [] };
}

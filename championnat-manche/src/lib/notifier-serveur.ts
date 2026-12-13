/**
 * Emails du championnat (demande du 13/12/2026) : qui reçoit quoi, et le texte.
 *
 *  - « publication » : le club qui accueille publie les horaires → chaque club
 *    engagé reçoit le lien de ses horaires et celui des familles ;
 *  - « engagement » : un club enregistre ses engagements → le club qui accueille
 *    est prévenu ;
 *  - « relance » : le club qui accueille (ou la coordination) relance les clubs
 *    qui n'ont rien engagé, avec la date limite.
 *
 * Les destinataires sont toujours lus dans la base (adresses des responsables
 * de club), jamais fournis par l'appelant : le service ne peut pas servir à écrire
 * à n'importe qui. Les lectures se font avec le jeton de la personne connectée,
 * donc avec ses droits (règles Firestore).
 *
 * Sans dépendance : testé par tests/unit/championnat-emails.test.ts (lecture et
 * envoi simulés).
 */

export type TypeNotification = "publication" | "engagement" | "relance";

export interface Dependances {
  /** Document Firestore lu avec les droits de l'appelant (null si absent ou refusé). */
  lire: (chemin: string) => Promise<Record<string, any> | null>;
  /** Documents d'une collection (avec leur id), avec les droits de l'appelant. */
  lister: (chemin: string) => Promise<{ id: string; data: Record<string, any> }[]>;
  envoyer: (m: { a: string; objet: string; texte: string; html: string; repondreA: string }) => Promise<void>;
  /** Adresse du site (https://championnat-manche.vercel.app). */
  base: string;
}

export interface Demande { type: TypeNotification; concoursId: string; clubId?: string; email: string }
export interface Reponse { statut: number; envoyes?: number; erreur?: string }

const echapper = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const dateFr = (d: string) => { const x = new Date(`${d}T12:00:00`); return isNaN(x.getTime()) ? d : x.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }); };

/** Habillage HTML commun : titre, paragraphes, bouton. */
export function htmlEmail(titre: string, paragraphes: string[], bouton?: { texte: string; lien: string }): string {
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#1d2733">
<div style="background:#10243f;color:#f6f1e7;padding:18px 22px;border-radius:14px 14px 0 0;font-size:20px;font-weight:bold">${echapper(titre)}</div>
<div style="background:#ffffff;border:1px solid #e9e0cd;border-top:0;padding:22px;border-radius:0 0 14px 14px">
${paragraphes.map((p) => `<p style="margin:0 0 12px;line-height:1.5">${echapper(p)}</p>`).join("\n")}
${bouton ? `<p style="margin:18px 0 6px"><a href="${bouton.lien}" style="background:#d18a1c;color:#10243f;padding:12px 18px;border-radius:10px;text-decoration:none;font-weight:bold">${echapper(bouton.texte)}</a></p>` : ""}
<p style="margin:18px 0 0;font-size:12px;color:#6b7686">Championnat de la Manche de Pony Games · message automatique</p>
</div></div>`;
}

const responsables = (club: Record<string, any> | null | undefined): string[] =>
  ((club?.responsables as string[] | undefined) || []).map((x) => String(x).trim().toLowerCase()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));

export async function traiterNotification(d: Demande, dep: Dependances): Promise<Reponse> {
  const moi = d.email.trim().toLowerCase();
  if (!/^[a-z0-9-]{1,80}$/.test(d.concoursId)) return { statut: 400, erreur: "concours inconnu" };
  const concours = await dep.lire(`concours/${d.concoursId}`);
  if (!concours) return { statut: 404, erreur: "concours inconnu" };
  const config = await dep.lire("championnat/config");
  const admin = ((config?.admins as string[] | undefined) || []).map((x) => x.toLowerCase()).includes(moi);
  const clubs = await dep.lister("clubs");
  const club = (id: string) => clubs.find((c) => c.id === id)?.data;
  const hote = club(concours.clubHoteId);
  const estHote = responsables(hote).includes(moi);
  const lienConcours = `${dep.base}/concours/${d.concoursId}`;
  const quand = dateFr(String(concours.date || ""));
  let envoyes = 0;
  const envoyerA = async (adresses: string[], objet: string, paragraphes: string[], bouton: { texte: string; lien: string }) => {
    for (const a of [...new Set(adresses)].filter((x) => x !== moi)) {
      await dep.envoyer({ a, objet, texte: [...paragraphes, `${bouton.texte} : ${bouton.lien}`].join("\n\n"), html: htmlEmail(objet, paragraphes, bouton), repondreA: moi });
      envoyes++;
    }
  };

  if (d.type === "engagement") {
    if (!d.clubId || !responsables(club(d.clubId)).includes(moi)) return { statut: 403, erreur: "pas responsable de ce club" };
    const eng = await dep.lire(`concours/${d.concoursId}/engagements/${d.clubId}`);
    const n = ((eng?.equipes as unknown[]) || []).length;
    await envoyerA(responsables(hote), `${club(d.clubId)?.nom || d.clubId} a engagé ${n} équipe(s) — ${concours.nom}`,
      [`${club(d.clubId)?.nom || d.clubId} vient d'enregistrer ses engagements pour « ${concours.nom} » (${quand}) : ${n} équipe(s) ou paire(s).`,
        "Vous les retrouvez dans l'onglet Organisation du concours, avec le suivi des montants."],
      { texte: "Ouvrir le concours", lien: lienConcours });
    return { statut: 200, envoyes };
  }

  if (!admin && !estHote) return { statut: 403, erreur: "réservé au club qui accueille et à la coordination" };
  const engagements = await dep.lister(`concours/${d.concoursId}/engagements`);
  const engages = new Set(engagements.filter((e) => ((e.data.equipes as unknown[]) || []).length).map((e) => e.id));

  if (d.type === "publication") {
    for (const id of engages) await envoyerA(responsables(club(id)), `Horaires publiés — ${concours.nom}`,
      [`Les horaires de « ${concours.nom} » (${quand}, chez ${hote?.nom || "le club qui accueille"}) sont publiés.`,
        "Retrouvez l'ordre de passage, votre heure d'arrivée conseillée et « Ma journée » (juge et placeur à nommer pour chacune de vos sessions).",
        `Lien à transmettre aux familles (sans connexion, mis à jour en direct en cas de retard) : ${dep.base}/public/${d.concoursId}`],
      { texte: "Voir mes horaires", lien: lienConcours });
    return { statut: 200, envoyes };
  }

  if (d.type === "relance") {
    const limite = concours.dateLimite ? dateFr(String(concours.dateLimite)) : null;
    for (const c of clubs.filter((x) => !engages.has(x.id) && x.id !== concours.clubHoteId))
      await envoyerA(responsables(c.data), `Engagements à faire — ${concours.nom}`,
        [`Votre club n'a pas encore engagé d'équipe pour « ${concours.nom} » (${quand}, chez ${hote?.nom || "le club qui accueille"}).`,
          limite ? `Date limite des engagements : ${limite}.` : "Pensez à engager vos équipes avant la date limite.",
          "Vos équipes des concours précédents se reprennent en un geste dans « Mes équipes »."],
        { texte: "Engager mes équipes", lien: lienConcours });
    return { statut: 200, envoyes };
  }
  return { statut: 400, erreur: "type inconnu" };
}

/** Valeur d'un champ renvoyé par l'API REST de Firestore → valeur JavaScript. */
export function valeurFirestore(v: any): any {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("nullValue" in v) return null;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(valeurFirestore);
  if ("mapValue" in v) return champsFirestore(v.mapValue.fields || {});
  return null;
}
export function champsFirestore(fields: Record<string, any>): Record<string, any> {
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, valeurFirestore(v)]));
}

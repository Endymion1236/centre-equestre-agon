/**
 * src/lib/travail-bilan-serveur.ts — génère et range le bilan mensuel du
 * travail des poneys (règles : lib/travail-bilan.ts). Utilisé par le bouton
 * de l'onglet « Travail des poneys » et par le cron du 1er du mois.
 */
import Anthropic from "@anthropic-ai/sdk";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase-admin";
import { LIMITE_REPONSE, MODELE_PRINCIPAL, texteReponse } from "@/lib/ia-modeles";
import { consigneBilanTravail, finDeMois, lireAnalyseBilan, statsMois, type AnalyseBilan, type StatsMois } from "@/lib/travail-bilan";
import type { SeanceTravail } from "@/lib/travail-equides";

export interface BilanTravail { mois: string; stats: StatsMois; analyse: AnalyseBilan | null; erreurIa?: string; genereLe?: string }

const BILANS = "travail-equides-bilans";

export async function lireBilanTravail(mois: string): Promise<BilanTravail | null> {
  const d = await adminDb.collection(BILANS).doc(mois).get();
  return d.exists ? ({ ...(d.data() as any), genereLe: (d.data() as any).genereLe || undefined }) : null;
}

/** Calcule les chiffres, demande l'analyse à l'IA, range le tout sous `travail-equides-bilans/{mois}`. */
export async function genererBilanTravail(mois: string, auteur: string): Promise<BilanTravail> {
  const [seSnap, eqSnap] = await Promise.all([
    adminDb.collection("travail-equides").where("date", ">=", `${mois}-01`).where("date", "<=", finDeMois(mois)).get(),
    adminDb.collection("equides").get(),
  ]);
  const seances = seSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) as SeanceTravail[];
  const equides = eqSnap.docs
    .map((d) => ({ id: d.id, name: String((d.data() as any).name || ""), status: (d.data() as any).status }))
    .filter((e) => e.name && e.status !== "sorti" && e.status !== "deces");
  const stats = statsMois(seances, equides, mois);

  let analyse: AnalyseBilan | null = null, erreurIa: string | undefined;
  if (stats.nbSeances > 0) {
    if (!process.env.ANTHROPIC_API_KEY) erreurIa = "IA non configurée : seuls les chiffres sont disponibles.";
    else {
      try {
        const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 100_000, maxRetries: 1 });
        const rep = await client.messages.create({
          model: MODELE_PRINCIPAL, max_tokens: LIMITE_REPONSE, output_config: { effort: "low" },
          messages: [{ role: "user", content: consigneBilanTravail(stats, seances) }],
        } as any);
        analyse = lireAnalyseBilan(texteReponse(rep as any), stats);
        if (!analyse) erreurIa = "L'analyse n'a pas pu être lue : relancez-la.";
      } catch (e: any) { erreurIa = `Analyse indisponible : ${e?.message || e}`; }
    }
  }
  const bilan: BilanTravail = { mois, stats, analyse, ...(erreurIa ? { erreurIa } : {}), genereLe: new Date().toISOString() };
  await adminDb.collection(BILANS).doc(mois).set({ ...bilan, generePar: auteur, majLe: FieldValue.serverTimestamp() });
  return bilan;
}

/** Le gérant ; les enseignants viennent des fiches moniteurs actives (01/12/2026). */
export const GERANTS_BILAN_TRAVAIL = ["ceagon50@gmail.com"];

/**
 * Envoie le bilan par email, un message par personne : le gérant et chaque
 * enseignant (fiche moniteur active avec email). `sansGerant` : renvoi aux
 * seuls enseignants (le gérant l'a déjà reçu). Rend qui l'a reçu.
 */
export async function envoyerBilanTravail(bilan: BilanTravail, options: { sansGerant?: boolean } = {}): Promise<{ envoyes: string[]; echecs: string[]; ignores: string[] }> {
  const { Resend } = await import("resend");
  const { isRecipientAllowed, refreshEmailMode } = await import("@/lib/email-guard");
  const { REPLY_TO } = await import("@/lib/email-reply-to");
  const { URL_APP } = await import("@/lib/url-app");
  const { getClubInfo } = await import("@/lib/club-info");
  const { destinatairesBilanTravail, htmlBilanTravail, nomMois } = await import("@/lib/travail-bilan");
  await refreshEmailMode();
  let moniteurs: { name?: unknown; email?: unknown; status?: unknown }[] = [];
  try { moniteurs = (await adminDb.collection("moniteurs").get()).docs.map((d) => d.data() as any); }
  catch (e) { console.error("[bilan travail] fiches moniteurs", e); }
  const tous = destinatairesBilanTravail(moniteurs, options.sansGerant ? [] : GERANTS_BILAN_TRAVAIL)
    .filter((d) => !(options.sansGerant && GERANTS_BILAN_TRAVAIL.includes(d.email)));
  const ignores = tous.filter((d) => !isRecipientAllowed(d.email)).map((d) => d.nom || d.email);
  const destinataires = tous.filter((d) => isRecipientAllowed(d.email));
  const envoyes: string[] = [], echecs: string[] = [];
  if (!process.env.RESEND_API_KEY || !destinataires.length) return { envoyes, echecs, ignores };
  const club = await getClubInfo();
  const resend = new Resend(process.env.RESEND_API_KEY);
  const html = htmlBilanTravail(bilan.stats, bilan.analyse, club.nom)
    + (bilan.erreurIa ? `<p style="font-family:Arial;font-size:12px;color:#b45309">${bilan.erreurIa}</p>` : "")
    + `<p style="font-family:Arial;font-size:12px"><a href="${URL_APP}/admin/cavalerie?tab=travail">Ouvrir la feuille de travail</a></p>`;
  for (const d of destinataires) {
    try {
      const r: any = await resend.emails.send({
        from: process.env.RESEND_FROM_EMAIL || "Centre Equestre <onboarding@resend.dev>",
        replyTo: REPLY_TO, to: [d.email],
        subject: `Travail des poneys — bilan de ${nomMois(bilan.mois)}`,
        html,
      });
      if (r?.error) throw new Error(String(r.error?.message || r.error));
      envoyes.push(d.nom || d.email);
    } catch (e) {
      console.error("[bilan travail] envoi", d.email, e);
      echecs.push(d.nom || d.email);
    }
  }
  return { envoyes, echecs, ignores };
}

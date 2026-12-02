/**
 * /api/admin/acces-cabinet — Nicolas gère le lien de l'espace du cabinet
 * (lib/acces-cabinet). Admin seulement.
 *
 * GET  → { actif, creeLe, coupeLe, acces, emailComptable }
 * POST { action: "creer" }            → { lien } (rendu une seule fois ; l'ancien lien cesse de marcher)
 * POST { action: "couper" }           → plus aucun lien ne marche
 * POST { action: "envoyer", lien }    → envoie le lien et le mode d'emploi à
 *      l'adresse de la comptable (Paramètres → Identité du centre), copie à
 *      l'admin ; le lien doit être celui en cours.
 */
import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import { verifyAuth } from "@/lib/api-auth";
import { getClubInfo } from "@/lib/club-info";
import { logEmail } from "@/lib/email-log";
import { isRecipientAllowed, refreshEmailMode } from "@/lib/email-guard";
import { REPLY_TO } from "@/lib/email-reply-to";
import { emailButton, emailLayout, emailParagraphe, emailTitre } from "@/lib/email-templates";
import { adressesComptable } from "@/lib/envoi-comptable-utils";
import { reglagesEnvoiComptable } from "@/lib/envoi-comptable";
import { GUIDE_CABINET, jetonDuLien, lienCabinet } from "@/lib/acces-cabinet";
import { couperAccesCabinet, creerAccesCabinet, etatAccesCabinet, jetonCabinetValide } from "@/lib/acces-cabinet-serveur";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SANS_CACHE = { "Cache-Control": "private, no-store" };

export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const [etat, reglages] = await Promise.all([etatAccesCabinet(), reglagesEnvoiComptable()]);
  return NextResponse.json({ ...etat, emailComptable: reglages.emailComptable }, { headers: SANS_CACHE });
}

export async function POST(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const corps = await req.json().catch(() => ({}));
  try {
    if (corps?.action === "creer") {
      const jeton = await creerAccesCabinet(auth.uid);
      return NextResponse.json({ lien: lienCabinet(req.nextUrl.origin, jeton) }, { headers: SANS_CACHE });
    }
    if (corps?.action === "couper") {
      await couperAccesCabinet(auth.uid);
      return NextResponse.json({ ok: true });
    }
    if (corps?.action === "envoyer") {
      const jeton = jetonDuLien(corps.lien);
      if (!jeton || !(await jetonCabinetValide(jeton))) return NextResponse.json({ error: "Ce lien n'est plus valable : créez-en un nouveau." }, { status: 400 });
      const { valides, invalides } = adressesComptable((await reglagesEnvoiComptable()).emailComptable);
      if (!valides.length || invalides.length) return NextResponse.json({ error: "Adresse de la comptable absente ou invalide : Paramètres → Identité du centre." }, { status: 400 });
      await refreshEmailMode();
      const bloquees = valides.filter((a) => !isRecipientAllowed(a));
      if (bloquees.length) return NextResponse.json({ error: `Emails en mode restreint : « ${bloquees.join(", ")} » n'est pas dans la liste blanche.` }, { status: 400 });
      const cle = process.env.RESEND_API_KEY;
      if (!cle) return NextResponse.json({ error: "Clé d'envoi d'email absente (RESEND_API_KEY)." }, { status: 500 });

      const club = await getClubInfo();
      const lien = lienCabinet(req.nextUrl.origin, jeton);
      const subject = `${club.nom} — votre accès aux pièces comptables`;
      const html = emailLayout([
        emailTitre("Vos pièces comptables, mois par mois"),
        emailParagraphe("Bonjour,"),
        emailParagraphe(`Voici votre accès personnel à l'espace comptable de ${club.nom}. Vous y téléchargez, pour chaque mois depuis juillet 2026, le colis complet : FEC, contrôle de banque, tableaux et pièces justificatives. Le colis continue aussi d'arriver par email chaque mois.`),
        emailButton("Ouvrir l'espace comptable", lien),
        ...GUIDE_CABINET.map((g, i) => emailParagraphe(`<b>${i + 1}. ${g.titre}.</b> ${g.texte}`, 14)),
        emailParagraphe("Ce lien est personnel : il ouvre l'espace sans mot de passe. Si vous pensez qu'il a circulé, prévenez-nous : nous le remplaçons et l'ancien cesse aussitôt de fonctionner.", 13),
      ].join(""), "Votre accès aux pièces comptables du club");
      const copie = auth.email && !valides.includes(auth.email.toLowerCase()) ? [auth.email] : [];
      const envoi = await new Resend(cle).emails.send({
        from: process.env.RESEND_FROM_EMAIL || "Centre Equestre <onboarding@resend.dev>",
        replyTo: REPLY_TO, to: valides, ...(copie.length ? { bcc: copie } : {}), subject, html,
      });
      if (envoi.error) {
        await logEmail({ to: valides.join(", "), subject, context: "acces_cabinet", template: "accesCabinet", status: "failed", error: String(envoi.error.message || envoi.error).slice(0, 500), sentBy: auth.uid });
        return NextResponse.json({ error: `Envoi refusé : ${envoi.error.message || String(envoi.error)}` }, { status: 502 });
      }
      await logEmail({ to: [...valides, ...copie], subject, context: "acces_cabinet", template: "accesCabinet", status: "sent", sentBy: auth.uid });
      return NextResponse.json({ ok: true, to: valides });
    }
    return NextResponse.json({ error: "Action inconnue" }, { status: 400 });
  } catch (e) {
    console.error("[acces-cabinet]", (e as Error)?.message);
    return NextResponse.json({ error: "Opération impossible pour le moment." }, { status: 500 });
  }
}

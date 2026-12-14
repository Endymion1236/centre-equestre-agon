import { URL_APP } from "@/lib/url-app";
import { NextRequest, NextResponse } from "next/server";
import { attribuerPrioriteListeAttente, marquerPropositionListeAttenteEnvoyee } from "@/lib/waitlist-proposition";
import { verifyAuth } from "@/lib/api-auth";
import { logEmail } from "@/lib/email-log";
import { refreshEmailMode, isRecipientAllowed } from "@/lib/email-guard";
import { encadreConditionsPourType } from "@/lib/cgv-clauses";
import {
  emailLayout, emailButton, emailPanneau, emailLigne, emailTitre,
  emailParagraphe as P, emailSignature, emailCouleurs as CE,
} from "@/lib/email-templates";

/** Attribue la priorité de 24 h avant toute notification. */
export async function POST(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const { creneauId } = await req.json().catch(() => ({}));
  if (typeof creneauId !== "string" || !creneauId || creneauId.includes("/")) {
    return NextResponse.json({ error:"creneauId invalide" }, { status:400 });
  }
  const decision = await attribuerPrioriteListeAttente(creneauId);
  if (!decision.ok) {
    return NextResponse.json({ ok:false, raison:decision.raison }, { status:decision.statut });
  }
  const { c, w } = decision;
  const email = String(w.familyEmail || "").trim();

  await refreshEmailMode();
  const resendKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.RESEND_FROM_EMAIL || "Centre Equestre <onboarding@resend.dev>";
  const appUrl = URL_APP;

  let envoye = false;
  if (email && resendKey && isRecipientAllowed(email)) {
    const lien = `${appUrl}/espace-cavalier/reserver?creneau=${encodeURIComponent(String(creneauId))}`;
    // « 2026-10-23 » arrivait tel quel dans le message : la date se lit
    // maintenant « vendredi 23 octobre ».
    const dateLisible = c.date && /^\d{4}-\d{2}-\d{2}$/.test(String(c.date))
      ? new Date(`${c.date}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })
      : String(c.date || "");
    const subject = `Une place s'est libérée — ${c.activityTitle || "activité"}`;
    const html = emailLayout([
        emailTitre("Une place s'est libérée"),
        P(`Bonjour <strong>${w.familyName || ""}</strong>,`),
        P(`Bonne nouvelle : une place vient de se libérer pour <strong>${c.activityTitle || ""}</strong>${dateLisible ? ` le <strong>${dateLisible}</strong>` : ""}${c.startTime ? ` (${c.startTime}${c.endTime ? `–${c.endTime}` : ""})` : ""}, pour laquelle <strong>${w.childName || "votre cavalier"}</strong> est en liste d'attente.`),
        P("Elle vous est proposée en priorité pendant <strong>24&nbsp;heures</strong> — passé ce délai, elle sera proposée à la famille suivante.", 14),
        emailButton("Réserver la place", lien),
        P("Un souci pour réserver en ligne, ou une question ? Appelez-nous au <strong>02 44 84 99 96</strong> ou répondez à ce message — nous prendrons l'inscription avec vous.", 13),
        encadreConditionsPourType(String(c.activityType || "")),
        P(`<span style="color:${CE.discret};">Vous n'êtes plus intéressé ? Ignorez simplement ce message.</span>`, 12),
        emailSignature(),
      ].join("\n"), `Place disponible — ${c.activityTitle || ""}${dateLisible ? ` le ${dateLisible}` : ""}`);
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: fromEmail, to: email, subject, html }),
    });
    envoye = r.ok;
    await logEmail({ to: email, subject, context: "waitlist_proposition", template: "waitlistPropose", status: r.ok ? "sent" : "failed", sentBy: "system" }).catch(() => {});
  }

  if (envoye) await marquerPropositionListeAttenteEnvoyee(decision.id, decision.until);

  return NextResponse.json({ ok: true, famille: w.familyName, email, envoye });
}

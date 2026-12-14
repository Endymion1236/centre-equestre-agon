// Variante cron de /api/waitlist/propose (chaine des 24h).
import { URL_APP } from "@/lib/url-app";
import { NextRequest, NextResponse } from "next/server";
import { attribuerPrioriteListeAttente, marquerPropositionListeAttenteEnvoyee } from "@/lib/waitlist-proposition";
import { logEmail } from "@/lib/email-log";
import { refreshEmailMode, isRecipientAllowed } from "@/lib/email-guard";
import {
  emailLayout, emailButton, emailPanneau, emailLigne, emailTitre,
  emailParagraphe as P, emailSignature, emailCouleurs as CE,
} from "@/lib/email-templates";

/** Attribue la priorité de 24 h avant toute notification. */
export async function POST(req: NextRequest) {
  if (!process.env.CRON_SECRET || req.headers.get("x-cron-secret") !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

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
    const subject = `Une place s'est libérée — ${c.activityTitle || "activité"}`;
    const html = emailLayout([
        emailTitre("Une place s'est libérée"),
        P(`Bonjour <strong>${w.familyName || ""}</strong>,`),
        P(`Bonne nouvelle : une place vient de se libérer pour <strong>${c.activityTitle || ""}</strong>${c.date ? ` le <strong>${c.date}</strong>` : ""}${c.startTime ? ` (${c.startTime}–${c.endTime || ""})` : ""}, pour laquelle <strong>${w.childName || "votre cavalier"}</strong> est en liste d'attente.`),
        P("Elle vous est proposée en priorité pendant <strong>24&nbsp;heures</strong> — passé ce délai, elle sera proposée à la famille suivante.", 14),
        emailButton("Réserver la place", lien),
        P("Un souci pour réserver en ligne, ou une question ? Appelez-nous au <strong>02 44 84 99 96</strong> ou répondez à ce message — nous prendrons l'inscription avec vous.", 13),
        P(`<span style="color:${CE.discret};">Vous n'êtes plus intéressé ? Ignorez simplement ce message.</span>`, 12),
        emailSignature(),
      ].join("\n"), `Place disponible — ${c.activityTitle || ""}${c.date ? ` le ${c.date}` : ""}`);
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

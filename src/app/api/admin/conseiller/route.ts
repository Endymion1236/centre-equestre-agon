import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { Resend } from "resend";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth } from "@/lib/api-auth";
import { MODELE_PRINCIPAL, LIMITE_REPONSE, texteReponse } from "@/lib/ia-modeles";
import { prevoirTresorerie } from "@/lib/prevision-tresorerie";
import { lireTresoreriePrevision } from "@/lib/prevision-tresorerie-serveur";
import { CONSIGNES_CONSEILLER, DEMANDE_POINT, historiquePropre, questionPropre, resumeTexte, situationPropre, type SituationConseiller } from "@/lib/conseiller-financier";
import { isRecipientAllowed, refreshEmailMode } from "@/lib/email-guard";
import { REPLY_TO } from "@/lib/email-reply-to";
import { URL_APP } from "@/lib/url-app";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";

// ═══════════════════════════════════════════════════════════════════
// /api/admin/conseiller — conseiller financier du gérant (28/12/2026).
// Lecture seule sur la comptabilité : l'IA commente un résumé chiffré
// (lib/conseiller-financier), rien n'est encaissé ni modifié.
//
// GET                                   → prévision de trésorerie, seuil, points rangés
// POST { action: "seuil", seuil }       → seuil d'alerte (settings/tresorerie.seuilAlerte)
// POST { action: "point", situation }   → point du mois rédigé, rangé dans conseiller-points/{mois}
// POST { action: "question", situation, question, historique } → réponse
// POST { action: "envoyer", mois }      → le point rangé, par email au gérant
// ═══════════════════════════════════════════════════════════════════

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
/** Le gérant seul, comme la veille du matin. */
const DESTINATAIRES = ["ceagon50@gmail.com"];

const moisParis = () => new Date().toLocaleString("sv-SE", { timeZone: "Europe/Paris" }).slice(0, 7);

async function previsionServeur() {
  const t = await lireTresoreriePrevision();
  return { ...prevoirTresorerie({ ...t, moisCourant: moisParis() }), seuil: t.seuil };
}

/** Situation de l'écran + trésorerie relue côté serveur (jamais celle du navigateur). */
async function situationComplete(brute: unknown): Promise<SituationConseiller | null> {
  const s = situationPropre(brute);
  if (!s) return null;
  const p = await previsionServeur();
  s.tresorerie = {
    dernierMois: p.dernierMois, dernierSolde: p.dernierSolde, seuil: p.seuil,
    prevision: p.mois.map((m) => ({ mois: m.mois, solde: m.solde, variation: m.variation })),
    alertes: p.alertes.map((a) => a.texte),
  };
  return s;
}

export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  try {
    const [prevision, points] = await Promise.all([
      previsionServeur(),
      adminDb.collection("conseiller-points").orderBy("mois", "desc").limit(12).get(),
    ]);
    return NextResponse.json({
      prevision,
      points: points.docs.map((d) => { const x = d.data() as any; return { mois: x.mois, texte: x.texte, resume: x.resume, envoyeLe: x.envoyeLe?.toDate?.()?.toISOString?.() || null }; }),
    });
  } catch (e: any) {
    console.error("[conseiller] lecture", e?.message || e);
    return NextResponse.json({ error: "Lecture impossible." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const body = await req.json().catch(() => ({} as any));

  if (body.action === "seuil") {
    const seuil = Math.round(Number(body.seuil));
    if (!(seuil >= 0 && seuil <= 1_000_000)) return NextResponse.json({ error: "Seuil entre 0 et 1 000 000 €." }, { status: 400 });
    await adminDb.collection("settings").doc("tresorerie").set({ seuilAlerte: seuil }, { merge: true });
    return NextResponse.json({ ok: true, prevision: await previsionServeur() });
  }

  if (body.action === "point" || body.action === "question") {
    const rl = await checkRateLimit({ uid: auth.uid, routeKey: "conseiller", limit: 30, windowMs: 60 * 60_000 });
    if (!rl.allowed) return rateLimitResponse(rl);
    const situation = await situationComplete(body.situation);
    if (!situation) return NextResponse.json({ error: "Chiffres de l'exercice illisibles : rechargez la page." }, { status: 400 });
    const resume = resumeTexte(situation);
    let messages: { role: "user" | "assistant"; content: string }[];
    if (body.action === "point") {
      messages = [{ role: "user", content: `<resume_chiffre>\n${resume}\n</resume_chiffre>\n\n${DEMANDE_POINT}` }];
    } else {
      const question = questionPropre(body.question);
      if (!question) return NextResponse.json({ error: "Posez une question." }, { status: 400 });
      messages = [
        { role: "user", content: `<resume_chiffre>\n${resume}\n</resume_chiffre>\n\nRéponds à mes questions à partir de ce résumé, en 200 mots au plus.` },
        { role: "assistant", content: "Entendu, je m'appuie uniquement sur ces chiffres." },
        ...historiquePropre(body.historique),
        { role: "user", content: question },
      ];
      // L'alternance doit rester user/assistant : une question qui suit une question est fusionnée.
      for (let i = messages.length - 1; i > 0; i--) {
        if (messages[i].role === messages[i - 1].role) { messages[i - 1].content += "\n\n" + messages[i].content; messages.splice(i, 1); }
      }
    }
    try {
      const rep = await client.messages.create({
        model: MODELE_PRINCIPAL, max_tokens: LIMITE_REPONSE, output_config: { effort: "medium" },
        system: CONSIGNES_CONSEILLER, messages,
      } as any);
      const texte = texteReponse(rep as any);
      if (!texte) return NextResponse.json({ error: "Pas de réponse : réessayez." }, { status: 502 });
      if (body.action === "point") {
        await adminDb.collection("conseiller-points").doc(situation.mois).set({
          mois: situation.mois, texte, resume, creePar: auth.email || auth.uid, creeLe: FieldValue.serverTimestamp(),
        }, { merge: true });
      }
      return NextResponse.json({ ok: true, texte, resume });
    } catch (e: any) {
      console.error("[conseiller] IA", e?.message || e);
      return NextResponse.json({ error: "Le conseiller n'a pas pu répondre. Réessayez dans un instant." }, { status: 502 });
    }
  }

  if (body.action === "envoyer") {
    const mois = String(body.mois || "");
    if (!/^\d{4}-\d{2}$/.test(mois)) return NextResponse.json({ error: "Mois invalide." }, { status: 400 });
    const snap = await adminDb.collection("conseiller-points").doc(mois).get();
    if (!snap.exists) return NextResponse.json({ error: "Aucun point rédigé pour ce mois." }, { status: 404 });
    const p = snap.data() as any;
    const key = process.env.RESEND_API_KEY;
    await refreshEmailMode();
    const to = DESTINATAIRES.filter((e) => isRecipientAllowed(e));
    if (!key || !to.length) return NextResponse.json({ error: "Envoi d'emails indisponible." }, { status: 503 });
    const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const html = `<div style="font-family:Arial,sans-serif;max-width:640px;color:#1e293b">
<h2 style="color:#1e3a8a">Point financier — ${esc(mois)}</h2>
<div style="white-space:pre-wrap;line-height:1.5">${esc(String(p.texte || ""))}</div>
<p style="margin-top:20px"><a href="${URL_APP}/admin/comptabilite/conseiller">Ouvrir le conseiller financier</a></p>
<details><summary style="color:#64748b;font-size:12px">Chiffres utilisés</summary><pre style="font-size:11px;white-space:pre-wrap;color:#475569">${esc(String(p.resume || ""))}</pre></details>
<p style="font-size:11px;color:#94a3b8">Commentaire automatique à partir des chiffres du logiciel ; pour toute décision fiscale ou sociale, voir le cabinet.</p></div>`;
    await new Resend(key).emails.send({
      from: process.env.RESEND_FROM_EMAIL || "Centre Equestre <onboarding@resend.dev>",
      replyTo: REPLY_TO, to, subject: `Point financier de ${mois}`, html,
    });
    await snap.ref.set({ envoyeLe: FieldValue.serverTimestamp() }, { merge: true });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Action inconnue" }, { status: 400 });
}

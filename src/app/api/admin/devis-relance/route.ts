import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth } from "@/lib/api-auth";
import { MODELE_REDACTION, LIMITE_REPONSE, texteReponse } from "@/lib/ia-modeles";
import { toParisDateString } from "@/lib/date-local";
import { contexteRelance, lireRedaction, peutRelancer, promptRelance } from "@/lib/devis-relance";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// ═══════════════════════════════════════════════════════════════════
// POST /api/admin/devis-relance  { devisId, consigne }  (admin uniquement)
//
// L'IA propose l'objet et le texte d'une relance pour un devis envoyé resté
// sans réponse. Rien n'est envoyé ici : l'écran Devis affiche le brouillon,
// Nicolas le corrige et l'envoie par /api/send-email. Le devis est relu en
// base : l'IA ne voit que ce que le devis contient vraiment.
// ═══════════════════════════════════════════════════════════════════

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

export async function POST(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const body = await req.json().catch(() => ({}));
  const devisId = typeof body?.devisId === "string" ? body.devisId.trim() : "";
  const consigne = typeof body?.consigne === "string" ? body.consigne.slice(0, 2000) : "";
  if (!devisId) return NextResponse.json({ error: "devisId requis." }, { status: 400 });

  const snap = await adminDb.collection("devis").doc(devisId).get();
  if (!snap.exists) return NextResponse.json({ error: "Devis introuvable." }, { status: 404 });
  const d = snap.data() as any;
  if (!peutRelancer(d.status)) {
    return NextResponse.json({ error: "Seul un devis envoyé, sans réponse, se relance." }, { status: 409 });
  }

  const envoi = d.sentAt?.toDate ? toParisDateString(d.sentAt.toDate()) : null;
  const ctx = contexteRelance({
    numero: d.numero || devisId,
    familyName: d.familyName,
    serviceFacture: d.serviceFacture,
    items: Array.isArray(d.items) ? d.items : [],
    totalTTC: d.totalTTC,
    envoyeLe: envoi,
    validUntil: d.validUntil || null,
    lienReponse: !!d.token,
    relances: Array.isArray(d.relances) ? d.relances : [],
  }, toParisDateString());

  try {
    const rep = await client.messages.create({
      model: MODELE_REDACTION,
      max_tokens: LIMITE_REPONSE,
      output_config: { effort: "low" },
      messages: [{ role: "user", content: promptRelance(ctx, consigne) }],
    } as any);
    const { objet, message } = lireRedaction(texteReponse(rep as any), ctx.numero);
    if (!message) return NextResponse.json({ error: "L'IA n'a pas proposé de texte. Réessayez." }, { status: 502 });
    return NextResponse.json({ ok: true, objet, message, contexte: ctx });
  } catch (e: any) {
    console.error("[devis-relance]", e?.message || e);
    return NextResponse.json({ error: "La rédaction a échoué. Réessayez dans un instant." }, { status: 502 });
  }
}

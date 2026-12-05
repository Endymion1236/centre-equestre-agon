import { NextRequest, NextResponse } from "next/server";
import { atelierAutorise, HOTE_ATELIER_ASSISTANT } from "@/lib/assistant-atelier-serveur";
import { peutLirePlanningAssistant } from "@/lib/acces-assistant";
import { estEmailAdmin } from "@/lib/admin-emails";
import { DEMANDES_STAGE_ASSISTANT, resumeDemandeStageAssistant, reserverStageAssistantAtomique } from "@/lib/assistant-inscription-stage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

async function contexte(req: NextRequest) {
  if (!atelierAutorise(req)) return reply({ raison: "introuvable" }, 404);
  const token = req.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
  if (!token || token.length > 10_000) return reply({ raison: "connexion_requise" }, 401);
  const { adminDb: db, adminAuth: auth } = await import("@/lib/firebase-admin");
  if (auth.app.options.projectId !== "demo-club-assistant") return reply({ raison: "introuvable" }, 404);
  const identite = await auth.verifyIdToken(token, true).catch(() => null);
  if (!identite || identite.firebase.sign_in_provider === "anonymous" || estEmailAdmin(identite.email) ||
      !/^[-_A-Za-z0-9]{1,128}$/.test(identite.uid) ||
      !peutLirePlanningAssistant(identite, { actif: true, email: identite.email?.trim().toLowerCase(), planningLecture: true })) {
    return reply({ raison: "interdit" }, 403);
  }
  return { db, identite };
}

export async function GET(req: NextRequest) {
  const ctx = await contexte(req);
  if (ctx instanceof NextResponse) return ctx;
  const { db, identite } = ctx;
  const demandes = await db.runTransaction(async tx => {
    const droit = (await tx.get(db.collection("assistant-acces").doc(identite.uid))).data();
    if (!peutLirePlanningAssistant(identite, droit) || droit?.inscriptionsStage !== true) return null;
    const maintenant = new Date();
    const q = db.collection(DEMANDES_STAGE_ASSISTANT).where("valideJusquAu", ">", maintenant.toISOString()).limit(101);
    const docs = await tx.get(q);
    if (docs.size > 100) return "a_verifier";
    return docs.docs.flatMap(doc => {
      const r = resumeDemandeStageAssistant(doc.id, doc.data(), maintenant);
      return r ? [r] : [];
    });
  });
  return demandes === null ? reply({ raison: "interdit" }, 403) :
    demandes === "a_verifier" ? reply({ raison: "a_verifier" }, 409) : reply({ demandes });
}

export async function POST(req: NextRequest) {
  if (!atelierAutorise(req)) return reply({ raison: "introuvable" }, 404);
  if (req.headers.get("origin") !== "http://" + HOTE_ATELIER_ASSISTANT) return reply({ raison: "origine_non_autorisee" }, 403);
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json") return reply({ raison: "format_invalide" }, 415);
  const ctx = await contexte(req);
  if (ctx instanceof NextResponse) return ctx;
  const texte = await req.text();
  let body: Record<string, unknown> | null = null;
  try { if (texte.length <= 512) body = JSON.parse(texte); } catch { }
  if (!body || body.action !== "retenir-places" || typeof body.demandeId !== "string" ||
      !/^fam_[a-f0-9]{64}$/.test(body.demandeId)) return reply({ raison: "demande_invalide" }, 400);
  const r = await reserverStageAssistantAtomique(ctx.db, ctx.identite, body.demandeId, undefined, "cheque");
  return r.ok ? reply({ ok: true, prixTTC: r.prixTTC, expireLe: r.expireLe, rejoue: r.rejoue })
    : reply(r, r.raison === "interdit" ? 403 : 409);
}

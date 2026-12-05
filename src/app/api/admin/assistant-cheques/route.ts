import { NextRequest, NextResponse } from "next/server";
import { consignerChequePhysiqueStageAssistant, verifierGestionnaireChequeStageAssistant } from "@/lib/assistant-reglement-stage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const hoteAtelier = "127.0.0.1:18185";
const idCommande = /^asst_[a-f0-9]{64}$/;
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

function atelierAutorise(req: NextRequest) {
  return process.env.NODE_ENV === "development" &&
    process.env.ASSISTANT_BUREAU_DEMO === "1" &&
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === "demo-club-assistant" &&
    process.env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:18080" &&
    process.env.FIREBASE_AUTH_EMULATOR_HOST === "127.0.0.1:19099" &&
    !["FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "GOOGLE_APPLICATION_CREDENTIALS"].some(nom => process.env[nom]) &&
    req.headers.get("host") === hoteAtelier;
}

async function contexte(req: NextRequest) {
  if (!atelierAutorise(req)) return reply({ error: "introuvable" }, 404);
  const token = req.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
  if (!token || token.length > 10_000) return reply({ error: "connexion_requise" }, 401);
  // Ne charge pas le SDK Admin avant d'avoir établi l'isolation locale.
  const { adminDb: db, adminAuth: auth } = await import("@/lib/firebase-admin");
  if (auth.app.options.projectId !== "demo-club-assistant") return reply({ error: "introuvable" }, 404);
  const agent = await verifierGestionnaireChequeStageAssistant(auth, token);
  if (!agent) return reply({ error: "reserve_gestionnaire" }, 403);
  return { db, auth, token };
}

const nature = (s: unknown) => typeof s === "string" ? s : "";
export async function GET(req: NextRequest) {
  const ctx = await contexte(req);
  if (ctx instanceof NextResponse) return ctx;
  const docs = await ctx.db.collection("payments").where("source", "==", "assistant-stage").limit(100).get();
  const commandes = docs.docs.flatMap(s => {
    const p = s.data();
    if (!idCommande.test(s.id) || p.assistantModePrevu !== "cheque" || typeof p.totalTTC !== "number" ||
        !Number.isSafeInteger(Math.round(p.totalTTC * 100)) || p.totalTTC <= 0 ||
        (!p.assistantReceptionCheque && (!["pending", "expired"].includes(p.status) || p.paidAmount !== 0))) return [];
    const recu = p.assistantReceptionCheque;
    const statut = recu?.decision === "confirme" ? "confirme" : recu ? "a_verifier" : "attendu";
    return [{ id: s.id, commande: nature(p.orderId), famille: nature(p.familyName), stage: nature(p.stageTitle),
      montantAttendu: p.totalTTC,
      dateLimite: typeof p.assistantRetenueJusquAu === "string" && Number.isFinite(Date.parse(p.assistantRetenueJusquAu))
        ? p.assistantRetenueJusquAu : null,
      montantRecu: statut !== "attendu" && typeof p.paidAmount === "number" ? p.paidAmount : null,
      statut }];
  });
  return reply({ commandes });
}

export async function POST(req: NextRequest) {
  if (!atelierAutorise(req)) return reply({ error: "introuvable" }, 404);
  if (req.headers.get("origin") !== "http://" + hoteAtelier) return reply({ error: "origine_non_autorisee" }, 403);
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json") return reply({ error: "format_invalide" }, 415);
  const ctx = await contexte(req);
  if (ctx instanceof NextResponse) return ctx;
  let input: Record<string, unknown> | null;
  try {
    const texte = await req.text();
    input = texte.length <= 2048 ? JSON.parse(texte) : null;
  } catch { input = null; }
  if (!input || typeof input.paiementId !== "string" || !idCommande.test(input.paiementId)) {
    return reply({ error: "saisie_invalide" }, 400);
  }
  const resultat = await consignerChequePhysiqueStageAssistant(ctx.db, ctx.auth, ctx.token, input.paiementId, {
    attesteReceptionPhysique: input.attesteReceptionPhysique, montantCentimes: input.montantCentimes, reference: input.reference,
  });
  return reply(resultat, resultat.ok ? 200 : resultat.raison === "interdit" ? 403 : resultat.raison === "saisie_invalide" ? 400 : 409);
}

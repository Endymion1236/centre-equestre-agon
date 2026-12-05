import { NextRequest, NextResponse } from "next/server";
import { atelierAutorise, HOTE_ATELIER_ASSISTANT } from "@/lib/assistant-atelier-serveur";
import { cloreJournalAtelier, preparerEcritureJournalAtelier, RefusJournalAtelier } from "@/lib/assistant-journal-transaction";
import { estCommandeStageAssistant } from "@/lib/assistant-paiement-en-ligne";

export const runtime = "nodejs";
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

const idValide = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const mots = ["paymentId", "familyId", "familyName", "modeLabel", "ref", "activityTitle", "raison", "correctionDe",
  "retablitDe", "bankLineKey", "bankLineLabel", "typeMouvement", "sens", "source"] as const;
const drapeaux = ["isAvoir", "isDeposit", "isCorrection", "isApportCaisse", "isVersementBanque"] as const;

export async function POST(req: NextRequest) {
  if (!atelierAutorise(req)) return reply({ raison: "introuvable" }, 404);
  if (req.headers.get("origin") !== "http://" + HOTE_ATELIER_ASSISTANT ||
      req.headers.get("content-type")?.split(";")[0] !== "application/json") return reply({ raison: "interdit" }, 403);
  const token = req.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
  if (!token || token.length > 10_000) return reply({ raison: "connexion_requise" }, 401);
  const { adminDb: db, adminAuth: auth } = await import("@/lib/firebase-admin");
  if (auth.app.options.projectId !== "demo-club-assistant") return reply({ raison: "introuvable" }, 404);
  const auteur = await auth.verifyIdToken(token, true).catch(() => null);
  if (!auteur || auteur.email_verified !== true || auteur.assistantDedie || auteur.service ||
      auteur.firebase.sign_in_provider === "anonymous" || (auteur.admin !== true && auteur.moniteur !== true)) return reply({ raison: "interdit" }, 403);
  const texte = await req.text();
  let body: Record<string, unknown> | null = null;
  try { if (texte.length <= 70_000) body = JSON.parse(texte); } catch { }
  if (!body || typeof body !== "object" || Array.isArray(body)) return reply({ raison: "saisie_invalide" }, 400);
  try {
    if (body.action === "clore") {
      if (auteur.admin !== true || auteur.moniteur) return reply({ raison: "interdit" }, 403);
      if (typeof body.jour !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.jour) ||
          !Array.isArray(body.idsVus) || body.idsVus.length > 500 || !body.idsVus.every(idValide)) return reply({ raison: "saisie_invalide" }, 400);
      return reply(await cloreJournalAtelier(db, body.jour, body.idsVus, auteur));
    }
    if (body.action !== "ecrire" || !body.data || typeof body.data !== "object" || Array.isArray(body.data)) return reply({ raison: "saisie_invalide" }, 400);
    const data = body.data as Record<string, unknown>;
    if (typeof data.montant !== "number" || !Number.isFinite(data.montant) || Math.abs(data.montant) > 10_000_000 ||
        typeof data.mode !== "string" || !/^[a-z_]{1,40}$/.test(data.mode) || estCommandeStageAssistant(data.paymentId) ||
        data.source === "assistant-cheque" || (data.paymentId && !idValide(data.paymentId))) return reply({ raison: "saisie_invalide" }, 400);
    const date = data.explicitDate === undefined ? new Date() : new Date(String(data.explicitDate));
    if (!Number.isFinite(date.getTime()) || date.getTime() > Date.now() + 1000) return reply({ raison: "date_invalide" }, 400);
    const champs: Record<string, string | boolean> = {};
    for (const k of mots) if (typeof data[k] === "string" && data[k].length <= 400) champs[k] = data[k];
    for (const k of drapeaux) if (typeof data[k] === "boolean") champs[k] = data[k];
    if (Object.keys(data).some(k => !["montant", "mode", "explicitDate", ...mots, ...drapeaux].includes(k))) {
      return reply({ raison: "champ_non_pris_en_charge" }, 400);
    }
    const ref = db.collection("encaissements").doc();
    await db.runTransaction(async tx => {
      if (typeof data.paymentId === "string" && data.paymentId &&
          estCommandeStageAssistant(data.paymentId, (await tx.get(db.collection("payments").doc(data.paymentId))).data())) {
        throw new RefusJournalAtelier("journal_a_verifier");
      }
      const ajouter = await preparerEcritureJournalAtelier(db, tx, ref, {
        ...champs, montant: data.montant as number, mode: data.mode as string, dateIso: date.toISOString(),
      }, date);
      ajouter();
    });
    return reply({ id: ref.id });
  } catch (e) {
    if (e instanceof RefusJournalAtelier) return reply({ raison: e.raison }, 409);
    throw e;
  }
}

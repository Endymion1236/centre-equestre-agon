import { NextRequest, NextResponse } from "next/server";
import { atelierAutorise, HOTE_ATELIER_ASSISTANT } from "@/lib/assistant-atelier-serveur";
import { consignerDemandeStageFamille, proposerDevisStageFamille, relireDemandeStageFamille, retirerDemandeStageFamille } from "@/lib/assistant-inscription-stage";

export const runtime = "nodejs";
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(req: NextRequest) {
  if (!atelierAutorise(req)) return reply({ raison: "introuvable" }, 404);
  if (req.headers.get("origin") !== "http://" + HOTE_ATELIER_ASSISTANT) return reply({ raison: "origine_non_autorisee" }, 403);
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json") return reply({ raison: "format_invalide" }, 415);
  const token = req.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
  if (!token || token.length > 10_000) return reply({ raison: "connexion_requise" }, 401);

  let input: Record<string, unknown> | null;
  try {
    const texte = await req.text();
    input = texte.length <= 4096 ? JSON.parse(texte) : null;
  } catch { input = null; }
  if (!input || typeof input !== "object" || Array.isArray(input)) return reply({ raison: "demande_invalide" }, 400);

  // Le SDK ne s'ouvre qu'une fois le confinement au projet fictif établi.
  const { adminDb: db, adminAuth: auth } = await import("@/lib/firebase-admin");
  if (auth.app.options.projectId !== "demo-club-assistant") return reply({ raison: "introuvable" }, 404);
  if (input.action === "etat-demande") {
    const etat = await relireDemandeStageFamille(db, auth, token, input);
    return etat ? reply({ ok: true, ...etat }) : reply({ raison: "non_autorise" }, 403);
  }
  if (input.action === "retirer-demande") {
    if (typeof input.demandeId !== "string" || !/^fam_[a-f0-9]{64}$/.test(input.demandeId)) {
      return reply({ raison: "demande_invalide" }, 400);
    }
    const ok = await retirerDemandeStageFamille(db, auth, token, input.demandeId);
    return ok ? reply({ ok: true }) : reply({ ok: false, raison: "retrait_non_disponible" }, 409);
  }
  if (input.action !== "devis" && input.action !== "demander-inscription") return reply({ raison: "demande_invalide" }, 400);
  const resultat = input.action === "devis"
    ? await proposerDevisStageFamille(db, auth, token, input)
    : await consignerDemandeStageFamille(db, auth, token, { ...input, moyen: "cheque" });
  return reply(resultat, resultat.ok ? 200 : resultat.raison === "non_autorise" ? 403 : 409);
}

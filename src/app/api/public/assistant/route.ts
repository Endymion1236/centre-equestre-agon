/**
 * /api/public/assistant — la bulle d'aide du site vitrine (lib/assistant-site).
 * Ouverte sans compte, en LECTURE SEULE (un seul outil : chercher_creneaux,
 * les données publiques du planning, comme la borne).
 *
 * GET  → { actif } (interrupteur `settings/assistant-site.actif`, vrai par défaut)
 * POST { messages: [{ role, content }] } → { text, liens }
 *
 * Garde-fous de coût, l'IA étant facturée à chaque question : origine du
 * site exigée, 20 questions par visiteur en 10 min (empreinte de l'adresse IP,
 * jamais l'adresse elle-même), 600 par jour pour tout le site, questions et
 * conversation bornées, trois recherches de planning au plus par réponse.
 */
import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { adminDb } from "@/lib/firebase-admin";
import { checkRateLimit } from "@/lib/rate-limit";
import { chercherCreneauxBorne } from "@/lib/borne-creneaux";
import { LIMITE_REPONSE, MODELE_REDACTION, texteReponse } from "@/lib/ia-modeles";
import { assistantSitePrompt } from "@/lib/assistant-site-prompt";
import { conversationPropre, DOC_REGLAGE_ASSISTANT_SITE, LIMITE_JOURNEE, LIMITE_VISITEUR, lireReponseAssistant } from "@/lib/assistant-site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SANS_CACHE = { "Cache-Control": "no-store" };
const REPLI = "Je n'arrive pas à répondre pour le moment. Vous pouvez appeler le club ou écrire depuis la page Contact.";

const outils: Anthropic.Tool[] = [{
  name: "chercher_creneaux",
  description: "Cherche les créneaux à venir (cours, stages, balades…) avec horaires, tarifs et places restantes. À utiliser pour toute question de disponibilité, de date ou de prix d'une séance.",
  input_schema: {
    type: "object" as const,
    properties: {
      start: { type: "string", description: "Date de début AAAA-MM-JJ (défaut : aujourd'hui)" },
      end: { type: "string", description: "Date de fin AAAA-MM-JJ (défaut : début + 42 jours, max +120 jours)" },
      type: { type: "string", enum: ["cours", "stage", "stage_journee", "balade", "competition", "anniversaire"], description: "Type d'activité (facultatif)" },
    },
  },
}];

async function actif(): Promise<boolean> {
  try {
    const s = await adminDb.collection("settings").doc(DOC_REGLAGE_ASSISTANT_SITE).get();
    return !s.exists || (s.data() as any)?.actif !== false;
  } catch { return false; }
}

/** Même site : l'en-tête Origin (ou Referer) doit être celui de la page. */
function memeOrigine(req: NextRequest): boolean {
  const source = req.headers.get("origin") || req.headers.get("referer") || "";
  try { return new URL(source).host === req.nextUrl.host || new URL(source).host === req.headers.get("host"); } catch { return false; }
}

export async function GET() {
  return NextResponse.json({ actif: await actif() }, { headers: SANS_CACHE });
}

export async function POST(req: NextRequest) {
  if (!memeOrigine(req)) return NextResponse.json({ error: "Origine refusée." }, { status: 403 });
  if (!(await actif())) return NextResponse.json({ error: "Assistant indisponible." }, { status: 404, headers: SANS_CACHE });
  const corps = await req.json().catch(() => null);
  const messages = conversationPropre(corps?.messages);
  if (!messages) return NextResponse.json({ error: "Question manquante." }, { status: 400 });

  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "inconnu";
  const visiteur = "ip-" + createHash("sha256").update(`assistant-site:${ip}`).digest("hex").slice(0, 24);
  const [parVisiteur, parJour] = await Promise.all([
    checkRateLimit({ uid: visiteur, routeKey: "assistant-site", ...LIMITE_VISITEUR }),
    checkRateLimit({ uid: "site", routeKey: "assistant-site-jour", ...LIMITE_JOURNEE }),
  ]);
  if (!parVisiteur.allowed || !parJour.allowed) {
    return NextResponse.json({ text: "Beaucoup de questions en peu de temps : je fais une pause. Vous pouvez appeler le club ou écrire depuis la page Contact.", liens: [{ label: "Contact", href: "/contact" }] }, { status: 429, headers: SANS_CACHE });
  }

  try {
    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 45_000, maxRetries: 1 });
    const system = await assistantSitePrompt();
    const fil: Anthropic.MessageParam[] = messages.map((m) => ({ role: m.role, content: m.content }));
    const demander = () => anthropic.messages.create({ model: MODELE_REDACTION, max_tokens: LIMITE_REPONSE, output_config: { effort: "low" }, system, tools: outils, messages: fil } as any) as Promise<Anthropic.Message>;
    let reponse = await demander();
    for (let tour = 0; reponse.stop_reason === "tool_use" && tour < 3; tour++) {
      const resultats: Anthropic.ToolResultBlockParam[] = [];
      for (const b of reponse.content) {
        if (b.type !== "tool_use") continue;
        let contenu: string;
        try { contenu = b.name === "chercher_creneaux" ? await chercherCreneauxBorne(b.input as any) : `Outil inconnu : ${b.name}`; }
        catch (e) { console.error("[assistant-site] planning", (e as Error)?.message); contenu = "Planning indisponible pour le moment."; }
        resultats.push({ type: "tool_result", tool_use_id: b.id, content: contenu });
      }
      fil.push({ role: "assistant", content: reponse.content }, { role: "user", content: resultats });
      reponse = await demander();
    }
    const { text, liens } = lireReponseAssistant(texteReponse(reponse as any));
    return NextResponse.json({ text: text || REPLI, liens }, { headers: SANS_CACHE });
  } catch (e) {
    console.error("[assistant-site]", (e as { status?: number })?.status, String((e as Error)?.message || "").slice(0, 200));
    return NextResponse.json({ text: REPLI, liens: [{ label: "Contact", href: "/contact" }] }, { headers: SANS_CACHE });
  }
}

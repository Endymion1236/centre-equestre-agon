import { NextRequest, NextResponse } from "next/server";
import { analyserLiensCaisse, type LienCaisse } from "@/lib/diagnostic-liens-caisse";
import { hashEncaissement } from "@/lib/compta-hash";
import { contexteDiagnosticReprise } from "@/lib/diagnostic-reprise-acces";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const LIMITE = 5000;
const json = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const moisParis = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit" });
const modesArgent = new Set(["especes", "cheque", "cb_terminal", "cb_online", "virement", "sepa"]);
const sha256 = /^[a-f0-9]{64}$/;
function nature(r: { mode?: unknown; isAvoir?: unknown; isApportCaisse?: unknown; isVersementBanque?: unknown }) {
  const { mode, isAvoir, isApportCaisse: apport, isVersementBanque: versement } = r;
  if ([isAvoir, apport, versement].some(v => v !== undefined && typeof v !== "boolean")) return "a_classer";
  if ((apport && versement) || ((apport || versement) && (mode !== "especes" || isAvoir))) return "a_classer";
  if (apport) return "apport_caisse";
  if (versement) return "versement_banque";
  if (mode === "avoir" || isAvoir) return "avoir_ou_bon";
  return typeof mode === "string" && modesArgent.has(mode) ? "argent" : "a_classer";
}

export async function GET(req: NextRequest) {
  const hote = req.headers.get("host");
  const indisponible = () => json({ error: "Diagnostic indisponible." }, 404);
  if (contexteDiagnosticReprise(process.env, hote) === "ferme") return indisponible();
  const { adminAuth, adminDb } = await import("@/lib/firebase-admin");
  const contexte = contexteDiagnosticReprise(process.env, hote, adminAuth.app.options.projectId ?? "");
  if (contexte === "ferme") return indisponible();
  const jeton = req.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
  const agent = jeton && jeton.length <= 10_000 ? await adminAuth.verifyIdToken(jeton, true).catch(() => null) : null;
  if (!agent || agent.admin !== true || agent.email_verified !== true || agent.assistantDedie ||
      agent.moniteur || agent.service || agent.firebase.sign_in_provider === "anonymous")
    return json({ error: "Réservé aux gestionnaires." }, 403);
  if (req.nextUrl.searchParams.size) return json({ error: "Le contrôle exige le journal entier." }, 400);
  try {
    const snap = await adminDb.runTransaction(tx => tx.get(adminDb.collection("encaissements")
      .select("date", "dateIso", "hash", "previousHash", "montant", "mode", "modeLabel",
        "paymentId", "familyId", "familyName", "ref", "activityTitle", "raison", "correctionDe",
        "isApportCaisse", "isVersementBanque", "isAvoir")
      .limit(LIMITE + 1)), { readOnly: true });
    if (snap.size > LIMITE) return json({ error: "Journal trop volumineux : aucun résultat partiel." }, 422);
    const totaux = new Map<string, { mois: string; nature: string; lignes: number; centimes: number }>();
    const liens: LienCaisse[] = [];
    let empreintesInvalides = 0, nonTotalisees = 0, aClasser = 0;
    for (const doc of snap.docs) {
      const r = doc.data();
      const dateReelle = typeof r.date?.toDate === "function" ? r.date.toDate() as Date : undefined;
      const dateIso = typeof r.dateIso === "string" ? r.dateIso : "";
      const hash = typeof r.hash === "string" ? r.hash : "";
      const precedent = typeof r.previousHash === "string" ? r.previousHash : undefined;
      liens.push({ dateIso: dateIso || dateReelle?.toISOString(), hash, previousHash: precedent });
      if ((r.hash != null && typeof r.hash !== "string") ||
          (r.previousHash != null && typeof r.previousHash !== "string")) {
        empreintesInvalides++;
      } else if (hash && (!sha256.test(hash) || !dateIso || !Number.isFinite(Date.parse(dateIso)) ||
          !Number.isFinite(r.montant) || typeof r.mode !== "string" ||
          hash !== await hashEncaissement({ ...r, montant: r.montant, mode: r.mode, dateIso, previousHash: precedent }))) {
        empreintesInvalides++;
      }
      const c = nature(r);
      if (c === "a_classer") aClasser++;
      const brut = typeof r.montant === "number" ? r.montant * 100 : NaN;
      const centimes = Math.round(brut);
      if (!dateReelle || !Number.isFinite(dateReelle.getTime()) || !Number.isSafeInteger(centimes) ||
          Math.abs(centimes - brut) > 1e-6) { nonTotalisees++; continue; }
      const mois = moisParis.format(dateReelle);
      const cle = `${mois}:${c}`;
      const ancien = totaux.get(cle) ?? { mois, nature: c, lignes: 0, centimes: 0 };
      if (!Number.isSafeInteger(ancien.centimes + centimes)) return json({ error: "Totaux non représentables." }, 422);
      totaux.set(cle, { ...ancien, lignes: ancien.lignes + 1, centimes: ancien.centimes + centimes });
    }
    const s = analyserLiensCaisse(liens);
    return json({
      contexte, lignes: snap.size, sansEmpreinte: s.sansEmpreinte, empreintesInvalides,
      referencesAbsentes: s.referencesAbsentes, parentsPartages: s.parentsPartages,
      empreintesRepetees: s.empreintesRepetees, ecartsAuTri: s.ecartsAuTri,
      nonTotalisees, aClasser, ouvertureAutorisee: false,
      totaux: [...totaux.values()].sort((a,b) => a.mois.localeCompare(b.mois) || a.nature.localeCompare(b.nature)),
    });
  } catch {
    return json({ error: "Diagnostic indisponible." }, 500);
  }
}

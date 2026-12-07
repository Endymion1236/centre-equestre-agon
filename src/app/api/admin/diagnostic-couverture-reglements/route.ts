import { NextRequest, NextResponse } from "next/server";
import { contexteDiagnosticReprise } from "@/lib/diagnostic-reprise-acces";
import { resumerCommandesSansLien } from "@/lib/diagnostic-commandes-zero";
import { pistesCarte, type Trace } from "@/lib/diagnostic-pistes-carte";
import { pistesSepa } from "@/lib/diagnostic-pistes-sepa";
import { commandeDansCouverture, mesurerCouvertureReglements, moisCouvertureValide, PLAFOND_COUVERTURE } from "@/lib/diagnostic-couverture-reglements";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const json = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(req: NextRequest) {
  const hote = req.headers.get("host");
  const indisponible = () => json({ error: "Contrôle indisponible." }, 404);
  if (contexteDiagnosticReprise(process.env, hote) === "ferme") return indisponible();
  const { adminAuth, adminDb } = await import("@/lib/firebase-admin");
  if (contexteDiagnosticReprise(process.env, hote, adminAuth.app.options.projectId ?? "") === "ferme") return indisponible();
  const jeton = req.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
  const agent = jeton && jeton.length <= 10_000 ? await adminAuth.verifyIdToken(jeton, true).catch(() => null) : null;
  if (!agent || agent.admin !== true || agent.email_verified !== true || agent.assistantDedie ||
      agent.moniteur || agent.service || agent.firebase.sign_in_provider === "anonymous")
    return json({ error: "Réservé aux gestionnaires." }, 403);
  const mois = req.nextUrl.searchParams.get("mois") ?? "";
  if (req.nextUrl.searchParams.size !== 1 || !moisCouvertureValide.test(mois))
    return json({ error: "Un mois au format AAAA-MM est requis." }, 400);
  try {
    const bilan = await adminDb.runTransaction(async tx => {
      const commandes = await tx.get(adminDb.collection("payments").select("date", "status", "paidAmount", "orderId", "paymentRef", "totalTTC", "paymentMode", "isFree", "isInstitutional").limit(PLAFOND_COUVERTURE + 1));
      if (commandes.size > PLAFOND_COUVERTURE) return null;
      const journal = await tx.get(adminDb.collection("encaissements").select("paymentId", "montant", "mode", "correctionDe",
        "retablitDe", "isAvoir", "isApportCaisse", "isVersementBanque", "sepaEcheanceId", "ref").limit(PLAFOND_COUVERTURE + 1));
      if (journal.size > PLAFOND_COUVERTURE) return null;
      const ordres = commandes.docs.map(d => {
        const date = d.get("date"), orderId: unknown = d.get("orderId");
        return { id: d.id, date: typeof date?.toDate === "function" ? date.toDate() : undefined,
          status: d.get("status"), paidAmount: d.get("paidAmount"),
          orderId: typeof orderId === "string" ? orderId : undefined, paymentRef: d.get("paymentRef"),
          totalTTC: d.get("totalTTC"), paymentMode: d.get("paymentMode"),
          isFree: d.get("isFree"), isInstitutional: d.get("isInstitutional") };
      });
      const recus = journal.docs.map(d => ({
        id: d.id, ref: d.get("ref"), paymentId: d.get("paymentId"), montant: d.get("montant"), mode: d.get("mode"),
        correctionDe: d.get("correctionDe"), retablitDe: d.get("retablitDe"), sepaEcheanceId: d.get("sepaEcheanceId"),
        isAvoir: d.get("isAvoir"), isApportCaisse: d.get("isApportCaisse"), isVersementBanque: d.get("isVersementBanque"),
      }));
      const couverture = mesurerCouvertureReglements(mois, ordres, recus, true);
      if (couverture.etat !== "controle_disponible") return null;
      if (couverture.sansLien === 0)
        return { ...couverture, pistesSepa: { pisteSepaUnique: 0, pisteSepaAmbigue: 0, sansPisteSepa: 0 } };
      const echeances = await tx.get(adminDb.collection("echeances-sepa").select("paymentId", "orderId", "montant", "status").limit(PLAFOND_COUVERTURE + 1));
      const pistes = pistesSepa(ordres.map(c => ({ id: c.id, orderId: c.orderId, aExaminer: commandeDansCouverture(c, mois) })),
        echeances.docs.map(d => ({ id: d.id, paymentId: d.get("paymentId"), orderId: d.get("orderId"),
          montant: d.get("montant"), status: d.get("status") })), recus, echeances.size <= PLAFOND_COUVERTURE);
      const sepa = pistes && pistes.sansLienDirect === couverture.sansLien ? {
        pisteSepaUnique: pistes.pisteSepaUnique, pisteSepaAmbigue: pistes.pisteSepaAmbigue, sansPisteSepa: pistes.sansPisteSepa,
      } : null;
      const eligibles = ordres.map(c => ({ ...c, aExaminer: commandeDansCouverture(c, mois) }));
      const idsLies = new Set(recus.map(r => r.paymentId));
      const sansLien = eligibles.filter(c => c.aExaminer && !idsLies.has(c.id));
      const idsSansLien = sansLien.map(c => c.id);
      const natureSansLien = sansLien.length === couverture.sansLien ? resumerCommandesSansLien(sansLien) : null;
      // Au plus trois requêtes ciblées. Aucune lecture des sessions ou données de paiement sensibles.
      const limiteTraces = 500;
      if (idsSansLien.length !== couverture.sansLien || idsSansLien.length > 90)
        return { ...couverture, natureSansLien, pistesSepa: sepa, pistesCarte: null };
      const traces: Trace[] = [];
      for (let i = 0; i < idsSansLien.length; i += 30) {
        const snap = await tx.get(adminDb.collection("cawl_confirmations")
          .where("paymentId", "in", idsSansLien.slice(i, i + 30)).select("paymentId", "source", "amountCents")
          .limit(limiteTraces - traces.length + 1));
        if (traces.length + snap.size > limiteTraces) return { ...couverture, natureSansLien, pistesSepa: sepa, pistesCarte: null };
        traces.push(...snap.docs.map(d => ({ paymentId: d.get("paymentId"), source: d.get("source"), amountCents: d.get("amountCents") })));
      }
      const carte = pistesCarte(eligibles, recus, traces, true);
      return { ...couverture, natureSansLien, pistesSepa: sepa, pistesCarte: carte?.commandesSansLien === couverture.sansLien ? carte : null };
    }, { readOnly: true });
    if (!bilan || bilan.etat !== "controle_disponible")
      return json({ error: "Aucun bilan partiel n’est affiché." }, 422);
    return json(bilan);
  } catch {
    return json({ error: "Contrôle indisponible." }, 500);
  }
}

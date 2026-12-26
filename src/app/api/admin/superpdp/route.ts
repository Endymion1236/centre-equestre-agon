import { NextRequest, NextResponse } from "next/server";
import { verifyAuth } from "@/lib/api-auth";
import { appelSuperPdp, roleConfigure } from "@/lib/superpdp";
import { resumerFacture, type RoleSuperPdp } from "@/lib/superpdp-regles";
import { apercuDepense } from "@/lib/superpdp-depenses";
import { adminDb } from "@/lib/firebase-admin";
import { compteDeProductionDuClub } from "@/lib/superpdp-reception";
import { importerFacturesRecues } from "@/lib/superpdp-import";
import { etatRegion } from "@/lib/superpdp-region";
import { refusEnvoi, referenceExterne, lireValidation, suiviEnvoi, messageEnvoiRefuse, PAR_SUPERPDP } from "@/lib/superpdp-emission";
import { FieldValue } from "firebase-admin/firestore";

// ═══════════════════════════════════════════════════════════════════
// /api/admin/superpdp — essai de la plateforme agréée Super PDP
// (bac à sable, admin uniquement). Rien de réel ne part : les deux
// entreprises sont fictives (Burger Queen = le club, Tricatel = un
// fournisseur).
//
// GET  ?action=etat                       → connexion de chaque rôle
// GET  ?action=factures&role=club         → factures reçues et envoyées
// GET  ?action=apercu-depenses            → factures reçues par le club, vues
//      comme elles arriveraient dans Dépenses (lecture seule, rien n'est écrit)
// POST { action: "envoyer-test", de }     → facture d'essai générée par
//      Super PDP, envoyée par « de » (club ou fournisseur) à l'autre
//      (bac à sable seulement)
// POST { action: "emettre", paymentId }  → le Factur-X d'une facture client
//      pro part sur le compte de PRODUCTION du club (lib/superpdp-emission)
// POST { action: "importer" }             → factures reçues sur le compte de
//      PRODUCTION du club → pièces de Dépenses (lib/superpdp-import)
// ═══════════════════════════════════════════════════════════════════

export const dynamic = "force-dynamic";
// Super PDP n'accepte que des appels venus de l'Union européenne (à partir du
// 20/12/2026) : cette fonction tourne à Paris, pas aux États-Unis (lib/superpdp-region).
export const preferredRegion = "cdg1";
export const maxDuration = 60;

const ROLES: RoleSuperPdp[] = ["club", "fournisseur"];
const estRole = (r: unknown): r is RoleSuperPdp => r === "club" || r === "fournisseur";

export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const action = req.nextUrl.searchParams.get("action") || "etat";
  try {
    if (action === "etat") {
      const roles = await Promise.all(ROLES.map(async (role) => {
        if (!roleConfigure(role)) return { role, configure: false };
        try {
          const c = await (await appelSuperPdp(role, "/v1.beta/companies/me")).json();
          return { role, configure: true, ok: true, entreprise: c.formal_name || c.trade_name || "—", mode: c.env || "—",
            ...(role === "club" ? { reception: compteDeProductionDuClub(c) } : {}) };
        } catch (e: any) {
          return { role, configure: true, ok: false, erreur: e?.message || String(e) };
        }
      }));
      return NextResponse.json({ roles, region: etatRegion(process.env.VERCEL_REGION) });
    }
    if (action === "factures") {
      const role = req.nextUrl.searchParams.get("role");
      if (!estRole(role)) return NextResponse.json({ error: "role : club ou fournisseur" }, { status: 400 });
      const d = await (await appelSuperPdp(role, "/v1.beta/invoices?order=desc&limit=50&expand[]=en_invoice&expand[]=en_invoice.seller&expand[]=en_invoice.buyer&expand[]=events")).json();
      return NextResponse.json({ factures: (d.data || []).map(resumerFacture) });
    }
    if (action === "apercu-depenses") {
      const d = await (await appelSuperPdp("club", "/v1.beta/invoices?direction=in&order=desc&limit=20&expand[]=en_invoice&expand[]=en_invoice.seller&expand[]=en_invoice.buyer")).json();
      const recues = (d.data || []).filter((f: any) => f.en_invoice);
      // Débits du relevé des mois couverts par ces factures et du suivant (paiement après facture).
      const mois = new Set<string>();
      for (const f of recues) {
        const date = String(f.en_invoice.issue_date || "");
        if (!/^\d{4}-\d{2}/.test(date)) continue;
        const [a, m] = date.slice(0, 7).split("-").map(Number);
        mois.add(date.slice(0, 7));
        mois.add(m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`);
      }
      const depenses: any[] = [];
      for (const m of [...mois].slice(0, 12)) {
        const snap = await adminDb.collection("depenses").where("mois", "==", m).get();
        snap.forEach((doc) => depenses.push({ id: doc.id, ...doc.data() }));
      }
      return NextResponse.json({
        apercus: recues.map((f: any) => ({ id: f.id, ...apercuDepense(f.en_invoice, depenses) })),
        moisLus: [...mois].sort(),
      });
    }
    return NextResponse.json({ error: `Action inconnue : ${action}` }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || String(e) }, { status: 502 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const body = await req.json().catch(() => ({} as any));
  try {
    if (body.action === "importer") {
      const bilan = await importerFacturesRecues(auth.uid || "admin");
      return NextResponse.json(bilan, { status: bilan.ok ? 200 : 409 });
    }
    if (body.action === "emettre") {
      return await emettreFacture(req, String(body.paymentId || ""), auth.email || auth.uid || "admin");
    }
    if (body.action === "envoyer-test") {
      const de: RoleSuperPdp = estRole(body.de) ? body.de : "club";
      // Jamais de facture d'essai depuis le compte réel du club.
      if (de === "club") {
        const c = await (await appelSuperPdp("club", "/v1.beta/companies/me")).json();
        if (c.env === "production") return NextResponse.json({ error: "Compte de production : pas de facture d'essai." }, { status: 409 });
      }
      // Super PDP fabrique une facture valide dont le vendeur est l'entreprise
      // du jeton et l'acheteur une autre entreprise du bac à sable.
      const xml = await (await appelSuperPdp(de, "/v1.beta/invoices/generate_test_invoice?format=ubl")).text();
      const envoi = await (await appelSuperPdp(de, `/v1.beta/invoices?external_id=${encodeURIComponent(`essai-${Date.now()}`)}`, {
        method: "POST", headers: { "Content-Type": "application/xml" }, body: xml,
      })).json();
      return NextResponse.json({ ok: true, id: envoi.id });
    }
    return NextResponse.json({ error: "Action inconnue" }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || String(e) }, { status: 502 });
  }
}

/**
 * Envoi d'une facture client sur Super PDP (26/12/2026, la plateforme retenue
 * à la place de Cecurity). Compte de production du club exigé ; le PDF
 * Factur-X est celui de /api/admin/facturx-pdf, contrôlé par le validateur de
 * la plateforme avant l'envoi ; la facture est marquée déposée seulement si la
 * plateforme l'a acceptée.
 */
async function emettreFacture(req: NextRequest, paymentId: string, par: string) {
  if (!paymentId) return NextResponse.json({ error: "paymentId requis." }, { status: 400 });
  const compte = compteDeProductionDuClub(await (await appelSuperPdp("club", "/v1.beta/companies/me")).json());
  if (!compte.ok) return NextResponse.json({ error: compte.raison }, { status: 409 });

  const ref = adminDb.collection("payments").doc(paymentId);
  // Lecture et verrou dans une transaction : deux clics ne font pas deux envois.
  let refus: string | null = null, numero = "";
  await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const p = snap.exists ? (snap.data() as any) : null;
    const fam = p?.familyId ? (await tx.get(adminDb.collection("families").doc(p.familyId))).data() : null;
    refus = refusEnvoi(p, fam || null);
    if (refus) return;
    numero = referenceExterne(p.invoiceNumber);
    tx.update(ref, { superpdpEnvoiEnCours: FieldValue.serverTimestamp() });
  });
  if (refus) return NextResponse.json({ error: refus }, { status: 409 });

  const liberer = () => ref.update({ superpdpEnvoiEnCours: FieldValue.delete() }).catch(() => {});
  try {
    const pdfRes = await fetch(`${req.nextUrl.origin}/api/admin/facturx-pdf?paymentId=${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: req.headers.get("authorization") || "" },
    });
    if (!pdfRes.ok) {
      const t = await pdfRes.text().catch(() => "");
      await liberer();
      return NextResponse.json({ error: `PDF Factur-X impossible à produire (${pdfRes.status}) ${t.slice(0, 200)}` }, { status: 502 });
    }
    const pdf = new Uint8Array(await pdfRes.arrayBuffer());

    // Contrôle EN 16931 + règles françaises par la plateforme, avant l'envoi.
    const form = new FormData();
    form.append("file", new Blob([pdf], { type: "application/pdf" }), `${numero}.pdf`);
    const val = await fetch(`${process.env.SUPERPDP_ENDPOINT || "https://api.superpdp.tech"}/v1.beta/validation_reports`, { method: "POST", body: form });
    if (val.ok) {
      const motif = lireValidation(await val.json().catch(() => null));
      if (motif) { await liberer(); return NextResponse.json({ error: motif }, { status: 422 }); }
    }

    const envoi = await (await appelSuperPdp("club", `/v1.beta/invoices?external_id=${encodeURIComponent(numero)}`, {
      method: "POST", headers: { "Content-Type": "application/pdf" }, body: pdf,
    })).json();
    const suivi = suiviEnvoi(envoi);
    await ref.update({
      facturxDeposeLe: FieldValue.serverTimestamp(), facturxDeposePar: `${PAR_SUPERPDP} (${par})`,
      ...suivi, superpdpEnvoiEnCours: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp(),
    });
    return NextResponse.json({ ok: true, numero, ...suivi });
  } catch (e: any) {
    await liberer();
    return NextResponse.json({ error: messageEnvoiRefuse(e?.message || String(e)) }, { status: 502 });
  }
}

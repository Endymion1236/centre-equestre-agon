import { estCommandeStageAssistant } from "@/lib/assistant-paiement-en-ligne";
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { verifyAuth } from "@/lib/api-auth";
import { getClubInfo } from "@/lib/club-info";
import { buildFacturXXml, sirenDepuisFiche } from "@/lib/facturx";

// ═══════════════════════════════════════════════════════════════════
// GET /api/admin/facturx?paymentId=…  (admin uniquement)
//
// Télécharge le XML Factur-X (profil EN 16931, syntaxe CII) d'une
// FACTURE DÉFINITIVE (doc payments avec invoiceNumber). Une commande
// sans numéro de facture est refusée : le format est réservé aux
// pièces définitives numérotées.
// ═══════════════════════════════════════════════════════════════════

export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  try {
    const paymentId = (req.nextUrl.searchParams.get("paymentId") || "").trim();
    if (!paymentId) {
      return NextResponse.json({ error: "paymentId requis." }, { status: 400 });
    }
    const snap = await adminDb.collection("payments").doc(paymentId).get();
    if (!snap.exists) {
      return NextResponse.json({ error: "Paiement introuvable." }, { status: 404 });
    }
    const p = snap.data() as any;
    if (estCommandeStageAssistant(paymentId, p)) {
      return NextResponse.json({ error: "L’export Factur-X n’est pas raccordé pour ce parcours par chèque." }, { status: 409 });
    }
    if (!p.invoiceNumber) {
      return NextResponse.json(
        { error: "Cette commande n'a pas de numéro de facture — le Factur-X est réservé aux factures définitives." },
        { status: 400 }
      );
    }

    // Adresse + SIREN du client (renseignés sur la fiche famille, surtout
    // pertinents pour les clients pros/collectivités).
    let buyerAddress: string | undefined;
    let buyerSiren: string | undefined;
    if (p.familyId) {
      try {
        const famSnap = await adminDb.collection("families").doc(p.familyId).get();
        if (famSnap.exists) {
          const f = famSnap.data() as any;
          const parts = [f.address, [f.zipCode, f.city].filter(Boolean).join(" ")].filter(Boolean);
          if (parts.length > 0) buyerAddress = parts.join(", ");
          buyerSiren = sirenDepuisFiche(f);
        }
      } catch {
        /* adresse facultative */
      }
    }

    const club = await getClubInfo();
    const xml = buildFacturXXml(
      {
        invoiceNumber: p.invoiceNumber,
        invoiceDate: p.invoiceDate || p.date,
        buyer: { name: p.familyName || "Client", email: p.familyEmail, siren: buyerSiren, address: buyerAddress },
        items: (p.items || []).map((i: any) => ({
          label: i.activityTitle || i.description || "Prestation",
          priceHT: i.priceHT,
          tva: typeof i.tva === "number" ? i.tva : 5.5,
          priceTTC: i.priceTTC || 0,
        })),
        totalTTC: p.totalTTC || 0,
        paidAmount: 0,
        // Cadre de facturation FR (BT-23) : prestations de SERVICES →
        // S2 si la facture est déjà intégralement réglée au dépôt, S1 sinon.
        // Choix par défaut à faire confirmer par le cabinet comptable / la PA.
        businessProcess: p.status === "paid" ? "S2" : "S1", // facture pleine : les règlements figurent au dossier, la facture porte le dû total
        dueDate: p.dueDate || p.stageDate || null, // échéance saisie à l'émission (client pro), sinon début du stage
      },
      club
    );

    const filename = `FACTUR-X_${String(p.invoiceNumber).replace(/[^\w.-]/g, "_")}.xml`;
    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (e: any) {
    console.error("[facturx]", e);
    // Message réel plutôt que « Erreur interne » : ces routes sont réservées à
    // l'administration, et sans le motif une facture qui refuse de sortir est
    // indiagnosticable depuis l'écran — il faut aller lire les logs Vercel.
    const message = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: `Factur-X — ${message}` }, { status: 500 });
  }
}

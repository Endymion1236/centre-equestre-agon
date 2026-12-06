import { NextRequest, NextResponse } from "next/server";
import { mentionsPaiementTexte } from "@/lib/mentions-facture";
import { getClubInfo } from "@/lib/club-info";
import { renderToBuffer, Document, Page, Text, View, StyleSheet, Image } from "@react-pdf/renderer";
import { readFileSync } from "fs";
import { join } from "path";

// Logo encodé en base64 au démarrage
let logoBase64 = "";
try {
  const logoBuffer = readFileSync(join(process.cwd(), "public", "images", "logo-ce-agon.png"));
  logoBase64 = `data:image/png;base64,${logoBuffer.toString("base64")}`;
} catch { console.warn("Logo non trouvé"); }
import React from "react";
import { verifyAuth } from "@/lib/api-auth";
import { generateSEPAQR } from "@/lib/payment-qr";
import { estCommandeStageAssistant } from "@/lib/assistant-paiement-en-ligne";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { construireAffichageReglementsFacture } from "@/lib/facture-reglements";
import { echeancierSepaFacture, type EcheancierFacture } from "@/lib/echeancier-sepa-facture";
import { lignesPourPdf } from "@/lib/lignes-facture";
import { completerHorairesLignes } from "@/lib/format-stage";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Libellé d'une ligne de facture.
 *
 * Le panier compose déjà `activityTitle` avec le prénom (« Promenade coucher
 * de soleil — Loucia ») : le recoller donnait « … — Loucia — Loucia » sur la
 * facture. Même règle que les emails (lib/email-prestations) — le prénom n'est
 * ajouté que s'il manque.
 */
function libelleLigne(item: any): string {
  const titre = String(item?.activityTitle || item?.label || item?.description || item?.name || "").trim();
  const enfant = String(item?.childName || "").trim();
  const enfantAffichable = enfant && !enfant.startsWith("child_") && enfant !== "—";
  if (!titre) return enfantAffichable ? `Prestation — ${enfant}` : "Prestation";
  if (!enfantAffichable) return titre;
  const normaliser = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return normaliser(titre).includes(normaliser(enfant)) ? titre : `${titre} — ${enfant}`;
}

const BLUE = "#1e3a5f";
const GRAY = "#6b7280";
const LIGHT = "#f9fafb";
const GREEN = "#15803d";
const ORANGE = "#c2410c";

const s = StyleSheet.create({
  page:       { fontFamily: "Helvetica", fontSize: 9, padding: "32 40 60 40", color: "#1f2937", backgroundColor: "#fff" },
  // Header
  header:     { flexDirection: "row", justifyContent: "space-between", marginBottom: 20, paddingBottom: 14, borderBottomWidth: 2, borderBottomColor: BLUE },
  clubName:   { fontSize: 13, fontFamily: "Helvetica-Bold", color: BLUE, marginBottom: 2 },
  clubSub:    { fontSize: 8, color: GRAY, marginBottom: 1.5 },
  invTitle:   { fontSize: 22, fontFamily: "Helvetica-Bold", color: BLUE, textAlign: "right" },
  invMeta:    { fontSize: 8, color: GRAY, textAlign: "right", marginTop: 2 },
  // Parties
  parties:    { flexDirection: "row", justifyContent: "space-between", marginBottom: 20 },
  partyBox:   { width: "47%" },
  partyLabel: { fontSize: 7, fontFamily: "Helvetica-Bold", color: "#9ca3af", letterSpacing: 0.8, textTransform: "uppercase", marginBottom: 4 },
  partyName:  { fontSize: 10, fontFamily: "Helvetica-Bold", color: BLUE, marginBottom: 2 },
  partySub:   { fontSize: 8, color: GRAY, lineHeight: 1.6 },
  // Table
  thead:      { flexDirection: "row", backgroundColor: BLUE, padding: "6 8", borderRadius: 3, marginBottom: 1 },
  theadTxt:   { color: "#fff", fontSize: 8, fontFamily: "Helvetica-Bold" },
  trow:       { flexDirection: "row", padding: "5 8", borderBottomWidth: 1, borderBottomColor: "#f3f4f6" },
  trowAlt:    { flexDirection: "row", padding: "5 8", backgroundColor: LIGHT, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" },
  cDesc:      { flex: 4 },
  cQty:       { flex: 1, textAlign: "center" },
  cPUHT:      { flex: 1.2, textAlign: "right" },
  cRemise:    { flex: 1, textAlign: "right" },
  cTVA:       { flex: 1, textAlign: "right" },
  cTTC:       { flex: 1.2, textAlign: "right" },
  cellTxt:    { fontSize: 8.5, color: "#374151" },
  cellSubtitle: { fontSize: 7.5, color: "#6b7280", marginTop: 2 },
  cellGray:   { fontSize: 8.5, color: GRAY },
  cellBold:   { fontSize: 8.5, fontFamily: "Helvetica-Bold", color: BLUE },
  // Récap TVA
  tvaSection: { marginTop: 10, marginBottom: 4 },
  tvaLabel:   { fontSize: 7, fontFamily: "Helvetica-Bold", color: GRAY, letterSpacing: 0.8, textTransform: "uppercase", marginBottom: 4 },
  tvaRow:     { flexDirection: "row", gap: 8, marginBottom: 2 },
  tvaCell:    { width: 70, fontSize: 8, color: GRAY },
  tvaCellVal: { width: 70, fontSize: 8, color: "#374151" },
  // Totaux
  totalsBox:  { alignItems: "flex-end", marginTop: 8, marginBottom: 16 },
  totalRow:   { flexDirection: "row", marginBottom: 3 },
  totLbl:     { fontSize: 8.5, color: GRAY, width: 90, textAlign: "right" },
  totVal:     { fontSize: 8.5, color: "#1f2937", width: 75, textAlign: "right" },
  totTTCLbl:  { fontSize: 11, fontFamily: "Helvetica-Bold", color: BLUE, width: 90, textAlign: "right" },
  totTTCVal:  { fontSize: 11, fontFamily: "Helvetica-Bold", color: BLUE, width: 75, textAlign: "right" },
  // Paiement
  payBox:     { padding: "10 12", borderRadius: 5, borderWidth: 1, marginBottom: 14 },
  payPaid:    { backgroundColor: "#f0fdf4", borderColor: "#86efac" },
  payUnpaid:  { backgroundColor: "#fff7ed", borderColor: "#fdba74" },
  // Tampon "PAYÉ" : encadré rouge incliné en bas à droite, façon tampon encreur.
  // Position absolue par rapport à la page, au-dessus du pied de page.
  stampBox:   { position: "absolute", bottom: 80, right: 50, transform: "rotate(-12deg)", borderWidth: 3, borderColor: "#dc2626", borderRadius: 6, padding: "5 16", opacity: 0.8 },
  stampTxt:   { color: "#dc2626", fontSize: 26, fontFamily: "Helvetica-Bold", letterSpacing: 3 },
  payTitle:   { fontSize: 10, fontFamily: "Helvetica-Bold", marginBottom: 3 },
  payDetail:  { fontSize: 8, color: GRAY, lineHeight: 1.6 },
  // QR Code SEPA pour faciliter le paiement par virement (norme EPC069-12)
  qrRow:      { flexDirection: "row", marginTop: 8, alignItems: "center" },
  qrImg:      { width: 75, height: 75, marginRight: 12 },
  qrText:     { fontSize: 8, color: GRAY, lineHeight: 1.5, flex: 1 },
  qrTitle:    { fontSize: 9, fontFamily: "Helvetica-Bold", color: BLUE, marginBottom: 2 },
  // Footer
  footer:     { position: "absolute", bottom: 24, left: 40, right: 40, textAlign: "center", fontSize: 7, color: "#9ca3af", borderTopWidth: 1, borderTopColor: "#e5e7eb", paddingTop: 6 },
  logo:       { width: 48, height: 48, objectFit: "contain" },
  // Mention TVA non applicable
  mentionTVA: { fontSize: 7.5, color: GRAY, marginTop: 8, fontStyle: "italic" },
});

// Regrouper les items par taux de TVA pour le récap
function getTvaRecap(items: any[]) {
  const recap: Record<string, { base: number; tva: number; montant: number }> = {};
  for (const item of items) {
    const taux = item.tva ?? item.tvaTaux ?? 5.5;
    const key = `${taux}`;
    const ht = item.priceHT || 0;
    const montantTVA = ht * (taux / 100);
    if (!recap[key]) recap[key] = { base: 0, tva: taux, montant: 0 };
    recap[key].base += ht;
    recap[key].montant += montantTVA;
  }
  return Object.values(recap);
}

/** Relit les créneaux des lignes qui n'ont pas de planning, puis complète (lib/format-stage). */
async function completerHorairesDepuisLaBase(items: any[]): Promise<any[]> {
  const ids = new Set<string>();
  for (const item of items || []) {
    if (!item || item.sousTitre || item.stageSchedule || (Array.isArray(item.stageDates) && item.stageDates.length > 0) || (item.date && item.startTime)) continue;
    for (const id of Array.isArray(item.creneauIds) ? item.creneauIds : item.creneauId ? [item.creneauId] : []) {
      if (typeof id === "string" && id) ids.add(id);
    }
  }
  if (ids.size === 0) return items;
  const creneauxParId = new Map<string, { date: string; startTime: string; endTime: string }>();
  try {
    const snaps = await Promise.all([...ids].slice(0, 60).map((id) => adminDb.collection("creneaux").doc(id).get()));
    for (const snap of snaps) {
      if (!snap.exists) continue;
      const c = snap.data() as any;
      creneauxParId.set(snap.id, { date: String(c.date || ""), startTime: String(c.startTime || ""), endTime: String(c.endTime || "") });
    }
  } catch (e) {
    console.warn("[invoice-pdf] créneaux des lignes illisibles :", e);
  }
  return completerHorairesLignes(items, creneauxParId);
}

export async function POST(request: NextRequest) {
  // 🔒 Auth obligatoire
  const auth = await verifyAuth(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const CLUB = await getClubInfo();
    let body = await request.json();
    // Une facture du pilote est une pièce lue en base, jamais recomposée depuis la fiche
    // courante ou les paramètres envoyés par le navigateur.
    if (estCommandeStageAssistant(body?.paymentId)) {
      const paymentId = body.paymentId as string;
      const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
      const auteur = token ? await adminAuth.verifyIdToken(token, true).catch(() => null) : null;
      const p = (await adminDb.collection("payments").doc(paymentId).get()).data();
      if (!auteur || auteur.email_verified !== true || auteur.assistantDedie || auteur.service ||
          !p || p.source !== "assistant-stage" || (p.familyId !== auteur.uid && auteur.admin !== true)) {
        return NextResponse.json({ error: "Facture introuvable." }, { status: 404 });
      }
      const f = p.assistantFacture;
      if (p.status !== "paid" || p.needsReview || p.assistantReceptionCheque?.decision !== "confirme" ||
          !p.assistantPlacesConfirmeesLe || typeof p.invoiceNumber !== "string" || !/^F-\d{4}-\d{4,}$/.test(p.invoiceNumber) ||
          !f || !Number.isFinite(Date.parse(f.emissionIso)) || !Array.isArray(f.items) ||
          f.totalTTC !== p.totalTTC || f.totalTTC !== p.paidAmount || typeof f.totalHT !== "number") {
        return NextResponse.json({ error: "Aucune facture définitive pour cette réservation." }, { status: 409 });
      }
      const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris" }).format(new Date(f.emissionIso));
      body = { paymentId, invoiceNumber: p.invoiceNumber, date, documentType: "facture",
        familyName: f.familyName, familyEmail: f.familyEmail, familyAddress: f.familyAddress,
        items: f.items, totalTTC: f.totalTTC, totalHT: f.totalHT,
        totalTVA: Math.round((f.totalTTC - f.totalHT) * 100) / 100,
        paidAmount: f.totalTTC, paymentMode: "Chèque", paymentDate: date,
        paymentDetails: [{ mode: "cheque", modeLabel: "Chèque", montant: f.totalTTC, date }],
      };
    }
    const {
      invoiceNumber, date, prestationDate,
      familyName, familyEmail, familyAddress,
      // Site facturé quand le client est une structure à plusieurs services
      // (une collectivité qui règle pour plusieurs centres de loisirs).
      serviceFacture,
      items: itemsRecus = [], totalHT: totalHTRecu = 0, totalTVA: totalTVARecu = 0, totalTTC = 0,
      paidAmount = 0, paymentMode, paymentDate,
      paymentDetails, // [{ mode, modeLabel, montant, date }] — sinon reconstruit via paymentId
      paymentId,
      remise,
      documentType, // "avoir" | "proforma" | "devis" ; déduit du préfixe sinon
      validUntil, // devis : fin de validité, jj/mm/aaaa
    } = body;

    // Lignes ramenées au total de la facture (lib/lignes-facture) : la 1re
    // échéance d'un forfait en 3× portait les lignes du forfait entier, d'où
    // un HT plus grand que le TTC et une TVA négative sur le PDF.
    const lignes = lignesPourPdf({ totalTTC, items: Array.isArray(itemsRecus) ? itemsRecus : [], totalHT: totalHTRecu, totalTVA: totalTVARecu });
    // Lignes sans planning mais avec leurs créneaux : dates et horaires relus
    // en base (réservation en ligne d'un mois non chargé, cas COSTEGROSSE).
    const items: any[] = await completerHorairesDepuisLaBase(lignes.items);
    const totalHT = lignes.totalHT;
    const totalTVA = lignes.totalTVA;

    // Le titre était écrit en dur : un avoir comme un devis proforma
    // s'imprimaient tous deux « FACTURE ». Un avoir annule une vente, un
    // proforma n'est pas une pièce comptable et n'ouvre aucun droit à
    // déduction de TVA — les trois ne peuvent pas porter le même titre.
    // Le type explicite prime ; à défaut, le préfixe du numéro fait foi
    // (AV-YYYY-NNNN pour la séquence des avoirs, PF-xxxxxx pour un proforma).
    const numeroTexte = String(invoiceNumber || "");
    // Un devis n'est pas une pièce comptable non plus : ni règlement, ni IBAN,
    // ni tampon PAYÉ, mais une validité et une place pour le bon pour accord.
    const estDevis = documentType === "devis";
    const estAvoir = !estDevis && (documentType === "avoir" || /^AV-/i.test(numeroTexte));
    const estProforma =
      !estAvoir && !estDevis && (documentType === "proforma" || /^PF-/i.test(numeroTexte));
    const titreDocument = estDevis
      ? "DEVIS"
      : estAvoir
        ? "AVOIR"
        : estProforma
          ? "FACTURE PROFORMA"
          : "FACTURE";
    const nomFichier = estDevis ? "devis" : estAvoir ? "avoir" : estProforma ? "proforma" : "facture";

    const isPaid = !estDevis && (paidAmount || 0) >= (totalTTC || 0);
    const resteDu = Math.max(0, (totalTTC || 0) - (paidAmount || 0));
    const tvaRecap = getTvaRecap(items);
    const isTVAApplicable = totalTVA > 0;

    // Générer le QR SEPA pour paiement par virement (norme EPC069-12) :
    // uniquement si la facture n'est pas réglée ET qu'il reste un montant > 0.
    // Le client peut scanner avec son app bancaire pour pré-remplir le virement.
    // Commande réglée par prélèvement SEPA : l'échéancier à venir est annoncé,
    // et le virement (IBAN, QR) ne porte que sur ce qu'il ne couvre pas —
    // sinon la famille était invitée à payer deux fois.
    let echeancier: EcheancierFacture | null = null;
    if (!estAvoir && !estDevis && !isPaid && resteDu > 0 && paymentId) {
      try {
        const paySnap = await adminDb.collection("payments").doc(String(paymentId)).get();
        const orderId = paySnap.exists ? (paySnap.data() as any)?.orderId : null;
        const [parPaiement, parCommande] = await Promise.all([
          adminDb.collection("echeances-sepa").where("paymentId", "==", String(paymentId)).get(),
          orderId ? adminDb.collection("echeances-sepa").where("orderId", "==", String(orderId)).get() : Promise.resolve(null),
        ]);
        const vues = new Map<string, any>();
        for (const d of [...parPaiement.docs, ...(parCommande?.docs || [])]) vues.set(d.id, d.data());
        echeancier = echeancierSepaFacture([...vues.values()], resteDu);
      } catch (e) { console.warn("[invoice-pdf] échéancier SEPA illisible:", e); }
    }
    const resteAVirer = echeancier ? echeancier.resteHorsPrelevement : resteDu;

    const sepaLibelle = `${invoiceNumber} ${familyName || ""}`.trim().slice(0, 70);
    const qrSEPAResult = (!estAvoir && !estDevis && !isPaid && resteAVirer > 0)
      ? await generateSEPAQR(resteAVirer, sepaLibelle, "pdf")
      : null;
    const qrSEPADataUrl = qrSEPAResult?.dataUrl || null;

    // Construction du libellé de règlement :
    // - Si paymentDetails fourni (plusieurs encaissements) → lister chaque ligne
    // - Sinon → fallback sur paymentMode simple (compat)
    // Détail des règlements : si non fourni explicitement, on le reconstruit
    // depuis les encaissements liés au paiement (ex. acompte CB + solde prélevé).
    let resolvedDetails: any[] = Array.isArray(paymentDetails) ? paymentDetails : [];
    if (resolvedDetails.length === 0 && paymentId && !estDevis) {
      try {
        const encSnap = await adminDb.collection("encaissements").where("paymentId", "==", String(paymentId)).get();
        resolvedDetails = encSnap.docs
          .map((d) => d.data() as any)
          .filter((e) => Number(e.montant || 0) > 0)
          .sort((a, b) => String(a.dateIso || "").localeCompare(String(b.dateIso || "")))
          .map((e) => ({
            mode: e.mode,
            modeLabel: e.modeLabel || e.mode,
            montant: Number(e.montant || 0),
            date: e.dateIso ? new Date(e.dateIso).toLocaleDateString("fr-FR") : undefined,
          }));
      } catch { /* en cas d'échec, on retombe sur le libellé simple */ }
    }

    // Une facture partielle doit montrer les encaissements déjà reçus au même
    // titre qu'une facture soldée. L'ancien rendu conditionnait ces lignes à
    // `isPaid` : les 150 € de trois règlements distincts étaient additionnés,
    // puis leur détail disparaissait tant que le solde restait dû.
    const affichageReglements = construireAffichageReglementsFacture({
      paidAmount,
      paymentMode,
      paymentDate,
      paymentDetails: resolvedDetails,
    });

    const doc = React.createElement(Document, { title: `${estDevis ? "Devis" : estAvoir ? "Avoir" : estProforma ? "Facture proforma" : "Facture"} ${invoiceNumber}`, author: CLUB.nom },
      React.createElement(Page, { size: "A4", style: s.page },

        // ── En-tête ──────────────────────────────────────────────────────
        React.createElement(View, { style: s.header },
          React.createElement(View, { style: { flexDirection: "row", alignItems: "center", gap: 10 } },
            logoBase64 ? React.createElement(Image, { src: logoBase64, style: s.logo }) : null,
            React.createElement(View, {},
              React.createElement(Text, { style: s.clubName }, CLUB.nom),
              React.createElement(Text, { style: s.clubSub }, CLUB.legalName),
              React.createElement(Text, { style: s.clubSub }, CLUB.address),
              React.createElement(Text, { style: s.clubSub }, `Tél : ${CLUB.tel} · ${CLUB.email}`),
              React.createElement(Text, { style: s.clubSub }, `SIRET : ${CLUB.siret}`),
              CLUB.tvaIntra
                ? React.createElement(Text, { style: s.clubSub }, `N° TVA intracommunautaire : ${CLUB.tvaIntra}`)
                : React.createElement(Text, { style: s.clubSub }, "TVA non applicable — art. 293B CGI"),
            ),
          ),
          React.createElement(View, {},
            React.createElement(Text, { style: estProforma ? [s.invTitle, { fontSize: 15 }] : s.invTitle }, titreDocument),
            React.createElement(Text, { style: s.invMeta }, `N° ${invoiceNumber}`),
            estProforma
              ? React.createElement(Text, { style: s.invMeta }, "Document non comptable — ne vaut pas facture")
              : null,
            estDevis
              ? React.createElement(Text, { style: s.invMeta }, "Document non comptable — ne vaut pas facture")
              : null,
            React.createElement(Text, { style: s.invMeta }, `${estDevis ? "Établi" : "Émise"} le : ${date}`),
            estDevis && validUntil
              ? React.createElement(Text, { style: s.invMeta }, `Valable jusqu'au : ${validUntil}`)
              : null,
            prestationDate
              ? React.createElement(Text, { style: s.invMeta }, `Prestation du : ${prestationDate}`)
              : null,
          ),
        ),

        // ── Client ───────────────────────────────────────────────────────
        React.createElement(View, { style: { marginBottom: 20 } },
          React.createElement(Text, { style: s.partyLabel }, estDevis ? "Destinataire" : "Facturé à"),
          React.createElement(Text, { style: s.partyName }, familyName || ""),
          serviceFacture ? React.createElement(Text, { style: s.partySub }, `Service : ${serviceFacture}`) : null,
          familyEmail ? React.createElement(Text, { style: s.partySub }, familyEmail) : null,
          familyAddress ? React.createElement(Text, { style: s.partySub }, familyAddress) : null,
        ),

        // ── Tableau des prestations ───────────────────────────────────────
        React.createElement(View, { style: s.thead },
          React.createElement(Text, { style: [s.theadTxt, s.cDesc] }, "Désignation"),
          React.createElement(Text, { style: [s.theadTxt, s.cQty] }, "Qté"),
          React.createElement(Text, { style: [s.theadTxt, s.cPUHT] }, "PU HT"),
          React.createElement(Text, { style: [s.theadTxt, s.cRemise] }, "Remise"),
          React.createElement(Text, { style: [s.theadTxt, s.cTVA] }, "TVA"),
          React.createElement(Text, { style: [s.theadTxt, s.cTTC] }, "Total TTC"),
        ),
        ...(items).map((item: any, i: number) => {
          const taux = item.tva ?? item.tvaTaux ?? 5.5;
          const disc = item.remise || item.discount || 0;
          // Construire le sous-titre : planning du stage (si présent) sinon vide
          let subtitle = "";
          if (item.sousTitre) {
            subtitle = String(item.sousTitre);
          } else if (item.stageSchedule) {
            subtitle = item.stageSchedule;
          } else if (Array.isArray(item.stageDates) && item.stageDates.length > 0) {
            // Fallback : construire à partir des dates brutes
            const formatDate = (d: string) => {
              const dt = new Date(d);
              return isNaN(dt.getTime()) ? d : dt.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
            };
            const first = item.stageDates[0];
            const last = item.stageDates[item.stageDates.length - 1];
            const dateRange = item.stageDates.length === 1
              ? formatDate(first.date)
              : `${formatDate(first.date)} → ${formatDate(last.date)}`;
            const hours = first.startTime && first.endTime ? ` · ${first.startTime}–${first.endTime}` : "";
            subtitle = `${dateRange}${hours}`;
          } else if (item.date && item.startTime) {
            // Ancien format : date + startTime à la racine de l'item
            const dt = new Date(item.date);
            const d = isNaN(dt.getTime()) ? item.date : dt.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
            subtitle = `${d} · ${item.startTime}${item.endTime ? `–${item.endTime}` : ""}`;
          }
          return React.createElement(View, { key: String(i), style: i % 2 === 0 ? s.trow : s.trowAlt },
            React.createElement(View, { style: s.cDesc },
              React.createElement(Text, { style: s.cellTxt },
                libelleLigne(item)),
              subtitle ? React.createElement(Text, { style: s.cellSubtitle }, subtitle) : null,
            ),
            React.createElement(Text, { style: [s.cellGray, s.cQty] }, `${item.quantity || 1}`),
            React.createElement(Text, { style: [s.cellGray, s.cPUHT] }, `${(item.puHT ?? item.priceHT ?? 0).toFixed(2)} €`),
            React.createElement(Text, { style: [s.cellGray, s.cRemise] }, disc > 0 ? `-${disc.toFixed(2)} €` : "—"),
            React.createElement(Text, { style: [s.cellGray, s.cTVA] }, `${taux} %`),
            React.createElement(Text, { style: [s.cellBold, s.cTTC] }, `${(item.priceTTC || 0).toFixed(2)} €`),
          );
        }),

        // ── Récap TVA ────────────────────────────────────────────────────
        isTVAApplicable ? React.createElement(View, { style: s.tvaSection },
          React.createElement(Text, { style: s.tvaLabel }, "Détail TVA"),
          React.createElement(View, { style: s.tvaRow },
            React.createElement(Text, { style: s.tvaCell }, "Taux"),
            React.createElement(Text, { style: s.tvaCell }, "Base HT"),
            React.createElement(Text, { style: s.tvaCell }, "Montant TVA"),
          ),
          ...tvaRecap.map((t, i) =>
            React.createElement(View, { key: String(i), style: s.tvaRow },
              React.createElement(Text, { style: s.tvaCellVal }, `${t.tva} %`),
              React.createElement(Text, { style: s.tvaCellVal }, `${t.base.toFixed(2)} €`),
              React.createElement(Text, { style: s.tvaCellVal }, `${t.montant.toFixed(2)} €`),
            )
          ),
        ) : null,

        // ── Totaux ───────────────────────────────────────────────────────
        React.createElement(View, { style: s.totalsBox },
          remise > 0 ? React.createElement(View, { style: s.totalRow },
            React.createElement(Text, { style: s.totLbl }, "Remise"),
            React.createElement(Text, { style: s.totVal }, `-${remise.toFixed(2)} €`),
          ) : null,
          React.createElement(View, { style: s.totalRow },
            React.createElement(Text, { style: s.totLbl }, "Total HT"),
            React.createElement(Text, { style: s.totVal }, `${(totalHT || 0).toFixed(2)} €`),
          ),
          React.createElement(View, { style: s.totalRow },
            React.createElement(Text, { style: s.totLbl }, `TVA${tvaRecap.length === 1 ? ` (${tvaRecap[0].tva} %)` : ""}`),
            React.createElement(Text, { style: s.totVal }, `${(totalTVA || 0).toFixed(2)} €`),
          ),
          React.createElement(View, { style: { ...s.totalRow, borderTopWidth: 1, borderTopColor: "#e5e7eb", paddingTop: 4, marginTop: 2 } },
            React.createElement(Text, { style: s.totTTCLbl }, "Total TTC"),
            React.createElement(Text, { style: s.totTTCVal }, `${(totalTTC || 0).toFixed(2)} €`),
          ),
        ),

        lignes.totalLignesOrigine !== null
          ? React.createElement(Text, { style: s.mentionTVA },
              `Montants des lignes répartis au prorata du montant de ce document (prestations au total : ${lignes.totalLignesOrigine.toFixed(2)} €, réglées en plusieurs fois).`)
          : null,

        // ── Non applicable TVA ───────────────────────────────────────────
        !isTVAApplicable
          ? React.createElement(Text, { style: s.mentionTVA }, "TVA non applicable en vertu de l'article 293B du CGI.")
          : null,

        // ── Devis : bon pour accord, à la place du statut de paiement ────
        estDevis
          ? React.createElement(View, { style: [s.payBox, { borderColor: "#d1d5db" }] },
              React.createElement(Text, { style: [s.payTitle, { color: BLUE }] }, "Bon pour accord"),
              React.createElement(Text, { style: s.payDetail },
                `${validUntil ? `Devis valable jusqu'au ${validUntil}. ` : ""}Pour l'accepter, retournez-le daté et signé, précédé de la mention « Bon pour accord », ou répondez depuis l'email reçu.`),
              React.createElement(Text, { style: [s.payDetail, { marginTop: 10 }] }, "Date :                                        Signature :"),
              React.createElement(View, { style: { height: 50 } }),
            )
          : null,

        // ── Statut paiement ──────────────────────────────────────────────
        estDevis ? null : React.createElement(View, { style: [s.payBox, isPaid ? s.payPaid : s.payUnpaid] },
          React.createElement(Text, { style: [s.payTitle, { color: isPaid ? GREEN : ORANGE }] },
            isPaid ? "✓ Facture réglée" : echeancier ? "⏳ Règlement par prélèvement SEPA" : "⏳ En attente de règlement"),
          !isPaid && paidAmount > 0
            ? React.createElement(Text, { style: s.payDetail }, `Acompte versé : ${paidAmount.toFixed(2)} € · Reste dû : ${resteDu.toFixed(2)} €`)
            : null,
          // Toujours afficher les règlements déjà encaissés, même si la
          // facture reste partiellement due.
          affichageReglements.titre
            ? React.createElement(Text, { style: s.payDetail }, affichageReglements.titre)
            : null,
          ...affichageReglements.lignes.map((ligne, idx) =>
            React.createElement(Text, { key: `reglement-${idx}`, style: s.payDetail }, ligne)
          ),
          echeancier
            ? React.createElement(Text, { style: s.payDetail },
                `Prélèvements à venir (${echeancier.montantPrevu.toFixed(2)} €) :\n${echeancier.lignes.join("\n")}\nRien à régler de votre côté pour ce montant.`)
            : null,
          !isPaid && resteAVirer > 0 && CLUB.iban
            ? React.createElement(Text, { style: s.payDetail },
                `${echeancier ? `Reste à régler hors prélèvements : ${resteAVirer.toFixed(2)} €, par virement` : "Solde à régler par virement"} :\nIBAN : ${CLUB.iban}\nBIC : ${CLUB.bic || ""}`)
            : null,
          // QR SEPA : permet de scanner avec l'app bancaire pour pré-remplir
          // un virement (montant + IBAN + BIC + libellé). Norme EPC069-12.
          qrSEPADataUrl
            ? React.createElement(View, { style: s.qrRow },
                React.createElement(Image, { src: qrSEPADataUrl, style: s.qrImg }),
                React.createElement(View, { style: { flex: 1 } },
                  React.createElement(Text, { style: s.qrTitle }, "📱 Payer le solde par scan"),
                  React.createElement(Text, { style: s.qrText },
                    "Scannez ce QR Code depuis votre app bancaire pour ouvrir le formulaire de virement pré-rempli avec le bon montant et libellé. Compatible avec ING, Boursorama, Revolut, BNP Pro et la plupart des banques européennes."),
                ),
              )
            : null,
        ),

        // ── Mentions obligatoires de paiement (lib/mentions-facture) ─────
        estDevis ? null : React.createElement(Text, { style: s.mentionTVA }, mentionsPaiementTexte()),

        // ── Tampon PAYÉ (uniquement si la facture est réglée) ────────────
        isPaid
          ? React.createElement(View, { style: s.stampBox, fixed: true },
              React.createElement(Text, { style: s.stampTxt }, "PAYÉ"))
          : null,

        // ── Pied de page ─────────────────────────────────────────────────
        React.createElement(Text, { style: s.footer },
          `${CLUB.nom} · ${CLUB.legalName} · SIRET ${CLUB.siret}` +
          (CLUB.tvaIntra ? ` · TVA ${CLUB.tvaIntra}` : "") +
          ` · ${CLUB.email}` +
          (CLUB.website ? ` · ${CLUB.website}` : ""),
        ),
      )
    );

    const buffer = await renderToBuffer(doc);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${nomFichier}-${invoiceNumber}.pdf"`,
        "Content-Length": buffer.length.toString(),
      },
    });
  } catch (error: any) {
    console.error("invoice-pdf error:", error);
    // Message réel plutôt que « Erreur interne » : ces routes sont réservées à
    // l'administration, et sans le motif une facture qui refuse de sortir est
    // indiagnosticable depuis l'écran — il faut aller lire les logs Vercel.
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: `Facture PDF — ${message}` }, { status: 500 });
  }
}

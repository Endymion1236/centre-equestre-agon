/**
 * GET /api/admin/produits-constates-avance?date=AAAA-MM-JJ — ventes de
 * l'exercice (émises au plus tard à cette date) dont une part rémunère des
 * prestations postérieures : l'état des produits constatés d'avance pour la
 * clôture (lib/produits-constates-avance, pur, testé).
 *
 * Mêmes ventes que le FEC : commande non annulée, numérotée ou ayant reçu de
 * l'argent (facturesDuMois), datée à son émission en heure de Paris ; lignes
 * ramenées au total de la facture (lignesAuTotal). Lecture seule. Admin.
 */
import { NextRequest, NextResponse } from "next/server";
import { verifyAuth } from "@/lib/api-auth";
import { adminDb } from "@/lib/firebase-admin";
import { messageErreur } from "@/lib/message-erreur";
import { lignesAuTotal } from "@/lib/lignes-facture";
import { dateFactureSecondes, estFactureNumerotee } from "@/lib/envoi-comptable-utils";
import { estCommandeInscriptionAnnuelle } from "@/lib/inscription-annuelle-paiement";
import { calculerPca, type CommandePca, type CartePca } from "@/lib/produits-constates-avance";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const jourParis = (secondes?: number) => (secondes ? new Date(secondes * 1000).toLocaleString("sv-SE", { timeZone: "Europe/Paris" }).slice(0, 10) : "");
const secondes = (v: any): number | undefined => (typeof v?.seconds === "number" ? v.seconds : typeof v?._seconds === "number" ? v._seconds : undefined);

/** Saison d'un forfait (année de la rentrée) d'après une date AAAA-MM-JJ : juillet → décembre = l'année, janvier → juin = l'année d'avant. */
const saisonDeLaDate = (d: string) => (Number(d.slice(5, 7)) >= 7 ? Number(d.slice(0, 4)) : Number(d.slice(0, 4)) - 1);

export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const dateCloture = String(req.nextUrl.searchParams.get("date") || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateCloture)) return NextResponse.json({ error: "Date invalide (AAAA-MM-JJ)" }, { status: 400 });
  try {
    const [paySnap, forfaitsSnap] = await Promise.all([
      adminDb.collection("payments").get(),
      adminDb.collection("forfaits").select("familyId", "childId", "seasonStartYear", "createdAt").get(),
    ]);
    const forfaits = forfaitsSnap.docs.map((d) => d.data() as any);

    const commandes: CommandePca[] = [];
    const creneauIds = new Set<string>(), cardIds = new Set<string>();
    let saisonsDeduites = 0;
    for (const d of paySnap.docs) {
      const p = { id: d.id, ...(d.data() as any) };
      if (p.status === "cancelled") continue;
      if (!estFactureNumerotee(p) && ["pending", "draft"].includes(p.status)) continue;
      const dateEmission = jourParis(dateFactureSecondes(p));
      if (!dateEmission || dateEmission > dateCloture) continue;
      const lignes = lignesAuTotal(p).map((l: any) => ({
        activityTitle: l.activityTitle, priceHT: Number(l.priceHT) || 0, priceTTC: Number(l.priceTTC) || 0,
        creneauId: l.creneauId || null, creneauIds: Array.isArray(l.creneauIds) ? l.creneauIds : null,
        stageDates: Array.isArray(l.stageDates) ? l.stageDates : null, date: typeof l.date === "string" ? l.date : null, cardId: l.cardId || p.cardId || null,
      }));
      for (const l of lignes) {
        if (l.cardId) cardIds.add(l.cardId);
        if (!l.stageDates?.length) { if (l.creneauId) creneauIds.add(l.creneauId); (l.creneauIds || []).forEach((id: string) => creneauIds.add(id)); }
      }
      const forfait = estCommandeInscriptionAnnuelle(p);
      let saisonForfait: number | null = null;
      if (forfait) {
        // Le forfait créé avec la commande (même famille et cavalier, à 3 jours près) donne la saison.
        const enfants = new Set((p.items || []).map((i: any) => i.childId).filter(Boolean));
        const t = dateFactureSecondes(p) || 0;
        const lie = forfaits.find((f) => f.familyId === p.familyId && enfants.has(f.childId) && Math.abs((secondes(f.createdAt) || 0) - (secondes(p.date) || t)) <= 3 * 86400);
        if (lie?.seasonStartYear) saisonForfait = Number(lie.seasonStartYear);
        else {
          const premiere = lignes.map((l) => l.date).filter(Boolean).sort()[0];
          saisonForfait = saisonDeLaDate(premiere || dateEmission);
          saisonsDeduites++;
        }
      }
      commandes.push({ id: p.id, famille: p.familyName || "", facture: p.invoiceNumber || null, dateEmission, lignes, forfait, saisonForfait });
    }

    const datesCreneaux: Record<string, string> = {};
    const ids = [...creneauIds];
    for (let i = 0; i < ids.length; i += 300) {
      const docs = await adminDb.getAll(...ids.slice(i, i + 300).map((id) => adminDb.collection("creneaux").doc(id)));
      docs.forEach((s) => { if (s.exists && typeof s.data()?.date === "string") datesCreneaux[s.id] = String(s.data()!.date).slice(0, 10); });
    }
    const cartes: Record<string, CartePca> = {};
    const cids = [...cardIds];
    for (let i = 0; i < cids.length; i += 300) {
      const docs = await adminDb.getAll(...cids.slice(i, i + 300).map((id) => adminDb.collection("cartes").doc(id)));
      docs.forEach((s) => { if (s.exists) { const c = s.data() as any; cartes[s.id] = { totalSessions: Number(c.totalSessions) || 0, history: Array.isArray(c.history) ? c.history : [] }; } });
    }

    const etat = calculerPca({ dateCloture, commandes, datesCreneaux, cartes });
    return NextResponse.json({ ...etat, saisonsDeduites, nonDatees: etat.nonDatees.length },
      { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return NextResponse.json({ error: messageErreur(e) }, { status: 500 });
  }
}

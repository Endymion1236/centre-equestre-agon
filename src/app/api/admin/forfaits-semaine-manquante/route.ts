import { NextRequest, NextResponse } from "next/server";
import { verifyAuth } from "@/lib/api-auth";
import { adminDb } from "@/lib/firebase-admin";
import {
  JOURS_DE_REFERENCE, ajouterJours, lundiDe, planRemiseForfaits, resumePlan,
  type CreneauSemaine, type ForfaitSemaine, type PlanCours,
} from "@/lib/forfaits-semaine-manquante";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Remettre les cavaliers au forfait sur une semaine de cours ajoutée après coup
 * (demande du 27/12/2026 : première semaine de janvier oubliée à la génération).
 *
 * Les cours de la semaine doivent déjà exister (Planning → « Dupliquer »). La
 * route recopie, cours par cours, les inscrits AU FORFAIT des semaines
 * suivantes. Règles : `lib/forfaits-semaine-manquante.ts` (pur, testé).
 *
 * Ce que la route écrit : `enrolled` et `enrolledCount` des créneaux de la
 * semaine, rien d'autre. Ni commande, ni encaissement, ni fiche forfait, ni
 * email, ni notification.
 *
 * GET  ?semaine=AAAA-MM-JJ            → aperçu (aucune écriture)
 * POST { semaine, confirm: "REMETTRE" } → inscriptions
 *
 * Idempotente : un cavalier déjà sur le cours n'est jamais ajouté deux fois.
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function lirePlan(semaine: string): Promise<{ lundi: string; dimanche: string; plans: PlanCours[] }> {
  const lundi = lundiDe(semaine);
  const dimanche = ajouterJours(lundi, 6);
  const finReference = ajouterJours(dimanche, JOURS_DE_REFERENCE);

  const [creneauxSnap, forfaitsSnap] = await Promise.all([
    adminDb.collection("creneaux").where("date", ">=", lundi).where("date", "<=", finReference).get(),
    adminDb.collection("forfaits").get(),
  ]);
  const creneaux: CreneauSemaine[] = creneauxSnap.docs.map((d) => ({ ...(d.data() as any), id: d.id }));
  const forfaits: ForfaitSemaine[] = forfaitsSnap.docs.map((d) => ({ ...(d.data() as any), id: d.id }));

  const deLaSemaine = creneaux.filter((c) => c.date >= lundi && c.date <= dimanche);
  const plans = planRemiseForfaits({
    cible: deLaSemaine,
    semaine: deLaSemaine,
    reference: creneaux.filter((c) => c.date > dimanche),
    forfaits,
  });
  return { lundi, dimanche, plans };
}

export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const semaine = req.nextUrl.searchParams.get("semaine") || "";
  if (!DATE.test(semaine)) {
    return NextResponse.json({ error: "Choisissez un jour de la semaine à compléter." }, { status: 400 });
  }
  const { lundi, dimanche, plans } = await lirePlan(semaine);
  return NextResponse.json({ lundi, dimanche, resume: resumePlan(plans), cours: plans });
}

export async function POST(req: NextRequest) {
  const auth = await verifyAuth(req, { adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const { semaine, confirm } = await req.json().catch(() => ({} as any));
  // Pas de `refuserMutationMaintenancePendantPilote()` ici : décision de Nicolas
  // du 27/12/2026. Posé d'abord par imitation des autres outils en masse, le gel
  // du dossier pilote (ASSISTANT_BUREAU_MAINTENANCE_REEL) bloquait la remise des
  // forfaits de la rentrée de janvier. Cet outil seul en est sorti ; les autres
  // opérations de maintenance restent gelées. Conséquence acceptée : le cavalier
  // du dossier pilote, s'il est au forfait, est remis sur ses cours comme les autres.
  if (typeof semaine !== "string" || !DATE.test(semaine)) {
    return NextResponse.json({ error: "Choisissez un jour de la semaine à compléter." }, { status: 400 });
  }
  if (confirm !== "REMETTRE") {
    return NextResponse.json({ error: "Confirmation manquante." }, { status: 400 });
  }

  const { lundi, dimanche, plans } = await lirePlan(semaine);
  const enrolledAt = new Date().toISOString();
  const par = auth.email || auth.uid || "";
  let inscriptions = 0;
  const cavaliers = new Set<string>();
  const echecs: { cours: string; raison: string }[] = [];

  for (const plan of plans) {
    if (plan.aInscrire.length === 0) continue;
    const ref = adminDb.collection("creneaux").doc(plan.creneauId);
    try {
      // Transaction par cours : l'aperçu a pu vieillir (quelqu'un inscrit un
      // cavalier pendant ce temps), on repart de l'état du créneau à l'instant.
      const poses = await adminDb.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const data = snap.data() as any;
        if (!snap.exists || !data) throw new Error("créneau disparu");
        if (data.status === "closed") throw new Error("séance clôturée entre-temps");
        const enrolled: any[] = Array.isArray(data.enrolled) ? data.enrolled : [];
        const capacite = Number(data.maxPlaces) > 0 ? Number(data.maxPlaces) : 99;
        const ajouts: any[] = [];
        for (const e of plan.aInscrire) {
          if (enrolled.some((x) => x?.childId === e.childId)) continue;
          if (enrolled.length + ajouts.length >= capacite) break;
          // `remiseSemaine` : trace de l'origine, pour retrouver ces inscriptions.
          ajouts.push({ ...e, enrolledAt, remiseSemaine: lundi, remisePar: par });
        }
        if (ajouts.length > 0) {
          const suite = [...enrolled, ...ajouts];
          tx.update(ref, { enrolled: suite, enrolledCount: suite.length });
        }
        return ajouts;
      });
      inscriptions += poses.length;
      for (const e of poses) cavaliers.add(e.childId);
    } catch (e: any) {
      console.error("[forfaits-semaine-manquante] échec", plan.creneauId, e?.message);
      echecs.push({ cours: `${plan.activityTitle} · ${plan.date} · ${plan.startTime}`, raison: e?.message || "Erreur" });
    }
  }

  return NextResponse.json({ ok: true, lundi, dimanche, inscriptions, cavaliers: cavaliers.size, echecs });
}

import { NextRequest, NextResponse } from "next/server";
import { purgerPlacesExpireesCreneau, purgerPrioriteExpireeCreneau } from "@/lib/purge-places-transaction";
import { adminDb } from "@/lib/firebase-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/cron/purger-places-tenues
 *
 * Libère les places tenues pendant un paiement qui n'a jamais abouti.
 *
 * Au clic sur « payer », la famille est inscrite dans le créneau avec
 * `pending: true` et une date d'expiration (`holdUntil`) : la place est
 * protégée le temps de régler. Si le paiement aboutit, la route status ou le
 * webhook CAWL retire le marqueur et l'inscription devient définitive. Sinon,
 * ce cron remet la place en circulation.
 *
 * Garde-fou : on ne purge JAMAIS une entrée dont le paiement associé a
 * finalement été encaissé. Si un `payments` de la famille couvrant ce créneau
 * porte un montant réglé, on lève simplement le marqueur au lieu de
 * désinscrire — c'est le cas où la confirmation n'a pas pu s'exécuter (webhook
 * perdu, route interrompue). Mieux vaut une place occupée à tort qu'une
 * famille qui a payé et se retrouve désinscrite.
 */
export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const maintenant = new Date().toISOString();
  const aujourdhui = maintenant.split("T")[0];
  let creneauxExamines = 0;
  let placesLiberees = 0;
  let placesConfirmees = 0;
  const details: any[] = [];

  try {
    // Seuls les créneaux à venir peuvent encore avoir une place à libérer.
    const snap = await adminDb
      .collection("creneaux")
      .where("date", ">=", aujourdhui)
      .get();

    for (const doc of snap.docs) {
      const liste = doc.get("enrolled");
      if (!Array.isArray(liste) || !liste.some(e => e?.pending && typeof e.holdUntil === "string" && e.holdUntil < maintenant)) continue;
      try {
        const r = await purgerPlacesExpireesCreneau(adminDb, doc.ref, maintenant);
        creneauxExamines += r.creneauxExamines;
        placesLiberees += r.placesLiberees;
        placesConfirmees += r.placesConfirmees;
        details.push(...r.details);
      } catch (e) {
        // Échec de lecture d'une commande : pas de mutation du créneau.
        console.error("[purge-places] créneau non modifié :", doc.id, e);
      }
    }

    let holdsLeves = 0;
    for (const doc of snap.docs) {
      if (!doc.get("waitlistHold")) continue;
      try {
        if (await purgerPrioriteExpireeCreneau(adminDb, doc.ref, maintenant)) holdsLeves++;
      } catch (e) {
        console.error("[purge-places] priorité non modifiée :", doc.id, e);
      }
    }
    if (holdsLeves > 0) console.log(`[purge-places] ${holdsLeves} hold(s) de liste d'attente levé(s)`);

    console.log(
      `[purge-places] ${creneauxExamines} créneau(x) · ${placesLiberees} place(s) libérée(s) · ${placesConfirmees} confirmée(s)`
    );
    return NextResponse.json({
      ok: true,
      creneauxExamines,
      placesLiberees,
      placesConfirmees,
      holdsLeves,
      details,
    });
  } catch (e: any) {
    console.error("[purge-places] échec:", e);
    return NextResponse.json({ error: "Erreur" }, { status: 500 });
  }
}

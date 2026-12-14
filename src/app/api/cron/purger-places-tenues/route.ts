import { NextRequest, NextResponse } from "next/server";
import { champsNiveauApresRetrait } from "@/lib/promenade-niveau";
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
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const maintenant = new Date().toISOString();
  const aujourdhui = maintenant.split("T")[0];
  let creneauxExamines = 0;
  let placesLiberees = 0;
  let placesConfirmees = 0;
  let creneauxReportes = 0;
  const details: any[] = [];

  try {
    // Seuls les créneaux à venir peuvent encore avoir une place à libérer.
    const snap = await adminDb
      .collection("creneaux")
      .where("date", ">=", aujourdhui)
      .get();

    for (const doc of snap.docs) {
      const c = doc.data() as any;
      const list: any[] = c.enrolled || [];
      const expirees = list.filter(
        (e) => !e?.occupationBureau && e?.pending && typeof e.holdUntil === "string" && e.holdUntil < maintenant
      );
      if (expirees.length === 0) continue;
      creneauxExamines++;

      // Pour chaque entrée expirée : le paiement a-t-il fini par aboutir ?
      const aPaye = new Map<string, boolean>();
      for (const e of expirees) {
        const cle = `${e.familyId}|${e.childId}`;
        if (aPaye.has(cle)) continue;
        let regle = false;
        try {
          const pays = await adminDb
            .collection("payments")
            .where("familyId", "==", e.familyId)
            .get();
          regle = pays.docs.some((p) => {
            const d = p.data() as any;
            if (!((d.paidAmount || 0) > 0)) return false;
            return (d.items || []).some((it: any) => {
              if (it?.childId !== e.childId) return false;
              const ids: string[] = Array.isArray(it.creneauIds) && it.creneauIds.length
                ? it.creneauIds
                : it.creneauId ? [it.creneauId] : [];
              return ids.includes(doc.id);
            });
          });
        } catch (err) {
          // En cas de doute, on ne touche à rien : ne jamais désinscrire
          // quelqu'un sur la foi d'une lecture qui a échoué.
          console.error("[purge-places] lecture paiements impossible", e.familyId, err);
          regle = true;
        }
        aPaye.set(cle, regle);
      }

      let liberees = 0;
      let confirmees = 0;
      const detailsCreneau: any[] = [];
      const conserves: any[] = [];
      for (const e of list) {
        const estExpiree = expirees.includes(e);
        if (!estExpiree) { conserves.push(e); continue; }
        if (aPaye.get(`${e.familyId}|${e.childId}`)) {
          // Payé malgré tout → on rend l'inscription définitive (et on lève
          // la pré-inscription éventuelle, comme confirmerPlacesTenues).
          const { pending, holdUntil, preinscription, preinscriptionMode, ...reste } = e;
          conserves.push(reste);
          confirmees++;
        } else if (e.preinscription) {
          // La famille avait repris en ligne une place que l'admin lui avait
          // pré-réservée, puis n'a pas réglé : on libère la tenue mais on
          // RESTITUE la pré-inscription, pour ne pas perdre la place retenue.
          const { pending, holdUntil, paymentMethod, ...reste } = e;
          conserves.push(reste);
          liberees++;
          detailsCreneau.push({
            creneauId: doc.id,
            date: c.date,
            activityTitle: c.activityTitle,
            childName: e.childName,
            familyName: e.familyName,
            holdUntil: e.holdUntil,
          });
        } else {
          liberees++;
          detailsCreneau.push({
            creneauId: doc.id,
            date: c.date,
            activityTitle: c.activityTitle,
            childName: e.childName,
            familyName: e.familyName,
            holdUntil: e.holdUntil,
          });
        }
      }

      // Le contrôle des paiements peut durer : ne jamais réécrire un planning
      // modifié entre-temps. Le prochain passage relira l'état à jour.
      try {
        await doc.ref.update(
          { enrolled: conserves, enrolledCount: conserves.length, ...champsNiveauApresRetrait(c, conserves) },
          { lastUpdateTime: doc.updateTime },
        );
      } catch (error) {
        if (![5, 9].includes(Number((error as {code?: unknown})?.code))) throw error;
        creneauxReportes++;
        continue;
      }
      placesLiberees += liberees;
      placesConfirmees += confirmees;
      details.push(...detailsCreneau);
    }

    // ── Nettoyage des waitlistHold (priorité 24h de liste d'attente) ──
    // Deux cas à lever : le hold EXPIRÉ (la famille n'a pas confirmé à
    // temps), et le hold ORPHELIN — son entrée de liste d'attente n'existe
    // plus ou n'est plus « notified » (reset de la base, ménage admin).
    // Un orphelin bloque une place pour tout le monde et affiche à la
    // famille une promesse fantôme (vécu après un reset pré-production).
    let holdsLeves = 0;

    for (const doc of snap.docs) {
      const h = (doc.data() as any).waitlistHold;
      if (!h) continue;
      const leve = await adminDb.runTransaction(async tx => {
        const actuel = (await tx.get(doc.ref)).get("waitlistHold");
        if (!actuel) return false;
        let lever = typeof actuel.until === "string" && actuel.until < maintenant;
        if (!lever && actuel.waitlistEntryId) {
          const w = await tx.get(adminDb.collection("waitlist").doc(String(actuel.waitlistEntryId)));
          lever = !w.exists || w.get("status") !== "notified";
        }
        if (lever) tx.update(doc.ref, { waitlistHold: null });
        return lever;
      });
      if (leve) holdsLeves++;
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
      creneauxReportes,
      holdsLeves,
      details,
    });
  } catch (e: any) {
    console.error("[purge-places] échec:", e);
    return NextResponse.json({ error: "Erreur" }, { status: 500 });
  }
}

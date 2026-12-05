import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

const projectId = "demo-club-assistant";
const fixe = () => new Date("2031-02-01T10:00:00Z");
const lectureSeule = { uid: "assistant-fictif", assistantDedie: true, email_verified: true, email: "assistant@example.test" };
const authentique = { actif: true, email: lectureSeule.email, planningLecture: true, inscriptionsStage: true };
const jour1 = "2031-02-03", jour2 = "2031-02-04";

test("inscriptions déléguées : transaction, concurrence et rejeu (Firestore local)", async (t) => {
  // Garde avant l'import de l'Admin SDK, même si ce fichier est lancé isolément.
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, projectId);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:18080");
  for (const nom of ["FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "GOOGLE_APPLICATION_CREDENTIALS"]) assert.ok(!process.env[nom]);
  const { adminDb: db } = await import("../../src/lib/firebase-admin");
  const { DEMANDES_STAGE_ASSISTANT: demandes, reserverStageAssistantAtomique: reserver } =
    await import("../../src/lib/assistant-inscription-stage");
  const grant = db.collection("assistant-acces").doc(lectureSeule.uid);
  const executer = (id: string, time = fixe) => reserver(db, lectureSeule, id, time);
  const paiementId = (id: string) => "asst_" + createHash("sha256").update(id).digest("hex");

  async function fixture(nom: string, changements: Record<string, unknown> = {}) {
    const famille = nom + "-famille", activite = nom + "-activite", groupe = nom + "-stage";
    const refs = ["jour1", "jour2"].map(n => db.collection("creneaux").doc(nom + "-" + n));
    const enfants = ["enfant-a", "enfant-b"].map((id, i) => ({ id: nom + "-" + id, firstName: i ? "Lou" : "Camille",
      lastName: "Exemple", birthDate: "2023-02-03" }));
    const doc = { activityId: activite, stageGroupId: groupe, activityType: "stage", activityTitle: "Stage fictif",
      startTime: "10:00", endTime: "12:00", maxPlaces: 2, enrolled: [], enrolledCount: 0, priceTTC: 100, price2days: 70 };
    await Promise.all([
      db.collection("families").doc(famille).set({ parentName: "Parent Exemple", parentEmail: "famille@example.test", children: enfants }),
      db.collection("activities").doc(activite).set({ ageMin: 8, ageMax: 10 }),
      refs[0].set({ ...doc, date: jour1 }), refs[1].set({ ...doc, date: jour2, ...changements }),
    ]);
    const demande = async (suffixe: string, enfant = 0, variantes: Record<string, unknown> = {}) => {
      const id = nom + "-" + suffixe;
      await db.collection(demandes).doc(id).set({
        qualification: "inscription-explicite-verifiee", familyId: famille, childId: enfants[enfant].id, stageGroupId: groupe,
        creneauIds: refs.map(r => r.id).reverse(), prixTtcCentimes: 7_000, moyen: "cheque", ...variantes,
      });
      return id;
    };
    return { refs, demande, famille, enfants, doc };
  }
  async function rienEcrit(refs: Awaited<ReturnType<typeof fixture>>["refs"], id: string) {
    for (const r of refs) assert.deepEqual((await r.get()).data()?.enrolled, []);
    assert.equal((await db.collection(demandes).doc(id).get()).get("resultat"), undefined);
    assert.equal((await db.collection("payments").doc(paiementId(id)).get()).exists, false);
  }
  try {
    await grant.set(authentique);
    await t.test("demande d’information, droit distinct et prix inchangés", async () => {
      const f = await fixture("garde");
      const question = await f.demande("question", 0, { qualification: "question" });
      assert.deepEqual(await executer(question), { ok: false, raison: "demande_non_validee" });
      await rienEcrit(f.refs, question);
      const autrePrix = await f.demande("autre-prix", 0, { prixTtcCentimes: 6900 });
      assert.deepEqual(await executer(autrePrix), { ok: false, raison: "prix_a_verifier" });
      await rienEcrit(f.refs, autrePrix);
      await grant.update({ inscriptionsStage: false });
      const sansDroit = await f.demande("sans-droit");
      assert.deepEqual(await executer(sansDroit), { ok: false, raison: "interdit" });
      await rienEcrit(f.refs, sansDroit);
      await grant.set(authentique);
    });

    await t.test("échec du dernier write : aucune place, puis exactement une commande", async () => {
      const f = await fixture("rollback");
      const id = await f.demande("reservation");
      const audit = db.collection("assistant-journal").doc(paiementId(id));
      await audit.create({ test: "provoque un conflit sur la trace" });
      await assert.rejects(() => executer(id));
      await rienEcrit(f.refs, id);
      await audit.delete();
      const obtenu = await executer(id);
      assert.equal(obtenu.ok, true);
      if (!obtenu.ok) throw new Error("Échec du rejeu");
      assert.equal(obtenu.expireLe, "2031-02-08T10:00:00.000Z");
      const p = (await db.collection("payments").doc(obtenu.paiementId).get()).data();
      assert.equal(p?.status, "pending");
      assert.equal(p?.totalTTC, 70);
      assert.deepEqual(p?.items[0].creneauIds, f.refs.map(r => r.id));
      for (const r of f.refs) {
        const c = (await r.get()).data();
        assert.equal(c?.enrolledCount, 1);
        assert.equal(c?.enrolled[0].assistantPaiementId, obtenu.paiementId);
      }
      assert.deepEqual(await executer(id), { ...obtenu, rejoue: true });
      assert.deepEqual(await executer(id, () => new Date("2031-02-09T10:00:00Z")), { ok: false, raison: "rejeu_a_verifier" });
      await db.collection(demandes).doc(id).update({ moyen: "especes" });
      assert.deepEqual(await executer(id), { ok: false, raison: "rejeu_a_verifier" });
      assert.equal((await db.collection("payments").where("familyId", "==", f.famille).get()).size, 1);
    });

    await t.test("deux demandes concurrentes du même foyer restent indépendantes", async () => {
      const f = await fixture("concurrence");
      const ida = await f.demande("a", 0, { moyen: "cb_en_ligne" });
      const idb = await f.demande("b", 1, { moyen: "cb_en_ligne" });
      const [a, b] = await Promise.all([executer(ida), executer(idb)]);
      assert.ok(a.ok && b.ok);
      assert.notEqual(a.paiementId, b.paiementId);
      assert.equal(a.expireLe, "2031-02-01T10:30:00.000Z");
      assert.equal(b.expireLe, a.expireLe);
      for (const r of f.refs) assert.equal((await r.get()).get("enrolledCount"), 2);
      assert.equal((await db.collection("payments").where("familyId", "==", f.famille).get()).size, 2);
      const doublon = await f.demande("doublon");
      assert.deepEqual(await executer(doublon), { ok: false, raison: "deja_present" });
    });

    await t.test("dernière place sur un jour : un seul succès dans la course", async () => {
      const f = await fixture("derniere-place", { maxPlaces: 1 });
      const ida = await f.demande("a", 0), idb = await f.demande("b", 1);
      const issues = await Promise.all([executer(ida), executer(idb)]);
      assert.equal(issues.filter(r => r.ok).length, 1);
      assert.equal(issues.filter(r => !r.ok && r.raison === "complet").length, 1);
      for (const r of f.refs) assert.equal((await r.get()).get("enrolledCount"), 1);
      assert.equal((await db.collection("payments").where("familyId", "==", f.famille).get()).size, 1);
    });

    await t.test("éligibilité calculée au jour du stage, texte libre transmis au gestionnaire", async () => {
      const f = await fixture("criteres", { conditionsAcces: "Validation moniteur nécessaire" });
      const id = await f.demande("reservation");
      assert.deepEqual(await executer(id), { ok: false, raison: "eligibilite" });
      await rienEcrit(f.refs, id);
      await f.refs[1].update({ conditionsAcces: "" });
      assert.equal((await executer(id)).ok, true); // 8e anniversaire le premier jour et non à la date de demande.
    });

    await t.test("une priorité sur un jour empêche toute réservation du stage", async () => {
      const f = await fixture("attente", { waitlistHold: { until: "2031-02-02T10:00:00Z", familyId: "autre", childId: "autre-enfant" } });
      const id = await f.demande("reservation");
      assert.deepEqual(await executer(id), { ok: false, raison: "priorite_attente" });
      await rienEcrit(f.refs, id);
    });

    await t.test("un chevauchement sur le second jour ne laisse pas le premier inscrit", async () => {
      const f = await fixture("horaire");
      const id = await f.demande("reservation");
      await db.collection("creneaux").doc("horaire-autre-cours").set({
        date: jour2, startTime: "11:00", endTime: "12:00", enrolled: [{ childId: f.enfants[0].id }],
      });
      assert.deepEqual(await executer(id), { ok: false, raison: "conflit" });
      await rienEcrit(f.refs, id);
    });
    await t.test("la purge conserve une place ajoutée après présélection", async () => {
      const { purgerPlacesExpireesCreneau } = await import("../../src/lib/purge-places-transaction");
      const { FieldValue } = await import("firebase-admin/firestore");
      const f = await fixture("purge-fraiche");
      const id = await f.demande("reservation", 0, { moyen: "cb_en_ligne" });
      const reservation = await executer(id);
      assert.ok(reservation.ok);
      const ref = f.refs[0];
      const ancienneListe = (await ref.get()).get("enrolled");
      assert.equal(ancienneListe.length, 1);
      const arrivee = { childId: f.enfants[1].id, familyId: f.famille, pending: false };
      await ref.update({ enrolled: FieldValue.arrayUnion(arrivee), enrolledCount: 2 });
      // Une autre commande déjà encaissée n'est pas le paiement de cette retenue.
      await db.collection("payments").doc("ancien-encaissement-fictif").set({
        familyId: f.famille, paidAmount: 10, items: [{ childId: f.enfants[0].id, creneauIds: [ref.id] }],
      });
      const r = await purgerPlacesExpireesCreneau(db, ref, "2031-02-01T10:31:00.000Z");
      assert.equal(r.placesLiberees, 1);
      assert.deepEqual((await ref.get()).get("enrolled"), [arrivee]);
    });

    await t.test("la purge protège un paiement associé et ne retire pas une nouvelle priorité", async () => {
      const { purgerPlacesExpireesCreneau, purgerPrioriteExpireeCreneau } = await import("../../src/lib/purge-places-transaction");
      const f = await fixture("purge-protege");
      const id = await f.demande("reservation", 0, { moyen: "cb_en_ligne" });
      const reservation = await executer(id);
      assert.ok(reservation.ok);
      const ref = f.refs[0];
      await db.collection("payments").doc(reservation.paiementId).update({ paidAmount: 30 });
      const r = await purgerPlacesExpireesCreneau(db, ref, "2031-02-01T10:31:00.000Z");
      assert.equal(r.placesConfirmees, 1);
      assert.equal((await ref.get()).get("enrolled")[0].pending, undefined);
      await ref.update({ waitlistHold: { until: "2031-02-01T10:00:00.000Z", familyId: "ancienne" } });
      assert.equal((await ref.get()).get("waitlistHold").familyId, "ancienne");
      const priorite = { until: "2031-02-02T10:31:00.000Z", familyId: "nouvelle" };
      await ref.update({ waitlistHold: priorite });
      assert.equal(await purgerPrioriteExpireeCreneau(db, ref, "2031-02-01T10:31:00.000Z"), false);
      assert.deepEqual((await ref.get()).get("waitlistHold"), priorite);
      assert.equal(await purgerPrioriteExpireeCreneau(db, ref, "2031-02-03T10:31:00.000Z"), true);
      assert.equal((await ref.get()).get("waitlistHold"), null);
    });
  } finally { await db.terminate(); }
});

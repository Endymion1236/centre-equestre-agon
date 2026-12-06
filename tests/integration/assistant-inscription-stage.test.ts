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
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:19099");
  for (const nom of ["FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "GOOGLE_APPLICATION_CREDENTIALS"]) assert.ok(!process.env[nom]);
  const { adminDb: db, adminAuth } = await import("../../src/lib/firebase-admin");
  const { DEMANDES_STAGE_ASSISTANT: demandes, reserverStageAssistantAtomique: reserver,
    consignerDemandeStageFamille: consigner, retirerDemandeStageFamille: retirer, proposerDevisStageFamille: devis } =
    await import("../../src/lib/assistant-inscription-stage");
  const { CGV_STAGES_VERSION } = await import("../../src/lib/cgv-clauses");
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
    const email = nom + "@example.test";
    const jours = refs.map((r, i) => ({ id: r.id, date: i ? jour2 : jour1, startTime: doc.startTime, endTime: doc.endTime }));
    const choix = { action: "demander-inscription", childId: enfants[0].id, stageGroupId: groupe, titre: doc.activityTitle,
      jours, prixTtcCentimes: 7_000, moyen: "cheque", cgvAcceptees: true, cgvVersion: CGV_STAGES_VERSION };
    await Promise.all([
      db.collection("families").doc(famille).set({ authUid: famille, parentName: "Parent Exemple", parentEmail: email, children: enfants }),
      db.collection("activities").doc(activite).set({ ageMin: 8, ageMax: 10 }),
      refs[0].set({ ...doc, date: jour1 }), refs[1].set({ ...doc, date: jour2, ...changements }),
    ]);
    const demande = async (suffixe: string, enfant = 0, variantes: Record<string, unknown> = {}) => {
      const id = nom + "-" + suffixe;
      await db.collection(demandes).doc(id).set({
        qualification: "inscription-explicite-verifiee", familyId: famille, childId: enfants[enfant].id, stageGroupId: groupe,
        creneauIds: refs.map(r => r.id).reverse(), prixTtcCentimes: 7_000, moyen: "cheque",
        source: "espace-famille-verifie-v1", titreAccepte: doc.activityTitle, joursAcceptes: jours, activiteId: activite,
        empreinteCavalier: createHash("sha256").update(JSON.stringify([enfants[enfant].firstName, enfants[enfant].lastName,
          enfants[enfant].birthDate])).digest("hex"),
        cgvVersion: CGV_STAGES_VERSION, accepteeLe: fixe().toISOString(),
        empreinteFoyer: createHash("sha256").update(email).digest("hex"), valideJusquAu: "2031-02-02T10:00:00Z",
        ...variantes,
      });
      return id;
    };
    const ajouterTroisiemeJour = async () => {
      await Promise.all([
        ...refs.map(r => r.update({ allowDayBooking: true, priceTTCDay: 35 })),
        db.collection("creneaux").doc(nom + "-jour3").set({ ...doc, date: "2031-02-05", priceTTCDay: 35, allowDayBooking: true }),
      ]);
    };
    return { refs, demande, famille, enfants, doc, choix, email, ajouterTroisiemeJour };
  }
  async function rienEcrit(refs: Awaited<ReturnType<typeof fixture>>["refs"], id: string) {
    for (const r of refs) assert.deepEqual((await r.get()).data()?.enrolled, []);
    assert.equal((await db.collection(demandes).doc(id).get()).get("resultat"), undefined);
    assert.equal((await db.collection("payments").doc(paiementId(id)).get()).exists, false);
  }
  try {
    await grant.set(authentique);
    async function jetonFamille(uid: string, email: string, emailVerified = true, claims?: Record<string, unknown>): Promise<string> {
      const password = "Demo-Demande-2031-NePasReutiliser!";
      await adminAuth.createUser({ uid, email, password, emailVerified });
      if (claims) await adminAuth.setCustomUserClaims(uid, claims);
      const réponse = await fetch("http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      });
      assert.equal(réponse.status, 200);
      const session = await réponse.json();
      return session.idToken;
    }

    await t.test("du clic explicite du foyer vérifié au reçu unique, sans réservation lors de la demande", async () => {
      const f = await fixture("foyer-demande");
      const token = await jetonFamille(f.famille, f.email);
      const autre = await fixture("foyer-autre");
      const autreToken = await jetonFamille(autre.famille, autre.email);
      const inconnu = await fixture("foyer-non-verifie");
      const tokenInconnu = await jetonFamille(inconnu.famille, inconnu.email, false);
      const consigne = (choix: unknown, jeton = token) => consigner(db, adminAuth, jeton, choix, fixe);
      assert.deepEqual(await consigne(f.choix, "faux-jeton"), { ok: false, raison: "non_autorise" });
      assert.deepEqual(await consigne(inconnu.choix, tokenInconnu), { ok: false, raison: "non_autorise" });
      assert.deepEqual(await consigne(f.choix, autreToken), { ok: false, raison: "non_autorise" });
      assert.deepEqual(await consigne({ ...f.choix, action: "question" }), { ok: false, raison: "demande_invalide" });
      assert.deepEqual(await consigne({ ...f.choix, cgvAcceptees: false }), { ok: false, raison: "demande_invalide" });
      assert.deepEqual(await consigne({ ...f.choix, cgvVersion: "ancienne" }), { ok: false, raison: "demande_invalide" });
      assert.deepEqual(await consigne({ ...f.choix, moyen: "cb_en_ligne" }), { ok: false, raison: "demande_invalide" });
      assert.deepEqual(await consigne({ ...f.choix, jours: [{ ...f.choix.jours[0], startTime: "09:00" }] }),
        { ok: false, raison: "horaires_modifies" });

      const a = await consigne({ ...f.choix, familyId: autre.famille });
      assert.ok(a.ok && !a.rejoue);
      const b = await consigne({ ...f.choix, jours: [...f.choix.jours].reverse() });
      assert.deepEqual(b, { ...a, rejoue: true });
      const ref = db.collection(demandes).doc(a.demandeId);
      assert.equal((await ref.get()).get("familyId"), f.famille);
      const endpoint = "http://127.0.0.1:18080/v1/projects/demo-club-assistant/databases/(default)/documents/" + ref.path;
      const headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
      assert.equal((await fetch(endpoint, { headers })).status, 403);
      assert.equal((await fetch(endpoint + "-nouvelle", { method: "PATCH", headers, body: JSON.stringify({
        fields: { qualification: { stringValue: "inscription-explicite-verifiee" } },
      }) })).status, 403);
      await rienEcrit(f.refs, a.demandeId);
      assert.equal(await retirer(db, adminAuth, autreToken, a.demandeId), false);
      const reservation = await executer(a.demandeId);
      assert.ok(reservation.ok);
      const commande = await db.collection("payments").doc(reservation.paiementId).get();
      assert.equal(commande.get("cgvVersion"), CGV_STAGES_VERSION);
      assert.equal(commande.get("cgvAnnulationAccepteeAt"), fixe().toISOString());
      assert.equal(await retirer(db, adminAuth, token, a.demandeId), false);
    });

    await t.test("un retrait, un horaire modifié ou une demande trop ancienne n'occupe aucune place", async () => {
      for (const cas of ["retrait", "horaire", "ancien", "foyer", "cavalier"] as const) {
        const f = await fixture("demande-" + cas), token = await jetonFamille(f.famille, f.email);
        const a = await consigner(db, adminAuth, token, f.choix, fixe);
        assert.ok(a.ok);
        if (cas === "retrait") assert.equal(await retirer(db, adminAuth, token, a.demandeId), true);
        if (cas === "horaire") await f.refs[1].update({ startTime: "10:30" });
        if (cas === "foyer") await db.collection("families").doc(f.famille).update({ status: "merged", mergedInto: "autre" });
        if (cas === "cavalier") await db.collection("families").doc(f.famille).update({
          children: [{ ...f.enfants[0], birthDate: "2023-02-02" }, f.enfants[1]],
        });
        const refus = cas === "horaire" ? "stage_invalide" : cas === "foyer" || cas === "cavalier" ? "famille_invalide" : "demande_non_validee";
        assert.deepEqual(await executer(a.demandeId, cas === "ancien" ? () => new Date("2031-02-02T10:00:00Z") : fixe),
          { ok: false, raison: refus });
        await rienEcrit(f.refs, a.demandeId);
      }
    });

    await t.test("le retrait et la prise de place se départagent dans Firestore", async () => {
      const f = await fixture("demande-course"), token = await jetonFamille(f.famille, f.email);
      const a = await consigner(db, adminAuth, token, f.choix, fixe);
      assert.ok(a.ok);
      const [retrait, reservation] = await Promise.all([
        retirer(db, adminAuth, token, a.demandeId), executer(a.demandeId),
      ]);
      assert.notEqual(retrait, reservation.ok);
      if (retrait) await rienEcrit(f.refs, a.demandeId);
      else for (const r of f.refs) assert.equal((await r.get()).get("enrolledCount"), 1);
    });

    await t.test("le devis serveur et la réservation partagent le tarif jour, le prix semaine et le garde-remise", async () => {
      const f = await fixture("devis-partiel");
      await f.ajouterTroisiemeJour();
      await Promise.all(f.refs.map(r => r.update({ price2days: 55 })));
      const token = await jetonFamille(f.famille, f.email);
      const selection = { childId: f.enfants[0].id, stageGroupId: f.choix.stageGroupId, creneauIds: f.refs.map(r => r.id) };
      const partiel = await devis(db, adminAuth, token, selection, fixe);
      assert.ok(partiel.ok);
      assert.equal(partiel.prixTtcCentimes, 7000);
      assert.equal(partiel.auPlusTard, "2031-02-03T09:00:00.000Z");
      const tous = await devis(db, adminAuth, token, { ...selection, creneauIds: [...selection.creneauIds, "devis-partiel-jour3"] }, fixe);
      assert.ok(tous.ok);
      assert.equal(tous.prixTtcCentimes, 10000);
      assert.deepEqual(await consigner(db, adminAuth, token, { ...f.choix, prixTtcCentimes: 5500 }, fixe),
        { ok: false, raison: "prix_a_verifier" });
      const d = await consigner(db, adminAuth, token, f.choix, fixe);
      assert.ok(d.ok);
      await f.refs[0].update({ priceTTCDay: 36 });
      assert.deepEqual(await executer(d.demandeId), { ok: false, raison: "prix_a_verifier" });
      await rienEcrit(f.refs, d.demandeId);
      await f.refs[0].update({ priceTTCDay: 35 });
      assert.ok((await executer(d.demandeId)).ok);
      assert.deepEqual(await devis(db, adminAuth, token, { ...selection, creneauIds: [...selection.creneauIds, "devis-partiel-jour3"] }, fixe),
        { ok: false, raison: "prix_a_verifier" });
    });

    await t.test("une réservation fermée par le club n'est ni chiffrée ni prise", async () => {
      const f = await fixture("devis-ferme");
      const token = await jetonFamille(f.famille, f.email);
      const id = await f.demande("reservation");
      const dispo = db.collection("settings").doc("reservations");
      await dispo.set({ ouvert: false });
      try {
        assert.deepEqual(await devis(db, adminAuth, token, { childId: f.enfants[0].id, stageGroupId: f.choix.stageGroupId,
          creneauIds: f.refs.map(r => r.id) }, fixe), { ok: false, raison: "reservations_fermees" });
        assert.deepEqual(await executer(id), { ok: false, raison: "reservations_fermees" });
        await rienEcrit(f.refs, id);
      } finally { await dispo.delete(); }
    });

    await t.test("même avec une ancienne retenue trop longue, pas de confirmation après le début du stage", async () => {
      const f = await fixture("heure-limite");
      const { verifierReglementStageAssistant: verifier, consignerChequePhysiqueStageAssistant: recevoir } =
        await import("../../src/lib/assistant-reglement-stage");
      const gestion = await jetonFamille("bureau-heure-limite", "bureau-heure-limite@example.test", true, { admin: true });
      const demandeId = await f.demande("reservation");
      const r = await executer(demandeId, () => new Date("2031-02-02T10:00:00Z"));
      // La demande de test reste ouverte jusqu'au 2 à 10 h ; réserver une minute avant.
      assert.deepEqual(r, { ok: false, raison: "demande_non_validee" });
      const avant = await executer(demandeId, () => new Date("2031-02-02T09:59:00Z"));
      assert.ok(avant.ok);
      assert.equal(avant.expireLe, "2031-02-03T09:00:00.000Z");

      const ancien = "2031-02-09T10:00:00.000Z";
      await db.collection(demandes).doc(demandeId).update({ "resultat.expireLe": ancien });
      for (const ref of f.refs) {
        const [place] = (await ref.get()).get("enrolled");
        await ref.update({ enrolled: [{ ...place, holdUntil: ancien }] });
      }
      const apres = () => new Date("2031-02-03T09:00:00Z");
      assert.deepEqual(await verifier(db, avant.paiementId, f.famille, 7000, apres()), { ok: false, raison: "place_expiree" });
      assert.deepEqual(await executer(demandeId, apres), { ok: false, raison: "rejeu_a_verifier" });
      const recu = await recevoir(db, adminAuth, gestion, avant.paiementId,
        { attesteReceptionPhysique: true, montantCentimes: 7000, reference: "RETARD-DEMO" }, apres);
      assert.ok(recu.ok);
      assert.equal(recu.motif, "place_expiree");
      assert.equal((await db.collection("encaissements").doc(recu.encaissementId).get()).get("montant"), 70);
      for (const ref of f.refs) assert.equal((await ref.get()).get("enrolled")[0].pending, true);
    });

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
      assert.equal(obtenu.expireLe, "2031-02-03T09:00:00.000Z");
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
      await f.ajouterTroisiemeJour();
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
      await f.ajouterTroisiemeJour();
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

    await t.test("la purge protège un paiement partiel sans confirmer et préserve une nouvelle priorité", async () => {
      const { purgerPlacesExpireesCreneau, purgerPrioriteExpireeCreneau } = await import("../../src/lib/purge-places-transaction");
      const f = await fixture("purge-protege");
      const id = await f.demande("reservation", 0, { moyen: "cb_en_ligne" });
      const reservation = await executer(id);
      assert.ok(reservation.ok);
      const ref = f.refs[0];
      await db.collection("payments").doc(reservation.paiementId).update({ paidAmount: 30 });
      const r = await purgerPlacesExpireesCreneau(db, ref, "2031-02-01T10:31:00.000Z");
      assert.equal(r.placesConfirmees, 0);
      assert.equal((await ref.get()).get("enrolled")[0].pending, true);
      await ref.update({ waitlistHold: { until: "2031-02-01T10:00:00.000Z", familyId: "ancienne" } });
      assert.equal((await ref.get()).get("waitlistHold").familyId, "ancienne");
      const priorite = { until: "2031-02-02T10:31:00.000Z", familyId: "nouvelle" };
      await ref.update({ waitlistHold: priorite });
      assert.equal(await purgerPrioriteExpireeCreneau(db, ref, "2031-02-01T10:31:00.000Z"), false);
      assert.deepEqual((await ref.get()).get("waitlistHold"), priorite);
      assert.equal(await purgerPrioriteExpireeCreneau(db, ref, "2031-02-03T10:31:00.000Z"), true);
      assert.equal((await ref.get()).get("waitlistHold"), null);
    });
    await t.test("règlement : famille, montant et chaque retenue sont vérifiés", async () => {
      const { verifierReglementStageAssistant: verifier } = await import("../../src/lib/assistant-reglement-stage");
      const f = await fixture("reglement");
      const id = await f.demande("reservation", 0, { moyen: "cb_en_ligne" });
      const reserve = await executer(id);
      assert.ok(reserve.ok);
      const { paiementId } = reserve;
      assert.deepEqual(await verifier(db, paiementId, "autre-famille", 7000, fixe()), { ok: false, raison: "commande_non_autorisee" });
      assert.deepEqual(await verifier(db, paiementId, f.famille, 6900, fixe()), { ok: false, raison: "montant_incorrect" });
      assert.deepEqual(await verifier(db, paiementId, f.famille, 7000, new Date(reserve.expireLe)), { ok: false, raison: "place_expiree" });
      assert.deepEqual(await verifier(db, paiementId, f.famille, 7000, fixe()),
        { ok: true, montantCentimes: 7000, expireLe: reserve.expireLe });
      const entree = (await f.refs[1].get()).get("enrolled")[0];
      await f.refs[1].update({ enrolled: [{ ...entree, assistantPaiementId: "autre-commande" }] });
      assert.deepEqual(await verifier(db, paiementId, f.famille, 7000, fixe()), { ok: false, raison: "places_absentes" });
    });
    await t.test("confirmation atomique et rejouable : aucun jour partiel ni recréé", async () => {
      const { confirmerReglementStageAssistant: confirmer } = await import("../../src/lib/assistant-reglement-stage");
      const f = await fixture("confirmation");
      const id = await f.demande("reservation", 0, { moyen: "cb_en_ligne" });
      const reserve = await executer(id);
      assert.ok(reserve.ok);
      const paiement = db.collection("payments").doc(reserve.paiementId);
      await paiement.update({ status: "partial", paidAmount: 30 });
      assert.deepEqual(await confirmer(db, paiement.id, fixe()), { ok: false, raison: "encaissement_non_confirme" });
      await paiement.update({ status: "paid", paidAmount: 70 });
      assert.deepEqual(await confirmer(db, paiement.id, new Date(reserve.expireLe)), { ok: false, raison: "place_expiree" });
      const liste = (await f.refs[1].get()).get("enrolled");
      await f.refs[1].update({ enrolled: [] });
      assert.deepEqual(await confirmer(db, paiement.id, fixe()), { ok: false, raison: "places_absentes" });
      assert.equal((await f.refs[0].get()).get("enrolled")[0].pending, true);
      await f.refs[1].update({ enrolled: liste });
      assert.deepEqual(await confirmer(db, paiement.id, fixe()), { ok: true, confirmees: 2, rejoue: false });
      assert.deepEqual(await confirmer(db, paiement.id, fixe()), { ok: true, confirmees: 2, rejoue: true });
      for (const r of f.refs) assert.equal((await r.get()).get("enrolled")[0].pending, undefined);
    });

    await t.test("les écritures client classiques restent autorisées, les commandes assistant sont serveur uniquement", async () => {
      const f = await fixture("regles-paiement");
      const id = await f.demande("reservation");
      const reserve = await executer(id);
      assert.ok(reserve.ok);
      const motDePasseFictif = "Demo-Reserv-2031-NePasReutiliser!";
      await adminAuth.createUser({ uid: f.famille, email: "paiement-regles@example.test", password: motDePasseFictif });
      const sess = await fetch("http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "paiement-regles@example.test", password: motDePasseFictif, returnSecureToken: true }),
      });
      assert.equal(sess.status, 200);
      const s = await sess.json();
      const documents = "http://127.0.0.1:18080/v1/projects/demo-club-assistant/databases/(default)/documents/payments/";
      const headers = { authorization: `Bearer ${s.idToken}`, "content-type": "application/json" };
      async function enregistrer(ref: string, marker?: string) {
        const response = await fetch(documents + ref, {
          method: "PATCH", headers, body: JSON.stringify({ fields: {
            familyId: { stringValue: f.famille }, status: { stringValue: "pending" }, paidAmount: { integerValue: "0" },
            ...(marker ? { source: { stringValue: marker } } : {}),
          } }),
        });
        return response.status;
      }
      assert.equal(await enregistrer("paiement-famille-fictif"), 200);
      assert.equal(await enregistrer("asst_" + "0".repeat(64)), 403);
      assert.equal(await enregistrer("paiement-non-autorise-fictif", "assistant-stage"), 403);
      assert.equal((await fetch(documents + reserve.paiementId, { headers })).status, 200);
      assert.equal((await fetch(documents + reserve.paiementId + "?updateMask.fieldPaths=stageTitle", {
        method: "PATCH", headers, body: JSON.stringify({ fields: { stageTitle: { stringValue: "Autre titre fictif" } } }),
      })).status, 403);
    });
    await t.test("chèque reçu au bureau : même écriture après interruption et clics concurrents", async () => {
      const { consignerChequePhysiqueStageAssistant: recevoir } = await import("../../src/lib/assistant-reglement-stage");
      const { verifyEncaissementHash } = await import("../../src/lib/compta-hash");
      const f = await fixture("cheque-bureau");
      const tokenFamille = await jetonFamille(f.famille, f.email);
      const tokenGestionnaire = await jetonFamille("gestionnaire-demo-cheque", "gestionnaire-demo-cheque@example.test", true, { admin: true });
      const tokenMoniteur = await jetonFamille("moniteur-demo-cheque", "moniteur-demo-cheque@example.test", true, { moniteur: true });
      const requete = { attesteReceptionPhysique: true, montantCentimes: 7000, reference: "CH-0001" };
      const a = await consigner(db, adminAuth, tokenFamille, f.choix, fixe);
      assert.ok(a.ok);
      const r = await executer(a.demandeId);
      assert.ok(r.ok);
      const p = db.collection("payments").doc(r.paiementId);
      const journal = db.collection("encaissements").where("paymentId", "==", p.id);
      const ajouter = (token = tokenGestionnaire, choix = requete) => recevoir(db, adminAuth, token, p.id, choix, fixe);
      assert.deepEqual(await ajouter(tokenFamille), { ok: false, raison: "interdit" });
      assert.deepEqual(await ajouter(tokenMoniteur), { ok: false, raison: "interdit" });
      assert.deepEqual(await ajouter(tokenGestionnaire, { ...requete, attesteReceptionPhysique: false }), { ok: false, raison: "saisie_invalide" });
      const documents = "http://127.0.0.1:18080/v1/projects/demo-club-assistant/databases/(default)/documents/";
      const ecrire = (chemin: string, token: string, fields: Record<string, unknown>) => fetch(documents + chemin, {
        method: "PATCH", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ fields }),
      });
      const lien = { paymentId: { stringValue: p.id } };
      const donneesDeclaration = { familyId: { stringValue: f.famille }, status: { stringValue: "pending_confirmation" },
        montant: { integerValue: "70" }, mode: { stringValue: "cheque" } };
      assert.equal((await ecrire("encaissements/ecriture-client-cheque-demo", tokenGestionnaire, lien)).status, 403);
      assert.equal((await ecrire("payment_declarations/declaration-client-cheque-demo", tokenFamille, {
        ...donneesDeclaration, ...lien,
      })).status, 403);
      assert.equal((await ecrire("payment_declarations/declaration-classique-cheque-demo", tokenFamille, {
        ...donneesDeclaration, paymentId: { stringValue: "commande-classique-fictive" },
      })).status, 200);
      assert.equal((await p.get()).get("paidAmount"), 0);
      assert.equal((await journal.get()).size, 0);

      const compteur = db.collection("settings").doc("invoiceCounter");
      const audit = db.collection("invoice_audit").doc(p.id);
      const n = (await compteur.get()).get("year_2031") ?? 0;
      const { preparerRangFacture } = await import("../../src/lib/invoice-number");
      const trace = db.collection("assistant-journal").doc(p.id + "_cheque");
      await trace.create({ test: "conflit volontaire sur la dernière écriture" });
      await assert.rejects(ajouter);
      assert.equal((await p.get()).get("paidAmount"), 0);
      assert.equal((await journal.get()).size, 0);
      for (const ref of f.refs) assert.equal((await ref.get()).get("enrolled")[0].pending, true);
      assert.equal((await p.get()).get("invoiceNumber"), undefined);
      assert.equal((await compteur.get()).get("year_2031") ?? 0, n);
      assert.equal((await audit.get()).exists, false);
      await trace.delete();

      const classique = () => db.runTransaction(async tx => {
        const rang = await preparerRangFacture(db, tx, "year_2031");
        rang.appliquer();
        return rang.sequence;
      });
      const [x, y, rangClassique] = await Promise.all([ajouter(), ajouter(), classique()]);
      assert.ok(x.ok && y.ok);
      assert.equal(x.decision, "confirme");
      assert.equal(y.decision, "confirme");
      assert.notEqual(x.rejoue, y.rejoue);
      assert.equal(x.encaissementId, y.encaissementId);
      assert.match(x.invoiceNumber!, /^F-2031-\d{4,}$/);
      assert.equal(x.invoiceNumber, y.invoiceNumber);
      const auditFinal = (await audit.get()).data();
      assert.equal(auditFinal?.invoiceNumber, x.invoiceNumber);
      assert.deepEqual([auditFinal?.sequence, rangClassique].sort((a, b) => a - b), [n + 1, n + 2]);
      assert.equal((await compteur.get()).get("year_2031"), n + 2);
      assert.equal((await p.get()).get("invoiceNumber"), x.invoiceNumber);
      assert.equal((await p.get()).get("assistantFacture").emissionIso, fixe().toISOString());
      assert.equal((await db.collection("invoice_audit").where("paymentId", "==", p.id).get()).size, 1);
      const lignes = await journal.get();
      assert.equal(lignes.size, 1);
      const ligne = lignes.docs[0].data();
      assert.equal(ligne.mode, "cheque");
      assert.equal(ligne.montant, 70);
      assert.equal(await verifyEncaissementHash(ligne as Parameters<typeof verifyEncaissementHash>[0], ligne.hash), true);
      assert.equal((await p.get()).get("paidAmount"), 70);
      for (const ref of f.refs) assert.equal((await ref.get()).get("enrolled")[0].pending, undefined);
      assert.deepEqual(await ajouter(tokenGestionnaire, { ...requete, montantCentimes: 6_000 }), { ok: false, raison: "recu_a_verifier" });
      assert.equal((await journal.get()).size, 1);
    });

    await t.test("chèque réel à examiner : reçu écrit une seule fois sans confirmer un seul jour", async () => {
      const { consignerChequePhysiqueStageAssistant: recevoir, traiterReglementStageAssistant: traiter } =
        await import("../../src/lib/assistant-reglement-stage");
      const token = await jetonFamille("gestionnaire-demo-revue", "gestionnaire-demo-revue@example.test", true, { admin: true });
      for (const cas of ["modifie", "expire", "partiel", "excedent"] as const) {
        const f = await fixture("cheque-" + cas);
        const id = await f.demande("reservation");
        const r = await executer(id);
        assert.ok(r.ok);
        if (cas === "modifie") await f.refs[1].update({ startTime: "10:40" });
        const horloge = cas === "expire" ? () => new Date(r.expireLe) : fixe;
        if (cas === "expire") await f.refs[1].update({ enrolled: [], enrolledCount: 0 });
        const montantCentimes = cas === "partiel" ? 3500 : cas === "excedent" ? 7500 : 7000;
        const recu = { attesteReceptionPhysique: true, montantCentimes, reference: "CHEQUE-DEMO-" + cas };
        const a = await recevoir(db, adminAuth, token, r.paiementId, recu, horloge);
        assert.ok(a.ok);
        assert.equal(a.decision, "a_verifier");
        assert.equal(a.invoiceNumber, null);
        const motif = cas === "modifie" ? "places_absentes" : cas === "expire" ? "place_expiree" : "montant_incorrect";
        assert.equal(a.motif, motif);
        const p = db.collection("payments").doc(r.paiementId);
        assert.equal((await p.get()).get("paidAmount"), montantCentimes / 100);
        assert.equal((await p.get()).get("assistantPlacesConfirmeesLe"), undefined);
        assert.equal((await p.get()).get("needsReview"), true);
        assert.equal((await p.get()).get("invoiceNumber"), undefined);
        assert.equal((await db.collection("invoice_audit").doc(p.id).get()).exists, false);
        assert.equal((await db.collection("encaissements").doc(a.encaissementId).get()).get("montant"), montantCentimes / 100);
        if (cas === "modifie") await f.refs[1].update({ startTime: "10:00" });
        assert.equal((await traiter(db, r.paiementId, horloge())).ok, false);
        assert.equal((await p.get()).get("assistantRevueMotif"), motif);
        assert.deepEqual(await recevoir(db, adminAuth, token, r.paiementId, recu, horloge), { ...a, rejoue: true });
        assert.equal((await f.refs[0].get()).get("enrolled")[0].pending, true);
        assert.equal((await f.refs[1].get()).get("enrolled")[0]?.pending, cas === "expire" ? undefined : true);
      }
    });

    await t.test("le pilote n'envoie pas de lien et ne réutilise pas une page CAWL existante", async () => {
      const { ouvrirLienPaiement, envoyerLienPaiement, COLLECTION_LIENS } = await import("../../src/lib/lien-paiement");
      const { checkoutReutilisable } = await import("../../src/lib/lien-paiement-regles");
      const f = await fixture("lien-pilote");
      const id = await f.demande("reservation");
      const reserve = await executer(id);
      assert.ok(reserve.ok);
      const token = "1".repeat(48);
      const checkout = {
        url: "https://paiement-fictif.invalid/inutilisable", checkoutId: "test-local", amount: 70, createdAt: new Date().toISOString(),
      };
      assert.equal(checkoutReutilisable(checkout, 70), true);
      await db.collection(COLLECTION_LIENS).doc("lien-fictif").set({
        token, paymentId: reserve.paiementId, status: "sent", amount: 70,
        expiresAt: new Date(Date.now() + 60_000).toISOString(), checkout,
      });
      const ouverture = await ouvrirLienPaiement(token, "http://127.0.0.1:9");
      assert.ok(!ouverture.ok && ouverture.motif === "erreur");
      const envoi = await envoyerLienPaiement({
        paymentId: reserve.paiementId, recipientEmail: "famille@example.test", amount: 70, origin: "http://127.0.0.1:9", sentBy: "demo",
      });
      assert.ok(!envoi.ok && envoi.status === 409);
      const trace = await db.collection(COLLECTION_LIENS).where("paymentId", "==", reserve.paiementId).get();
      assert.equal(trace.size, 1);
      assert.equal(trace.docs[0].get("checkout.url"), checkout.url);
    });

    await t.test("un règlement tardif reste au dossier sans recréer de place", async () => {
      const { traiterReglementStageAssistant: traiter } = await import("../../src/lib/assistant-reglement-stage");
      const f = await fixture("arrivee-tardive");
      const id = await f.demande("reservation", 0, { moyen: "cb_en_ligne" });
      const reserve = await executer(id);
      assert.ok(reserve.ok);
      const ref = db.collection("payments").doc(reserve.paiementId);
      await ref.update({ status: "paid", paidAmount: 70 });
      await f.refs[1].update({ enrolled: [], enrolledCount: 0 });
      const tard = new Date("2031-02-01T10:31:00Z");
      const resultat = { ok: false, raison: "place_expiree" };
      assert.deepEqual(await traiter(db, ref.id, tard), resultat);
      const premier = (await ref.get()).data();
      assert.equal(premier?.paidAmount, 70);
      assert.equal(premier?.needsReview, true);
      assert.equal(premier?.assistantRevueMotif, "place_expiree");
      assert.equal(premier?.assistantPlacesConfirmeesLe, undefined);
      assert.deepEqual(await traiter(db, ref.id, tard), resultat);
      const deuxieme = (await ref.get()).data();
      assert.equal(premier?.assistantRevueLe?.toMillis(), deuxieme?.assistantRevueLe?.toMillis());
      assert.equal((await f.refs[0].get()).get("enrolled")[0].pending, true);
      assert.deepEqual((await f.refs[1].get()).get("enrolled"), []);
    });
  } finally { await db.terminate(); }
});

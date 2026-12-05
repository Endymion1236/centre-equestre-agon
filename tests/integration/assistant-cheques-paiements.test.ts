import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { chromium, type Browser } from "playwright";

const project = "demo-club-assistant";
const origine = "http://127.0.0.1:18185";
const urlBureau = origine + "/admin/paiements?tab=declarations";
const urlAssistant = origine + "/api/assistant/demandes-stage";
const urlDroits = origine + "/api/admin/acces-assistant";
const urlFamille = origine + "/api/famille/assistant-demande-stage";
const urlApi = origine + "/api/admin/assistant-cheques";
const origineAuth = "http://127.0.0.1:19099";
const origineDb = "http://127.0.0.1:18080";

test("Espace famille → réservation de test → Paiements et Déclarations, sur émulateurs seulement", { timeout: 300_000 }, async () => {
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, project);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:18080");
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:19099");
  for (const nom of ["FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "GOOGLE_APPLICATION_CREDENTIALS"]) assert.ok(!process.env[nom]);
  const { adminDb: db, adminAuth: auth } = await import("../../src/lib/firebase-admin");
  const { consignerDemandeStageFamille, reserverStageAssistantAtomique } = await import("../../src/lib/assistant-inscription-stage");
  const { jourCaisseParis } = await import("../../src/lib/assistant-journal-transaction");
  const { hashCloture, verifyEncaissementHash } = await import("../../src/lib/compta-hash");
  await db.collection("assistant-journal-technique").doc("caisse").create({ actif: true, position: 0 });
  const { CGV_STAGES_VERSION } = await import("../../src/lib/cgv-clauses");

  // Test du verrou avant démarrage du site de démo.
  const { GET } = await import("../../src/app/api/admin/assistant-cheques/route");
  const { NextRequest } = await import("next/server");
  assert.notEqual(process.env.ASSISTANT_BUREAU_DEMO, "1");
  assert.equal((await GET(new NextRequest(urlApi))).status, 404);
  const { POST: demandeHorsAtelier } = await import("../../src/app/api/famille/assistant-demande-stage/route");
  assert.equal((await demandeHorsAtelier(new NextRequest(urlFamille, { method: "POST" }))).status, 404);
  const apiAssistant = await import("../../src/app/api/assistant/demandes-stage/route");
  assert.equal((await apiAssistant.GET(new NextRequest(urlAssistant))).status, 404);
  assert.equal((await apiAssistant.POST(new NextRequest(urlAssistant, { method: "POST" }))).status, 404);

  const id = "bureau-" + randomUUID();
  const password = randomUUID();
  const uidBureau = id + "-gestion", emailBureau = uidBureau + "@example.test";
  const assistant = { uid: id + "-assistant", email: id + "-assistant@example.test", email_verified: true, assistantDedie: true };
  await auth.createUser({ uid: uidBureau, email: emailBureau, password, emailVerified: true });
  await auth.setCustomUserClaims(uidBureau, { admin: true });
  await auth.createUser({ uid: assistant.uid, email: assistant.email, password, emailVerified: true });
  await auth.setCustomUserClaims(assistant.uid, { assistantDedie: true });
  await db.collection("assistant-acces").doc(assistant.uid).create({
    email: assistant.email, actif: true, planningLecture: true, inscriptionsStage: true,
  });

  async function jeton(email: string): Promise<string> {
    const rep = await fetch(origineAuth + "/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    assert.equal(rep.status, 200);
    return (await rep.json()).idToken;
  }
  async function dossier(nom: string) {
    const uid = id + "-" + nom, email = uid + "@example.test", childId = uid + "-enfant";
    const stage = uid + "-stage", activityId = uid + "-activite";
    const titre = "Stage fictif " + nom;
    const lundi = new Date();
    lundi.setUTCHours(12, 0, 0, 0);
    lundi.setUTCDate(lundi.getUTCDate() + 7 + (8 - lundi.getUTCDay()) % 7);
    const jours = [0, 1].map(i => ({
      id: uid + "-" + i, date: new Date(+lundi + i * 86400000).toISOString().slice(0, 10), startTime: "10:00", endTime: "12:00",
    }));
    const slots = jours.map(j => db.collection("creneaux").doc(j.id));
    await Promise.all([
      auth.createUser({ uid, email, password, emailVerified: true }),
      db.collection("families").doc(uid).create({ authUid: uid, parentEmail: email, parentName: "Famille fictive " + nom,
        parentFirstName: "Parent", parentLastName: "Démo", parentPhone: "0600000000",
        children: [{ id: childId, firstName: "Camille", lastName: "Démo", birthDate: "2016-01-01" }] }),
      db.collection("activities").doc(activityId).create({ type: "stage" }),
      ...slots.map((r, i) => r.create({ ...jours[i], activityId, stageGroupId: stage,
        activityType: "stage", activityTitle: titre, priceTTC: 100, price2days: 70, enrolled: [], enrolledCount: 0, maxPlaces: 2 })),
    ]);
    const token = await jeton(email);
    return { uid, email, token, slots, childId, stage, titre, jours };
  }

  const [familleConforme, familleDeplacee, familleRetrait, familleFermee] = await Promise.all([
    dossier("conforme"), dossier("deplace"), dossier("retrait"), dossier("jourclos"),
  ]);
  const { childId, stage, titre, jours } = familleDeplacee;
  const d = await consignerDemandeStageFamille(db, auth, familleDeplacee.token, { action: "demander-inscription", childId, stageGroupId: stage,
    titre, jours, prixTtcCentimes: 7000, moyen: "cheque", cgvAcceptees: true, cgvVersion: CGV_STAGES_VERSION });
  assert.ok(d.ok);
  const r = await reserverStageAssistantAtomique(db, assistant, d.demandeId);
  assert.ok(r.ok);
  const deplace = { ...familleDeplacee, paiementId: r.paiementId };
  await deplace.slots[1].update({ startTime: "10:30" });
  const f = await consignerDemandeStageFamille(db, auth, familleFermee.token, { action: "demander-inscription",
    childId: familleFermee.childId, stageGroupId: familleFermee.stage, titre: familleFermee.titre, jours: familleFermee.jours,
    prixTtcCentimes: 7000, moyen: "cheque", cgvAcceptees: true, cgvVersion: CGV_STAGES_VERSION });
  assert.ok(f.ok);
  const aFermer = await reserverStageAssistantAtomique(db, assistant, f.demandeId);
  assert.ok(aFermer.ok);
  await db.collection("assistant-acces").doc(assistant.uid).update({ inscriptionsStage: false });
  const jetonAssistant = await jeton(assistant.email);
  const enfantToken = familleConforme.token;
  const bureauToken = await jeton(emailBureau);

  const moteur = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", "18185"], {
    cwd: process.cwd(), env: { ...process.env, ASSISTANT_BUREAU_DEMO: "1", NEXT_PUBLIC_ASSISTANT_BUREAU_DEMO: "1",
      ASSISTANT_ACCESS_ENABLED: "true", NEXT_PUBLIC_ASSISTANT_ACCESS_UI_ENABLED: "true",
      NEXT_PUBLIC_FIREBASE_API_KEY: "demo-key", NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: project + ".firebaseapp.com",
      NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: project + ".appspot.com", NEXT_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", "pipe", "pipe"], detached: true,
  });
  let messages = "", navigateur: Browser | undefined;
  const capturer = (s: Buffer) => { messages = (messages + s.toString()).slice(-9000); };
  moteur.stdout.on("data", capturer);
  moteur.stderr.on("data", capturer);
  try {
    let pret = false;
    for (let i = 0; i < 80 && moteur.exitCode === null; i++) {
      if (/Ready in/.test(messages)) { pret = true; break; }
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    assert.ok(pret, "Démarrage Next local");
    assert.equal((await fetch(urlApi, { headers: { authorization: `Bearer ${enfantToken}` } })).status, 403);
    navigateur = await chromium.launch({ executablePath: process.env.ASSISTANT_DEMO_CHROMIUM || undefined, args: ["--no-sandbox"] });
    const famille = await navigateur.newPage({ viewport: { width: 430, height: 900 } });
    await famille.route("**/*", route => [origine, origineAuth, origineDb].some(o => route.request().url().startsWith(o + "/"))
      ? route.continue() : route.abort());
    await famille.goto(origine + "/espace-cavalier/reserver?filter=stage&date=" + familleConforme.jours[0].date, { timeout: 100_000 });
    await famille.getByRole("button", { name: "Continuer avec un email" }).click({ timeout: 50_000 });
    await famille.getByPlaceholder("Adresse email").fill(familleConforme.email);
    await famille.getByPlaceholder("Mot de passe").fill(password);
    await famille.getByRole("button", { name: "Se connecter", exact: true }).click();
    await famille.getByText(familleConforme.titre, { exact: true }).first().click({ timeout: 60_000 });
    await famille.getByRole("button", { name: "Camille", exact: true }).click();
    const panneau = famille.getByRole("region", { name: "Demande de stage par chèque" });
    await panneau.getByRole("button", { name: "Vérifier le tarif et les horaires" }).click();
    const demander = panneau.getByRole("button", { name: "Demander l’inscription" });
    await demander.waitFor({ timeout: 20_000 });
    assert.ok(await demander.isDisabled());
    assert.match(await panneau.innerText(), /70,00[\s\u00a0]*€/);
    assert.equal(await panneau.getByRole("listitem").count(), 2);
    assert.ok((await db.collection("assistant-demandes-stage").where("familyId", "==", familleConforme.uid).get()).empty);
    await panneau.getByRole("checkbox").check();
    await demander.click();
    await panneau.getByText(/Demande enregistrée/).waitFor();
    const demandes = await db.collection("assistant-demandes-stage").where("familyId", "==", familleConforme.uid).get();
    await famille.reload({ timeout: 100_000 });
    await famille.getByText(familleConforme.titre, { exact: true }).first().click({ timeout: 50_000 });
    await famille.getByRole("button", { name: "Camille", exact: true }).click();
    await panneau.getByRole("button", { name: "Retirer la demande" }).waitFor();
    assert.equal(demandes.size, 1);
    assert.equal(demandes.docs[0].get("moyen"), "cheque");
    for (const slot of familleConforme.slots) assert.deepEqual((await slot.get()).get("enrolled"), []);
    assert.ok((await db.collection("payments").where("familyId", "==", familleConforme.uid).get()).empty);

    const envoyer = (token: string, input: object, origin = origine) => fetch(urlFamille, {
      method: "POST", headers: { authorization: `Bearer ${token}`, origin, "content-type": "application/json" }, body: JSON.stringify(input),
    });
    const choix = { childId: familleRetrait.childId, stageGroupId: familleRetrait.stage, creneauIds: familleRetrait.jours.map(j => j.id) };
    assert.equal((await envoyer(familleRetrait.token, { action: "devis", ...choix }, "https://externe.example.test")).status, 403);
    assert.equal((await envoyer(enfantToken, { action: "devis", ...choix })).status, 403);
    assert.equal((await envoyer(bureauToken, { action: "devis", ...choix })).status, 403);
    const devisRep = await envoyer(familleRetrait.token, { action: "devis", ...choix });
    assert.equal(devisRep.status, 200);
    const devis = await devisRep.json();
    const saisie = { ...devis, ...choix, action: "demander-inscription", cgvVersion: CGV_STAGES_VERSION };
    assert.equal((await envoyer(familleRetrait.token, saisie)).status, 409);
    assert.equal((await envoyer(familleRetrait.token, { ...saisie, cgvAcceptees: true, prixTtcCentimes: 1 })).status, 409);
    const acceptee = await envoyer(familleRetrait.token, { ...saisie, cgvAcceptees: true });
    assert.equal(acceptee.status, 200);
    const retrait = { action: "retirer-demande", demandeId: (await acceptee.json()).demandeId };
    assert.equal((await envoyer(enfantToken, retrait)).status, 409);
    assert.equal((await envoyer(familleRetrait.token, retrait)).status, 200);
    assert.ok(!(await reserverStageAssistantAtomique(db, assistant, retrait.demandeId)).ok);

    const ident = { Authorization: "Bearer " + jetonAssistant };
    const plan = origine + "/api/assistant/planning?du=" + familleConforme.jours[0].date + "&au=" + familleConforme.jours[1].date;
    const demandeId = demandes.docs[0].id;
    const attribution = () => fetch(urlAssistant, { method: "POST", headers: { ...ident, origin: origine,
      "content-type": "application/json" }, body: JSON.stringify({ action: "retenir-places", demandeId }) });
    assert.equal((await fetch(plan, { headers: ident })).status, 200);
    assert.equal((await fetch(urlAssistant, { headers: ident })).status, 403);
    assert.equal((await attribution()).status, 403);
    assert.equal((await fetch(urlDroits, { method: "POST", headers: { ...ident, origin: origine, "content-type": "application/json" },
      body: JSON.stringify({ action: "droit-stages-demo", uid: assistant.uid, autoriser: true }) })).status, 403);
    const page = await navigateur.newPage({ viewport: { width: 1200, height: 900 } });
    await page.route("**/*", route => [origine, origineAuth, origineDb].some(o => route.request().url().startsWith(o + "/"))
      ? route.continue() : route.abort());
    await page.goto(origine + "/espace-moniteur", { timeout: 100_000 });
    await page.getByPlaceholder("votre.email@exemple.fr").fill(emailBureau, { timeout: 40_000 });
    await page.locator("input[type=password]").fill(password);
    await page.getByRole("button", { name: "Se connecter", exact: true }).click();
    await page.waitForURL("**/admin/dashboard", { timeout: 100_000 });

    await page.goto(origine + "/admin/parametres", { timeout: 100_000 });
    await page.getByRole("button", { name: "Accès assistant", exact: true }).click({ timeout: 60_000 });
    await page.getByRole("button", { name: "Autoriser l’attribution de places", exact: true }).click();
    const boutonRetrait = page.getByRole("button", { name: "Retirer le droit d’attribuer des places", exact: true });
    await boutonRetrait.waitFor();

    const espace = await navigateur.newPage({ viewport: { width: 850, height: 900 } });
    await espace.route("**/*", route => [origine, origineAuth, origineDb].some(o => route.request().url().startsWith(o + "/"))
      ? route.continue() : route.abort());
    await espace.goto(origine + "/espace-assistant", { timeout: 100_000 });
    await espace.getByLabel("Adresse du compte assistant").fill(assistant.email, { timeout: 40_000 });
    await espace.getByLabel("Mot de passe").fill(password);
    await espace.getByRole("button", { name: "Se connecter", exact: true }).click();
    const liste = espace.getByRole("button", { name: "Charger les demandes de stage" });
    await liste.click({ timeout: 50_000 });
    const carte = espace.getByRole("list", { name: "Demandes en attente" }).getByRole("listitem").filter({ hasText: familleConforme.titre });
    await carte.waitFor();
    assert.doesNotMatch(await carte.innerText(), /Camille|@example\.test/);
    const retenir = carte.getByRole("button", { name: "Retenir les places", exact: true });
    await boutonRetrait.click();
    await page.getByRole("button", { name: "Autoriser l’attribution de places", exact: true }).waitFor();
    // L'écran assistant affiche encore l'ancien bouton : le refus vient du serveur, pas du masquage.
    await retenir.click();
    await espace.getByRole("alert").filter({ hasText: "Attribution de places non autorisée" }).waitFor();
    assert.equal((await fetch(plan, { headers: ident })).status, 200);
    assert.ok((await db.collection("payments").where("familyId", "==", familleConforme.uid).get()).empty);

    await page.getByRole("button", { name: "Autoriser l’attribution de places", exact: true }).click();
    await boutonRetrait.waitFor();
    await liste.click();
    await retenir.click();
    await espace.getByText(/Places retenues jusqu’au/).waitFor();
    const paiement = await db.collection("payments").where("familyId", "==", familleConforme.uid).get();
    assert.equal(paiement.size, 1);
    const repetition = await attribution();
    assert.equal(repetition.status, 200);
    assert.equal((await repetition.json()).rejoue, true);
    for (const slot of familleConforme.slots) assert.equal((await slot.get()).get("enrolled")[0].pending, true);
    const conforme = { ...familleConforme, paiementId: paiement.docs[0].id };
    const paymentId = conforme.paiementId;
    const pdf = (token: string, id = paymentId) => fetch(origine + "/api/invoice-pdf", {
      method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ paymentId: id, invoiceNumber: "AV-numero-a-ignorer", date: "01/01/2000",
        documentType: "avoir", paidAmount: 0, totalTTC: 1 }),
    });
    const numeroClassique = await fetch(origine + "/api/invoice/next-number", {
      method: "POST", headers: { authorization: `Bearer ${bureauToken}`, "content-type": "application/json" },
      body: JSON.stringify({ paymentId }),
    });
    assert.equal(numeroClassique.status, 409);
    assert.equal((await pdf(enfantToken)).status, 409);
    const bonRef = db.collection("bons-cadeaux").doc(id + "-bon");
    const code = "BON-" + randomUUID().toUpperCase();
    await bonRef.create({ code, solde: 30, montant: 30, statut: "actif" });
    async function ancien(chemin: string, jeton: string, contenu: object = { paymentId }) {
      const rep = await fetch(origine + "/api/" + chemin, {
        method: "POST", headers: { authorization: `Bearer ${jeton}`, origin: origine, "content-type": "application/json" },
        body: JSON.stringify(contenu),
      });
      assert.equal(rep.status, 409);
      assert.equal((await rep.json()).code, "STAGE_ASSISTANT_BUREAU");
    }
    await Promise.all([
      ancien("bon-cadeau/appliquer", enfantToken, { paymentId, code }),
      ancien("annuler-reservation", enfantToken),
      ancien("admin/recaler-commande", bureauToken),
      ancien("admin/stage-acompte-recu", bureauToken, { paymentId, montant: 30, mode: "cheque" }),
    ]);
    assert.equal((await bonRef.get()).get("solde"), 30);
    assert.ok((await db.collection("encaissements").where("paymentId", "==", paymentId).get()).empty);
    assert.equal((await paiement.docs[0].ref.get()).get("status"), "pending");
    const fictifExpire = db.collection("payments").doc("asst_" + "e".repeat(64));
    await fictifExpire.create({ ...paiement.docs[0].data(), orderId: id + "-expire",
      items: [{ activityTitle: "Ancien stage fictif expiré", priceTTC: 70 }],
      assistantRetenueJusquAu: new Date(Date.now() - 3_600_000).toISOString() });
    const vue = () => famille.getByRole("region", { name: "Réservations de stage par chèque" });
    await famille.goto(origine + "/espace-cavalier/factures", { timeout: 100_000 });
    await vue().getByText("Places retenues, chèque intégral attendu").waitFor({ timeout: 60_000 });
    await vue().getByText("Délai dépassé, inscription non confirmée").waitFor();
    assert.match(await vue().innerText(), /heure de Paris/);
    assert.equal(await vue().getByRole("button", { name: /CB|Bon cadeau|Déclarer|Annuler/ }).count(), 0);
    await ancien("annuler-reservation", enfantToken, { paymentId: fictifExpire.id });
    await fictifExpire.delete();
    await espace.close();
    await boutonRetrait.click();
    await page.getByRole("button", { name: "Autoriser l’attribution de places", exact: true }).waitFor();
    assert.equal((await attribution()).status, 403);
    assert.equal((await db.collection("assistant-journal").where("cible", "==", assistant.uid).get()).size, 4);
    const avant = await fetch(urlApi, { headers: { authorization: `Bearer ${bureauToken}` } });
    assert.equal(avant.status, 200);
    const commandes = (await avant.json()).commandes.filter((c: any) => [conforme.paiementId, deplace.paiementId].includes(c.id));
    assert.equal(commandes.length, 2);
    for (const c of commandes) {
      assert.equal(c.montantAttendu, 70);
      assert.ok(Number.isFinite(Date.parse(c.dateLimite)));
    }
    const post = (body: Record<string, unknown>, origin = origine) => fetch(urlApi, { method: "POST",
      headers: { authorization: `Bearer ${bureauToken}`, origin, "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.equal((await post({ paiementId: conforme.paiementId }, "https://externe.example.test")).status, 403);

    const caisse = (input: object, token = bureauToken) => fetch(origine + "/api/admin/assistant-caisse", {
      method: "POST", headers: { authorization: `Bearer ${token}`, origin: origine, "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    const saisieCaisse = { action: "ecrire", data: { montant: 15, mode: "especes", activityTitle: "Caisse fictive" } };
    assert.equal((await caisse(saisieCaisse, enfantToken)).status, 403);
    const jour = jourCaisseParis(new Date());
    const essaiCloture = (idsVus: string[]) => caisse({ action: "clore", jour, idsVus });
    const interditDirect = await fetch("http://127.0.0.1:18080/v1/projects/demo-club-assistant/databases/(default)/documents/encaissements/demo-direct", {
      method: "PATCH", headers: { authorization: `Bearer ${bureauToken}`, "content-type": "application/json" },
      body: JSON.stringify({ fields: { montant: { integerValue: "15" }, mode: { stringValue: "especes" } } }),
    });
    assert.equal(interditDirect.status, 403);
    await page.goto(urlBureau, { timeout: 100_000 });
    await page.getByRole("heading", { name: "Chèques des stages gérés par l’assistant" }).waitFor({ timeout: 60_000 });
    for (const [famille, resultat] of [
      ["Famille fictive conforme", "Tous les jours du stage sont confirmés"],
      ["Famille fictive deplace", "Aucun jour n’a été confirmé"],
    ]) {
      const row = page.getByText(famille, { exact: true }).locator("../..");
      assert.match(await row.innerText(), /total, pas un acompte/);
      assert.match(await row.innerText(), /À recevoir avant le [\s\S]*heure de Paris/);
      await row.getByRole("button", { name: "Saisir le chèque reçu" }).click();
      await page.getByLabel("Montant reçu (€)").fill("70,00");
      await page.getByLabel("Référence du chèque").fill("CHEQUE-DEMO");
      await page.getByRole("checkbox", { name: /J’atteste avoir reçu ce chèque/ }).check();
      const clic = page.getByRole("button", { name: "Enregistrer la réception" }).click();
      if (famille === "Famille fictive conforme") {
        const [classique] = await Promise.all([caisse(saisieCaisse), clic]);
        assert.equal(classique.status, 200);
        assert.equal(typeof (await classique.json()).id, "string");
      } else await clic;
      await page.getByText(resultat, { exact: false }).waitFor({ timeout: 40_000 });
    }
    await famille.reload({ timeout: 100_000 });
    await vue().getByText("Chèque reçu, inscription confirmée").waitFor({ timeout: 60_000 });
    await ancien("annuler-reservation", enfantToken);
    const facture = (await paiement.docs[0].ref.get()).get("invoiceNumber");
    assert.match(facture, /^F-\d{4}-\d{4,}$/);
    const telechargement = famille.waitForEvent("download", { timeout: 60_000 });
    await vue().getByRole("button", { name: "Télécharger la facture", exact: true }).click();
    assert.equal((await telechargement).suggestedFilename(), `facture-${facture}.pdf`);
    await famille.close();
    const doc = await pdf(enfantToken);
    assert.equal(doc.status, 200);
    assert.equal(doc.headers.get("content-disposition"), `attachment; filename="facture-${facture}.pdf"`);
    assert.equal(Buffer.from(await doc.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");
    assert.equal((await pdf(familleRetrait.token)).status, 404);
    assert.equal((await pdf(familleDeplacee.token, deplace.paiementId)).status, 409);
    assert.equal((await db.collection("invoice_audit").where("paymentId", "==", paymentId).get()).size, 1);
    const reprise = await post({ paiementId: conforme.paiementId, montantCentimes: 7000, reference: "CHEQUE-DEMO",
      attesteReceptionPhysique: true });
    assert.equal(reprise.status, 200);
    const resultatReprise = await reprise.json();
    assert.equal(resultatReprise.rejoue, true);
    assert.equal(resultatReprise.invoiceNumber, facture);
    for (const [d, pending] of [[conforme, undefined], [deplace, true]] as const) {
      assert.equal((await db.collection("encaissements").where("paymentId", "==", d.paiementId).get()).size, 1);
      for (const slot of d.slots) assert.equal((await slot.get()).get("enrolled")[0].pending, pending);
    }
    const relus = await db.collection("encaissements").orderBy("positionJournalAtelier", "asc").get();
    assert.equal(relus.size, 3);
    const ecritures = relus.docs.map(d => d.data());
    assert.deepEqual(ecritures.map(e => e.positionJournalAtelier), [1, 2, 3]);
    for (const [i, e] of ecritures.entries()) {
      assert.equal(e.previousHash, i > 0 ? ecritures[i - 1].hash : null);
      assert.equal(await verifyEncaissementHash(e as Parameters<typeof verifyEncaissementHash>[0], e.hash), true);
    }
    const idsVus = relus.docs.map(d => d.id);
    const perimee = await essaiCloture(idsVus.slice(0, -1));
    assert.equal(perimee.status, 409);
    assert.equal((await perimee.json()).raison, "apercu_modifie");
    assert.ok((await db.collection("cloturesJournalieres").get()).empty);
    await page.goto(origine + "/admin/comptabilite/cloture-journaliere", { timeout: 100_000 });
    await page.getByRole("heading", { name: "Clôture journalière" }).waitFor({ timeout: 60_000 });
    await page.getByText(/155[,.]00/).first().waitFor({ timeout: 60_000 });
    page.on("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: "Clôturer (Z0001)", exact: true }).click();
    await page.getByText(/Clôture Z0001 scellée/).first().waitFor();
    const z = (await db.collection("cloturesJournalieres").doc("atelier_" + jour).get()).data();
    assert.ok(z);
    assert.deepEqual([...z.encaissementIds].sort(), [...idsVus].sort());
    assert.deepEqual(z.totauxParMode, { cheque: 140, especes: 15 });
    assert.equal(z.totalGeneral, 155);
    assert.equal(await hashCloture({ date: jour, numero: 1, totalGeneral: 155, totauxParMode: z.totauxParMode,
      encaissementHashes: [...z.encaissementHashes] }), z.hash);
    const apres = await caisse(saisieCaisse);
    assert.equal(apres.status, 409);
    assert.equal((await apres.json()).raison, "jour_clos");
    const apresCheque = await post({ paiementId: aFermer.paiementId, montantCentimes: 7000, reference: "CHEQUE-JOUR-CLOS",
      attesteReceptionPhysique: true });
    assert.equal(apresCheque.status, 409);
    assert.equal((await apresCheque.json()).raison, "jour_clos");
    assert.equal((await db.collection("payments").doc(aFermer.paiementId).get()).get("paidAmount"), 0);
    for (const slot of familleFermee.slots) assert.equal((await slot.get()).get("enrolled")[0].pending, true);
    assert.equal((await essaiCloture(idsVus)).status, 409);
    assert.equal((await db.collection("encaissements").get()).size, 3);
  } catch (e) {
    console.error(messages);
    throw e;
  } finally {
    await navigateur?.close();
    if (moteur.exitCode === null && moteur.pid) {
      const fini = once(moteur, "exit");
      try { process.kill(-moteur.pid, "SIGTERM"); } catch { }
      await Promise.race([fini, new Promise(resolve => setTimeout(resolve, 2500))]);
    }
  }
});

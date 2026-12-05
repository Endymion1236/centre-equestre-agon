import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { chromium, type Browser } from "playwright";

const project = "demo-club-assistant";
const origine = "http://127.0.0.1:18185";
const urlBureau = origine + "/admin/paiements?tab=declarations";
const urlApi = origine + "/api/admin/assistant-cheques";
const origineAuth = "http://127.0.0.1:19099";
const origineDb = "http://127.0.0.1:18080";

test("Paiements → Déclarations, compte de bureau et chèques sur émulateurs seulement", { timeout: 240_000 }, async () => {
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, project);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:18080");
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:19099");
  for (const nom of ["FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "GOOGLE_APPLICATION_CREDENTIALS"]) assert.ok(!process.env[nom]);
  const { adminDb: db, adminAuth: auth } = await import("../../src/lib/firebase-admin");
  const { consignerDemandeStageFamille, reserverStageAssistantAtomique } = await import("../../src/lib/assistant-inscription-stage");
  const { CGV_STAGES_VERSION } = await import("../../src/lib/cgv-clauses");

  // Test du verrou avant démarrage du site de démo.
  const { GET } = await import("../../src/app/api/admin/assistant-cheques/route");
  const { NextRequest } = await import("next/server");
  assert.notEqual(process.env.ASSISTANT_BUREAU_DEMO, "1");
  assert.equal((await GET(new NextRequest(urlApi))).status, 404);

  const id = "bureau-" + randomUUID();
  const password = randomUUID();
  const uidBureau = id + "-gestion", emailBureau = uidBureau + "@example.test";
  const assistant = { uid: id + "-assistant", email: id + "-assistant@example.test", email_verified: true, assistantDedie: true };
  await auth.createUser({ uid: uidBureau, email: emailBureau, password, emailVerified: true });
  await auth.setCustomUserClaims(uidBureau, { admin: true });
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
  async function commande(nom: string) {
    const uid = id + "-" + nom, email = uid + "@example.test", childId = uid + "-enfant";
    const stage = uid + "-stage", activityId = uid + "-activite";
    const titre = "Stage fictif " + nom;
    const jours = ["2031-02-03", "2031-02-04"].map((date, i) => ({
      id: uid + "-" + i, date, startTime: "10:00", endTime: "12:00",
    }));
    const slots = jours.map(j => db.collection("creneaux").doc(j.id));
    await Promise.all([
      auth.createUser({ uid, email, password, emailVerified: true }),
      db.collection("families").doc(uid).create({ authUid: uid, parentEmail: email, parentName: "Famille fictive " + nom,
        children: [{ id: childId, firstName: "Camille", lastName: "Démo", birthDate: "2023-02-03" }] }),
      db.collection("activities").doc(activityId).create({ ageMin: 8, ageMax: 10 }),
      ...slots.map((r, i) => r.create({ ...jours[i], activityId, stageGroupId: stage,
        activityType: "stage", activityTitle: titre, priceTTC: 100, price2days: 70, enrolled: [], enrolledCount: 0, maxPlaces: 2 })),
    ]);
    const token = await jeton(email);
    const d = await consignerDemandeStageFamille(db, auth, token, { action: "demander-inscription", childId, stageGroupId: stage,
      titre, jours, prixTtcCentimes: 7000, moyen: "cheque", cgvAcceptees: true, cgvVersion: CGV_STAGES_VERSION });
    assert.ok(d.ok);
    const r = await reserverStageAssistantAtomique(db, assistant, d.demandeId);
    assert.ok(r.ok);
    return { token, paiementId: r.paiementId, slots };
  }

  const [conforme, deplace] = await Promise.all([commande("conforme"), commande("deplace")]);
  await deplace.slots[1].update({ startTime: "10:30" });
  const enfantToken = conforme.token;
  const bureauToken = await jeton(emailBureau);

  const moteur = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", "18185"], {
    cwd: process.cwd(), env: { ...process.env, ASSISTANT_BUREAU_DEMO: "1", NEXT_PUBLIC_ASSISTANT_BUREAU_DEMO: "1",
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

    navigateur = await chromium.launch({ executablePath: process.env.ASSISTANT_DEMO_CHROMIUM || undefined, args: ["--no-sandbox"] });
    const page = await navigateur.newPage({ viewport: { width: 1200, height: 900 } });
    await page.route("**/*", route => [origine, origineAuth, origineDb].some(o => route.request().url().startsWith(o + "/"))
      ? route.continue() : route.abort());
    await page.goto(origine + "/espace-moniteur", { timeout: 100_000 });
    await page.getByPlaceholder("votre.email@exemple.fr").fill(emailBureau, { timeout: 40_000 });
    await page.locator("input[type=password]").fill(password);
    await page.getByRole("button", { name: "Se connecter", exact: true }).click();
    await page.waitForURL("**/admin/dashboard", { timeout: 100_000 });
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
      await page.getByRole("button", { name: "Enregistrer la réception" }).click();
      await page.getByText(resultat, { exact: false }).waitFor({ timeout: 40_000 });
    }
    const reprise = await post({ paiementId: conforme.paiementId, montantCentimes: 7000, reference: "CHEQUE-DEMO",
      attesteReceptionPhysique: true });
    assert.equal(reprise.status, 200);
    assert.equal((await reprise.json()).rejoue, true);
    for (const [d, pending] of [[conforme, undefined], [deplace, true]] as const) {
      assert.equal((await db.collection("encaissements").where("paymentId", "==", d.paiementId).get()).size, 1);
      for (const slot of d.slots) assert.equal((await slot.get()).get("enrolled")[0].pending, pending);
    }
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

import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { chromium, type Browser } from "playwright";

const project = "demo-club-assistant", local = "http://127.0.0.1:18185";
const authLocal = "http://127.0.0.1:19099", journalLocal = "http://127.0.0.1:18080";
const endpoint = local + "/api/admin/diagnostic-reprise-caisse";
const couverture = local + "/api/admin/diagnostic-couverture-reglements?mois=2031-02";
test("diagnostic des commandes à zéro sur données fictives, sans écriture", { timeout: 240_000 }, async () => {
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, project);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:18080");
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:19099");
  for (const nom of ["FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "GOOGLE_APPLICATION_CREDENTIALS"])
    assert.ok(!process.env[nom]);
  const { NextRequest } = await import("next/server");
  const { GET } = await import("../../src/app/api/admin/diagnostic-reprise-caisse/route");
  assert.notEqual(process.env.DIAGNOSTIC_REPRISE_DEMO, "1");
  assert.equal((await GET(new NextRequest(endpoint, { headers: { host: "127.0.0.1:18185" } }))).status, 404);
  const { GET: couvertureHorsAtelier } = await import("../../src/app/api/admin/diagnostic-couverture-reglements/route");
  assert.equal((await couvertureHorsAtelier(new NextRequest(couverture, { headers: { host: "127.0.0.1:18185" } }))).status, 404);
  const { adminAuth, adminDb } = await import("../../src/lib/firebase-admin");
  const { Timestamp } = await import("firebase-admin/firestore");
  const { hashEncaissement } = await import("../../src/lib/compta-hash");
  const password = randomUUID();
  const email = async (nom: string, claims: Record<string, unknown>, verified = true) => {
    const uid = randomUUID();
    const adresse = nom + "@example.test";
    await adminAuth.createUser({ uid, email: adresse, password, emailVerified: verified });
    await adminAuth.setCustomUserClaims(uid, claims);
    const r = await fetch(authLocal + "/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: adresse, password, returnSecureToken: true }),
    });
    assert.equal(r.status, 200);
    return { adresse, jeton: (await r.json()).idToken as string };
  };
  const [admin, famille, assistant, nonVerifie] = await Promise.all([
    email("gestionnaire", { admin: true }), email("famille", {}),
    email("assistant", { admin: true, assistantDedie: true }), email("nonverifie", { admin: true }, false),
  ]);
  const dateIso = "2031-02-01T10:00:00.000Z", date = Timestamp.fromDate(new Date(dateIso));
  const donnees = { montant: 42, mode: "cb_online", dateIso, paymentId: "commande-ancienne-privee", familyName: "Famille-Fictive-Privée", ref: "REF-PRIVEE" };
  const journal = adminDb.collection("encaissements"), trace = journal.doc("id-ligne-privee");
  const hash = await hashEncaissement(donnees);
  await trace.create({ ...donnees, date, hash });
  await journal.doc("avoir-fictif").create({ montant: -1, mode: "avoir", date, paymentId: "avoir-lie-prive" });
  const nouveaux = [
    { mode: "prelevement_sepa", montant: 50, sepaEcheanceId: "echeance-privee" }, { mode: "cheque_differe", montant: 10 },
    { mode: "ancv", montant: 12 }, { mode: "pass_sport", montant: 50 },
    { mode: "remboursement_cb", montant: -14, paymentId: "remboursement-lie-prive" }, { mode: "mode_inconnu", montant: 8 },
  ];
  for (const [i, l] of nouveaux.entries()) {
    const ligne = { ...l, dateIso };
    await journal.doc("mode-fictif-" + i).create({ ...ligne, date, hash: await hashEncaissement(ligne) });
  }
  const commandes = adminDb.collection("payments");
  const dateCommande = Timestamp.fromDate(new Date("2031-01-31T23:15:00Z")); // février à Paris
  const p = { date: dateCommande, totalTTC: 100, familyName: "Famille-Fictive-Privée" };
  await commandes.doc("avoir-lie-prive").create({ ...p, status:"paid", paidAmount:42 });
  await commandes.doc("remboursement-lie-prive").create({ ...p, status:"paid", paidAmount:42 });
  await commandes.doc("commande-ancienne-privee").create({ ...p, status: "paid", paidAmount: 42 });
  await commandes.doc("commande-sans-lien-privee").create({ ...p, status: "partial", paidAmount: 62.35 });
  await commandes.doc("commande-annulee-privee").create({ ...p, status: "cancelled", paidAmount: 50 });
  await commandes.doc("commande-zero-privee").create({ ...p, status: "paid", paidAmount: 0 });
  await commandes.doc("offerte-fictive-privee").create({ ...p, status:"paid", paidAmount:0, totalTTC:0,
    paymentMode:"offert", isFree:true, freeReason:"MOTIF-PRIVE-FICTIF" });
  await commandes.doc("institution-fictive-privee").create({ ...p, status:"paid", paidAmount:0, totalTTC:0,
    paymentMode:"institutionnel", isInstitutional:true });
  await commandes.doc("commande-carte-privee").create({ ...p, status: "partial", paidAmount: 23, paymentRef: "CAWL-REF-FICTIVE-PRIVEE" });
  await journal.doc("carte-fictive").create({ montant: 23, mode: "cb_online", date, dateIso,
    ref: "CAWL-REF-FICTIVE-PRIVEE", hash: await hashEncaissement({ montant: 23, mode: "cb_online", dateIso, ref: "CAWL-REF-FICTIVE-PRIVEE" }) });
  const tracesCarte = adminDb.collection("cawl_confirmations");
  await tracesCarte.doc("verrou-fictif-prive").create({ paymentId: "commande-sans-lien-privee", source: "webhook", amountCents: 5000,
    nonProjete: "CHAMP-FICTIF-PRIVE" });
  const echeances = adminDb.collection("echeances-sepa");
  await echeances.doc("echeance-privee").create({ montant: 50, status: "preleve", paymentId: "commande-sans-lien-privee", familyName: "Famille-Fictive-Privée" });
  const empreintesMaj = async () => (await Promise.all([journal.get(), commandes.get(), echeances.get(), tracesCarte.get()])).map(snap => snap.docs.map(d =>
    [d.id, d.updateTime.seconds, d.updateTime.nanoseconds]));
  const avant = await empreintesMaj();
  const moteur = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", "18185"], {
    cwd: process.cwd(), env: { ...process.env, DIAGNOSTIC_REPRISE_DEMO: "1", NEXT_PUBLIC_DIAGNOSTIC_REPRISE_DEMO: "1",
      NEXT_PUBLIC_FIREBASE_API_KEY: "demo-key", NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: project + ".firebaseapp.com",
      NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: project + ".appspot.com", NEXT_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", "pipe", "pipe"], detached: true,
  });
  let messages = "", navigateur: Browser | undefined;
  const capturer = (s: Buffer) => { messages = (messages + s.toString()).slice(-9000); };
  moteur.stdout.on("data", capturer); moteur.stderr.on("data", capturer);
  try {
    for (let i = 0; i < 80 && moteur.exitCode === null && !/Ready in/.test(messages); i++)
      await new Promise(resolve => setTimeout(resolve, 500));
    assert.match(messages, /Ready in/);
    const lire = (token: string, url = endpoint) => fetch(url, { headers: { authorization: `Bearer ${token}` } });
    for (const x of [famille, assistant, nonVerifie]) assert.equal((await lire(x.jeton)).status, 403);
    for (const x of [famille, assistant, nonVerifie]) assert.equal((await lire(x.jeton, couverture)).status, 403);
    assert.equal((await lire(admin.jeton, couverture + "&mois=2031-01")).status, 400);
    assert.equal((await lire(admin.jeton, endpoint + "?du=2031-02-01")).status, 400);
    assert.equal((await lire(admin.jeton, local + "/api/admin/assistant-cheques")).status, 404);
    const couvertureAdmin = await lire(admin.jeton, couverture);
    assert.equal(couvertureAdmin.status, 200);
    const donneesAdmin = await couvertureAdmin.json();
    assert.deepEqual(donneesAdmin.pistesSepa, { pisteSepaUnique: 1, pisteSepaAmbigue: 0, sansPisteSepa: 4 });
    assert.deepEqual(donneesAdmin.natureSansLien, { offertes: 1, institutionnelles: 1, aVerifier: 3 });
    assert.deepEqual(donneesAdmin.pistesCarte, { commandesSansLien: 5, pisteCarte: 1, ambiguite: 0, traceSeule: 1, sansIndiceCarte: 3 });
    assert.deepEqual(await empreintesMaj(), avant);
    const executablePath = process.env.ASSISTANT_DEMO_CHROMIUM;
    const args = ["--no-sandbox", "--disable-dev-shm-usage"];
    navigateur = await chromium.launch({ executablePath, args });
    const page = await navigateur.newPage();
    await page.route("**/*", route => [local, authLocal, journalLocal].some(o => route.request().url().startsWith(o + "/"))
      ? route.continue() : route.abort());
    await page.goto(local + "/espace-moniteur", { timeout: 100_000 });
    await page.getByPlaceholder("votre.email@exemple.fr").fill(admin.adresse, { timeout: 40_000 });
    await page.locator("input[type=password]").fill(password);
    await page.getByRole("button", { name: "Se connecter", exact: true }).click();
    await page.waitForURL("**/admin/dashboard", { timeout: 90_000 });
    await page.goto(local + "/admin/comptabilite", { timeout: 90_000 });
    await page.getByRole("button", { name: "Export FEC", exact: true }).click({ timeout: 50_000 });
    const section = page.getByRole("region", { name: "Contrôle de reprise du journal" });
    const rep = page.waitForResponse(r => r.url() === endpoint);
    await section.getByRole("button", { name: "Contrôler le journal en lecture seule" }).click();
    await section.getByText(/9 écritures lues · 1 sans empreinte · 0 empreintes invalides/).waitFor();
    const rendu = await section.innerText();
    for (const libelle of ["Avoirs et bons", "Chèques différés", "Chèques-vacances à encaisser", "Pass’Sport à recevoir", "Remboursements"])
      assert.ok(rendu.includes(libelle));
    const r = await rep;
    assert.equal(r.headers()["cache-control"], "private, no-store");
    const contenu = await r.text();
    assert.doesNotMatch(contenu, /Famille-Fictive|REF-PRIVEE|id-ligne-privee/);
    assert.ok(!contenu.includes(hash));
    const bilan = JSON.parse(contenu);
    assert.equal(bilan.ouvertureAutorisee, false);
    assert.equal(bilan.nonTotalisees, 0);
    assert.equal(bilan.aClasser, 1);
    assert.deepEqual(Object.fromEntries(bilan.totaux.map((t: { nature: string; centimes: number }) => [t.nature, t.centimes])),
      { a_classer: 800, ancv_a_encaisser: 1200, argent: 11500, avoir_ou_bon: -100,
        cheque_differe: 1000, pass_sport_a_recevoir: 5000, remboursement: -1400 });
    assert.equal(bilan.totaux.reduce((s: number, t: { lignes: number }) => s + t.lignes, 0), 9);
    const comparaison = page.getByRole("region", { name: "Comparaison des commandes et du journal" });
    await comparaison.getByLabel("Mois de la commande").fill("2031-02");
    const resultatCouverture = page.waitForResponse(r => r.url() === couverture);
    await comparaison.getByRole("button", { name: "Comparer les commandes au journal" }).click();
    await comparaison.getByText(/1 avec une écriture initiale positive liée · 5 sans lien direct/).waitFor();
    await comparaison.getByText(/1 avec une piste SEPA cohérente, 0 ambiguë\(s\), 4 sans piste SEPA/).waitFor();
    await comparaison.getByText(/Parmi ces commandes sans lien : 1 offerte/).waitFor();
    await comparaison.getByText(/1 avec avoir ou bon seul, 1 avec correction ou remboursement seul/).waitFor();
    await comparaison.getByText(/Paiements en ligne : 1 référence/).waitFor();
    await comparaison.getByText(/Un lien absent ne prouve pas qu’un paiement manque/).waitFor();
    const reponseCouverture = await resultatCouverture;
    assert.equal(reponseCouverture.headers()["cache-control"], "private, no-store");
    const contenuCouverture = await reponseCouverture.text();
    assert.doesNotMatch(contenuCouverture, /Famille-Fictive|commande-ancienne-privee|commande-sans-lien-privee|id-ligne-privee|echeance-privee|CAWL-REF-FICTIVE-PRIVEE|CHAMP-FICTIF-PRIVE|verrou-fictif-prive|MOTIF-PRIVE-FICTIF|offerte-fictive-privee|institution-fictive-privee|avoir-lie-prive|remboursement-lie-prive/);
    assert.deepEqual(JSON.parse(contenuCouverture), {
      etat: "controle_disponible", autoriseProduction: false, mois: "2031-02", commandesExaminees: 8,
      liees: 1, sansLien: 5, avecLienSansLignePositiveInitiale: 2, sansDate: 0, montantNonExploitable: 3,
      montantMarquePayeSansLienCentimes: 8535,
      natureLiensSansInitiale: { avoirOuBon:1, correctionOuRemboursement:1, tresorerie:0, mixtes:0, aVerifier:0 },
      pistesSepa: { pisteSepaUnique: 1, pisteSepaAmbigue: 0, sansPisteSepa: 4 },
      natureSansLien: { offertes: 1, institutionnelles: 1, aVerifier: 3 },
      pistesCarte: { commandesSansLien: 5, pisteCarte: 1, ambiguite: 0, traceSeule: 1, sansIndiceCarte: 3 },
    });
    await comparaison.getByLabel("Mois de la commande").fill("2031-03");
    assert.equal(await comparaison.getByRole("status").count(), 0);
    assert.deepEqual(await empreintesMaj(), avant);
    assert.equal((await adminDb.collection("cloturesJournalieres").get()).size, 0);
  } catch (e) { console.error(messages); throw e; }
  finally {
    await navigateur?.close();
    if (moteur.exitCode === null && moteur.pid) {
      const fini = once(moteur, "exit");
      try { process.kill(-moteur.pid, "SIGTERM"); } catch { }
      await Promise.race([fini, new Promise(resolve => setTimeout(resolve, 2500))]);
    }
  }
});

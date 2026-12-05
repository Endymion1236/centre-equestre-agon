import assert from "node:assert/strict";
import { test } from "node:test";

const projectId = "demo-club-assistant";
const boucleLocale = /^127\.0\.0\.1:[1-9]\d{0,4}$/;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "";
const dbHost = process.env.FIRESTORE_EMULATOR_HOST ?? "";

test("compte assistant fictif : droits, projection, retrait et journal", async () => {
  // Garde avant l'import du SDK Admin : aucun identifiant ni hôte de production.
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, projectId);
  assert.match(authHost, boucleLocale);
  assert.match(dbHost, boucleLocale);
  assert.equal(process.env.FIREBASE_STORAGE_EMULATOR_HOST, "127.0.0.1:19199");
  for (const nom of ["FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "GOOGLE_APPLICATION_CREDENTIALS"]) {
    assert.ok(!process.env[nom], `Variable interdite : ${nom}`);
  }
  assert.equal(process.env.ASSISTANT_ACCESS_ENABLED, "true");

  const { NextRequest } = await import("next/server");
  const { adminAuth, adminDb } = await import("../../src/lib/firebase-admin");
  const { GET } = await import("../../src/app/api/assistant/planning/route");
  const { GET: lireDroits, POST } = await import("../../src/app/api/admin/acces-assistant/route");
  const { verifyAuth } = await import("../../src/lib/api-auth");
  const { provisionnerNouvelleIdentiteAssistant } = await import("../../src/lib/provision-assistant");

  const authStatus = await fetch(`http://${authHost}/emulator/v1/projects/${projectId}/config`);
  assert.equal(authStatus.status, 200);
  const documents = `http://${dbHost}/v1/projects/${projectId}/databases/(default)/documents`;
  const dbStatus = await fetch(`${documents}/creneaux/inexistant`, { headers: { authorization: "Bearer owner" } });
  assert.equal(dbStatus.status, 404);

  const stamp = Date.now();
  const id = (suffixe: string) => `test-${stamp}-${suffixe}`;
  const secretFictif = "Secret-Fictif-Non-Reutilisable-26!";
  async function connecter(email: string) {
    const res = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: secretFictif, returnSecureToken: true }),
    });
    assert.equal(res.status, 200);
    const { idToken } = await res.json();
    assert.equal(typeof idToken, "string");
    return idToken as string;
  }
  async function identite(suffixe: string, claims: Record<string, boolean>) {
    const uid = id(suffixe);
    const email = uid + "@example.test";
    await adminAuth.createUser({ uid, email, emailVerified: true, password: secretFictif });
    await adminAuth.setCustomUserClaims(uid, claims);
    return { uid, email, token: await connecter(email) };
  }
  const admin = await identite("gestionnaire", { admin: true });
  const ordinaire = await identite("famille", {});
  const adresseAssistant = id("assistant") + "@example.test";
  await assert.rejects(() => provisionnerNouvelleIdentiteAssistant(adminAuth, ordinaire.email), { code: "auth/email-already-exists" });
  assert.equal((await adminAuth.getUser(ordinaire.uid)).customClaims?.assistantDedie, undefined);
  assert.equal((await commande(ordinaire.token, { action: "preparer", adresse: adresseAssistant })).status, 403);
  const preparation = await commande(admin.token, { action: "preparer", adresse: adresseAssistant });
  assert.equal(preparation.status, 201);
  assert.deepEqual(await preparation.json(), { adresse: adresseAssistant });
  assert.equal((await commande(admin.token, { action: "preparer", adresse: adresseAssistant })).status, 409);
  assert.equal((await commande(admin.token, { action: "preparer", adresse: ordinaire.email })).status, 409);
  assert.equal((await commande(admin.token, { action: "verifier-identite", adresse: ordinaire.email })).status, 409);
  const identiteCreee = await commande(admin.token, { action: "verifier-identite", adresse: adresseAssistant });
  assert.deepEqual(await identiteCreee.json(), { adresse: adresseAssistant, verifie: false });
  const compte = await adminAuth.getUserByEmail(adresseAssistant);
  const nouvelAssistant = await adminAuth.getUser(compte.uid);
  assert.equal(nouvelAssistant.disabled, false);
  assert.equal(nouvelAssistant.emailVerified, false);
  assert.deepEqual(nouvelAssistant.customClaims, { assistantDedie: true });
  assert.equal((await adminDb.collection("assistant-acces").doc(compte.uid).get()).exists, false);
  await adminAuth.updateUser(compte.uid, { password: secretFictif }); // identifiants fictifs de l'émulateur
  const tokenNonVerifie = await connecter(adresseAssistant);
  const assistant = { uid: compte.uid, email: adresseAssistant, token: "" };
  const ref = adminDb.collection("creneaux").doc(id("seance"));
  const date = "2030-01-03";
  await ref.set({ date, startTime: "10:00", endTime: "11:00", activityTitle: "Essai fictif", type: "cours",
    enrolled: [{ childName: "Camille Exemple", familyId: id("famille"), contact: "prive@example.test" }],
  });

  function lecture(token?: string, inclureInscrits = false) {
    return GET(new NextRequest(`http://localhost/api/assistant/planning?du=${date}&au=${date}${inclureInscrits ? "&inclure=inscrits" : ""}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    }));
  }
  function commande(token: string, body: object) {
    return POST(new NextRequest("http://localhost/api/admin/acces-assistant", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    }));
  }
  function lireBrut(token: string) {
    return fetch(`${documents}/creneaux/${ref.id}`, { headers: { authorization: `Bearer ${token}` } });
  }

  function etatDroits(token?: string) {
    return lireDroits(new NextRequest("http://localhost/api/admin/acces-assistant", {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    }));
  }
  assert.equal((await etatDroits()).status, 401);
  assert.equal((await etatDroits(tokenNonVerifie)).status, 403);
  const initial = await etatDroits(admin.token);
  assert.equal(initial.status, 200);
  assert.equal(initial.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await initial.json(), { acces: [] });

  assert.equal((await lecture(tokenNonVerifie)).status, 403);
  assert.equal((await commande(admin.token, { action: "activer", adresse: assistant.email })).status, 409);
  await adminAuth.updateUser(assistant.uid, { emailVerified: true }); // aucun envoi : simulé dans Firebase Auth démo
  assistant.token = await connecter(assistant.email);
  assert.equal((await lecture()).status, 401);
  assert.equal((await lecture(assistant.token)).status, 403);
  assert.equal((await lireBrut(ordinaire.token)).status, 200);
  assert.equal((await lireBrut(assistant.token)).status, 403);
  assert.equal((await verifyAuth(new NextRequest("http://localhost/api/famille", {
    headers: { authorization: `Bearer ${assistant.token}` },
  }))).status, 403);
  assert.equal((await commande(assistant.token, { action: "activer", adresse: assistant.email })).status, 403);
  assert.equal((await commande(admin.token, { action: "activer", adresse: ordinaire.email })).status, 409);

  assert.equal((await commande(admin.token, { action: "activer", adresse: assistant.email })).status, 200);
  const planning = await lecture(assistant.token);
  assert.equal(planning.status, 200);
  assert.equal(planning.headers.get("cache-control"), "private, no-store");
  assert.deepEqual((await planning.json()).creneaux.find((c: { id: string }) => c.id === ref.id),
    { id: ref.id, date, debut: "10:00", fin: "11:00", titre: "Essai fictif", type: "cours" });
  assert.equal((await lecture(assistant.token, true)).status, 403);

  assert.equal((await commande(admin.token, { action: "activer", adresse: assistant.email, inscritsLecture: true })).status, 200);
  const liste = await lecture(assistant.token, true);
  assert.equal(liste.status, 200);
  assert.deepEqual((await liste.json()).creneaux.find((c: { id: string }) => c.id === ref.id).inscrits,
    [{ nom: "Camille Exemple" }]);
  assert.equal((await lireBrut(assistant.token)).status, 403);

  const adminReconnecte = await connecter(admin.email);
  const droitsRelus = await etatDroits(adminReconnecte);
  assert.equal(droitsRelus.status, 200);
  assert.deepEqual(await droitsRelus.json(), { acces: [{
    uid: assistant.uid, adresse: assistant.email, planningLecture: true, inscritsLecture: true,
  }] });
  assert.equal((await commande(adminReconnecte, { action: "revoquer", uid: assistant.uid })).status, 200);
  assert.deepEqual(await (await etatDroits(adminReconnecte)).json(), { acces: [] });
  assert.equal((await commande(adminReconnecte, { action: "revoquer", uid: assistant.uid })).status, 404);
  try {
    process.env.ASSISTANT_ACCESS_ENABLED = "false";
    assert.equal((await etatDroits(adminReconnecte)).status, 404);
  } finally {
    process.env.ASSISTANT_ACCESS_ENABLED = "true";
  }
  assert.equal((await lecture(assistant.token)).status, 403);
  assert.equal((await lecture(assistant.token, true)).status, 403);
  assert.equal((await lireBrut(assistant.token)).status, 403);
  const acteurs = await adminDb.collection("assistant-journal").where("acteur", "==", assistant.uid).get();
  const gestes = await adminDb.collection("assistant-journal").where("cible", "==", assistant.uid).get();
  assert.deepEqual(acteurs.docs.map(d => d.get("action")).sort(), ["lecture-inscrits", "lecture-planning"]);
  assert.deepEqual(gestes.docs.map(d => d.get("action")).sort(), ["activation-planning", "activation-planning", "creation-identite", "revocation"]);
  {
    const { initializeApp, deleteApp } = await import("firebase/app");
    const { getAuth, connectAuthEmulator, signInWithEmailAndPassword } = await import("firebase/auth");
    const { getStorage, connectStorageEmulator, ref: fichier, getDownloadURL, uploadString } = await import("firebase/storage");
    const apps = [admin.email, ordinaire.email, assistant.email].map((email, i) => ({
      email, app: initializeApp({ projectId, apiKey: "demo-key", storageBucket: projectId + ".appspot.com" }, "storage-pilote-" + i),
    }));
    try {
      const [staffStorage, familleStorage, assistantStorage] = await Promise.all(apps.map(async ({ email, app }) => {
        const auth = getAuth(app);
        connectAuthEmulator(auth, "http://" + authHost, { disableWarnings: true });
        await signInWithEmailAndPassword(auth, email, secretFictif);
        const storage = getStorage(app);
        connectStorageEmulator(storage, "127.0.0.1", 19199);
        return storage;
      }));
      for (const [proprietaire, storage] of [[ordinaire.uid, familleStorage], [assistant.uid, assistantStorage]] as const) {
        const chemin = "cavaliers/" + proprietaire + "/fictif.txt";
        await uploadString(fichier(staffStorage, chemin), "Observation de démonstration");
        if (proprietaire === ordinaire.uid) assert.match(await getDownloadURL(fichier(storage, chemin)), /http:\/\/127\.0\.0\.1:19199/);
        else {
          await assert.rejects(() => getDownloadURL(fichier(storage, chemin)), { code: "storage/unauthorized" });
          await assert.rejects(() => uploadString(fichier(storage, chemin), "refus attendu"), { code: "storage/unauthorized" });
        }
      }
    } finally { await Promise.all(apps.map(({ app }) => deleteApp(app))); }
  }
  await adminDb.terminate();
});

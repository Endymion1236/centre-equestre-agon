import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { chromium, type Browser } from "playwright";

const project = "demo-club-assistant", local = "http://127.0.0.1:18185";
const authLocal = "http://127.0.0.1:19099", journalLocal = "http://127.0.0.1:18080";
const endpoint = local + "/api/admin/diagnostic-clotures";

test("sept clôtures, contrôle authentifié au bureau sans fuite ni écriture", { timeout: 240_000 }, async () => {
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, project);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:18080");
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:19099");
  for (const nom of ["FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "GOOGLE_APPLICATION_CREDENTIALS"])
    assert.ok(!process.env[nom]);
  const { adminAuth, adminDb } = await import("../../src/lib/firebase-admin");
  const { Timestamp } = await import("firebase-admin/firestore");
  const { hashEncaissement, hashCloture } = await import("../../src/lib/compta-hash");
  const password = randomUUID();
  async function compte(nom: string, claims: Record<string, unknown>) {
    const uid = randomUUID(), email = nom + "@example.test";
    await adminAuth.createUser({ uid, email, password, emailVerified: true });
    await adminAuth.setCustomUserClaims(uid, claims);
    const r = await fetch(authLocal + "/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    assert.equal(r.status, 200);
    return { email, token: (await r.json()).idToken as string };
  }
  const [admin, famille, assistant] = await Promise.all([
    compte("gestion", { admin: true }), compte("famille", {}), compte("assistant", { admin: true, assistantDedie: true }),
  ]);
  const journal = adminDb.collection("encaissements"), z = adminDb.collection("cloturesJournalieres");
  let previous: string | null = null;
  const secrets: string[] = [];
  for (let i = 1; i <= 7; i++) {
    const date = `2031-02-0${i}`, dateIso = date + "T10:00:00.000Z";
    const p = { montant: 80.71, mode: "cheque", familyName:"FAMILLE-FICTIVE-CONFIDENTIELLE", ref: "REF-PERSONNELLE-" + i };
    const ts = Timestamp.fromDate(new Date(dateIso));
    const rec = "recu-id-prive-" + i;
    const hashRecu = await hashEncaissement({ ...p, dateIso });
    if (i !== 4) await journal.doc(rec).create({ ...p, date: ts, montant: i === 3 ? 81.02 : p.montant, previousHash: "preuve-journal-privee" });
    if (i === 2) await journal.doc("hors-cloture").create({ ...p, date: ts });
    const data = { date, numero: i, encaissementHashes: [hashRecu], totauxParMode: { cheque: 80.71 }, totalGeneral:80.71,
      previousClotureHash: i === 6 ? "f".repeat(64) : previous };
    const hash = await hashCloture({ ...data, encaissementHashes: [...data.encaissementHashes], previousClotureHash: data.previousClotureHash ?? undefined });
    await z.doc("cloture-id-prive-" + i).create({ ...data, encaissementIds:[rec], hash, totalGeneral: i === 5 ? 81.02 : data.totalGeneral });
    previous = hash;
    secrets.push(hash, hashRecu);
  }
  const versions = async () => (await Promise.all([journal.get(), z.get()])).map(s => s.docs.map(d => [d.id, d.updateTime.toMillis(), d.data()]));
  const avant = await versions();
  const moteur = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", "18185"], {
    cwd: process.cwd(), env: { ...process.env, NEXT_PUBLIC_DIAGNOSTIC_REPRISE_DEMO: "1", NEXT_PUBLIC_FIREBASE_API_KEY: "demo-key",
      NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: project + ".firebaseapp.com", NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: project + ".appspot.com",
      NEXT_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", "pipe", "pipe"], detached: true,
  });
  let messages = "", navigateur: Browser | undefined;
  const capture = (s: Buffer) => { messages = (messages + s.toString()).slice(-9000); };
  moteur.stdout.on("data", capture); moteur.stderr.on("data", capture);
  try {
    for (let i = 0; i < 80 && moteur.exitCode === null && !/Ready in/.test(messages); i++)
      await new Promise(resolve => setTimeout(resolve, 500));
    assert.match(messages, /Ready in/);
    const lire = (token: string, url = endpoint, method = "GET") => fetch(url, { method, headers: { authorization: `Bearer ${token}` } });
    assert.equal((await fetch(endpoint)).status, 401);
    for (const c of [famille, assistant]) assert.equal((await lire(c.token)).status, 403);
    assert.equal((await lire(admin.token, endpoint + "?du=2031-02-01")).status, 400);
    assert.equal((await lire(admin.token, endpoint, "POST")).status, 405);
    const rep = await lire(admin.token);
    assert.equal(rep.status, 200);
    assert.equal(rep.headers.get("cache-control"), "private, no-store");
    const contenu = await rep.text();
    assert.doesNotMatch(contenu, /FAMILLE-FICTIVE|PERSONNELLE|id-prive|preuve-journal|80\.71|81\.02/);
    for (const s of secrets) assert.ok(!contenu.includes(s));
    const bilan = JSON.parse(contenu);
    assert.deepEqual(Object.keys(bilan).sort(), ["cloturesLues","datesNonVerifiables","ecrituresLues","lignes"].sort());
    assert.equal(bilan.cloturesLues, 7);
    assert.equal(bilan.ecrituresLues, 7);
    assert.deepEqual(bilan.lignes.map((l: {contenu:string;sceau:string;lien:string;nonInclus:number}) =>
      [l.contenu,l.sceau,l.lien,l.nonInclus]), [
      ["coherent","coherent","coherent",0], ["coherent","coherent","coherent",1],
      ["different","coherent","coherent",0], ["non_verifiable","coherent","coherent",0],
      ["coherent","different","coherent",0], ["coherent","coherent","different",0],
      ["coherent","coherent","coherent",0],
    ]);
    assert.deepEqual(await versions(), avant);
    const path = process.env.ASSISTANT_DEMO_CHROMIUM;
    assert.ok(path);
    navigateur = await chromium.launch({ executablePath: path, args: ["--no-sandbox","--disable-dev-shm-usage"] });
    const page = await navigateur.newPage({ viewport: { width:390, height:844 } });
    await page.route("**/*", route => [local, authLocal, journalLocal].some(o => route.request().url().startsWith(o + "/"))
      ? route.continue() : route.abort());
    await page.goto(local + "/espace-moniteur", { timeout:90_000 });
    await page.getByPlaceholder("votre.email@exemple.fr").fill(admin.email, { timeout:40_000 });
    await page.locator("input[type=password]").fill(password);
    await page.getByRole("button", { name:"Se connecter", exact:true }).click();
    await page.waitForURL("**/admin/dashboard", { timeout:90_000 });
    await page.goto(local + "/admin/comptabilite", { timeout:90_000 });
    await page.getByRole("button", { name:"Export FEC", exact:true }).click({ timeout:50_000 });
    const bloc = page.getByRole("region", { name:"Contrôle des clôtures", exact:true });
    await bloc.getByRole("button", { name:"Contrôler les clôtures en lecture seule" }).click();
    await bloc.getByText("7 clôture(s) · 7 écriture(s). Aucune modification.", { exact:true }).waitFor();
    assert.equal(await bloc.locator("li").count(), 7);
    assert.equal(await bloc.getByText("Écart à examiner",{ exact:true }).count(), 3);
    assert.deepEqual(await versions(), avant);
  } catch(e) { console.error(messages); throw e; }
  finally {
    await navigateur?.close();
    if (moteur.pid && moteur.exitCode === null) {
      process.kill(-moteur.pid, "SIGTERM");
      await Promise.race([once(moteur, "exit"), new Promise(r=>setTimeout(r, 2000))]);
    }
  }
});

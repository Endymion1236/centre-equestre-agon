import assert from "node:assert/strict";
import { test } from "node:test";

const project = "demo-club-assistant";

test("route caisse : lecture agrégée, accès admin, aucune modification", async () => {
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, project);
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:19099");
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:18080");
  for (const nom of ["FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "GOOGLE_APPLICATION_CREDENTIALS"]) {
    assert.ok(!process.env[nom], `Variable interdite : ${nom}`);
  }
  const { GET } = await import("../../src/app/api/admin/diagnostic-liens-caisse/route");
  const { NextRequest } = await import("next/server");
  const { adminAuth, adminDb } = await import("../../src/lib/firebase-admin");
  const password = "Fictif-test-local-26!";
  async function token(uid: string, claims: Record<string, boolean>) {
    const email = uid + "@example.test";
    await adminAuth.createUser({ uid, email, password, emailVerified: true });
    await adminAuth.setCustomUserClaims(uid, claims);
    const res = await fetch("http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    assert.equal(res.status, 200);
    return (await res.json()).idToken as string;
  }
  function appeler(jeton?: string, params = "") {
    return GET(new NextRequest("http://localhost/api/admin/diagnostic-liens-caisse" + params, {
      headers: jeton ? { authorization: `Bearer ${jeton}` } : {},
    }));
  }
  assert.equal((await appeler()).status, 401);
  assert.equal((await appeler(await token("famille", {}))).status, 403);
  assert.equal((await appeler(await token("moniteur", { moniteur: true }))).status, 403);
  assert.equal((await appeler(await token("assistant", { admin: true, assistantDedie: true }))).status, 403);
  const admin = await token("admin", { admin: true });
  assert.equal((await appeler(admin, "?depuis=2026-01-02")).status, 400);

  const col = adminDb.collection("encaissements");
  await col.doc("a").set({ dateIso: "2026-01-01", hash: "empreinte-a", familyName: "Famille fictive", montant: 81 });
  await col.doc("b").set({ date: new Date("2026-01-03"), hash: "empreinte-b", previousHash: "empreinte-a" });
  await col.doc("c").set({ dateIso: "2026-01-02", hash: "empreinte-c", previousHash: "empreinte-b" });
  await col.doc("d").set({ dateIso: "2026-01-04", hash: "empreinte-d", previousHash: "empreinte-absente" });
  await col.doc("e").set({ dateIso: "2026-01-05", hash: "empreinte-e", previousHash: "empreinte-a" });
  await col.doc("f").set({ dateIso: "2026-01-06", familyName: "Autre famille fictive" });
  const image = async () => (await col.get()).docs.map(doc => [doc.id, doc.data(), doc.updateTime?.toMillis()]);
  const avant = await image();
  const response = await appeler(admin);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const rapport = await response.json();
  assert.equal(rapport.total, 6);
  assert.equal(rapport.signes, 5);
  assert.equal(rapport.sansEmpreinte, 1);
  assert.equal(rapport.ecartsAuTri, 4);
  assert.equal(rapport.autrePrecedentConnu, 3);
  assert.equal(rapport.referencesAbsentes, 1);
  assert.equal(rapport.parentsPartages, 1);
  assert.ok(Object.values(rapport).every(v => typeof v === "number"));
  assert.deepEqual(await image(), avant);
});

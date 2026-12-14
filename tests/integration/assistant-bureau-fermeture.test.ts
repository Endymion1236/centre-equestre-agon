import assert from "node:assert/strict";
import { test } from "node:test";

test("la fermeture du pilote interdit une nouvelle inscription mais garde le cavalier déjà inscrit visible au bureau", {timeout:45_000}, async () => {
  const projet = "demo-club-assistant";
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,projet);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,"127.0.0.1:18080");
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,"127.0.0.1:19099");
  const {adminAuth,adminDb} = await import("../../src/lib/firebase-admin");
  assert.equal(adminAuth.app.options.projectId,projet);
  process.env.ASSISTANT_BUREAU_PILOTE = "0";
  process.env.ASSISTANT_BUREAU_RESERVATION_TEST = "1";
  process.env.ASSISTANT_BUREAU_DIRECT_TEST = "1";
  const {GET: voir} = await import("../../src/app/api/admin/assistant-planning-inscrits/route");
  const {POST: inscrire} = await import("../../src/app/api/admin/assistant-dossier-bureau/route");
  const marqueur = "42ad3c34-cbb0-4dd3-9bc5-b2320b088753";
  const ref = adminDb.collection("creneaux").doc("atelier-fictif");
  const pr = adminDb.collection("assistant-planning-inscrits").doc(marqueur);
  const reservationId = "assistant-bureau-"+"a".repeat(64)+"-0";
  const reservation = adminDb.collection("reservations").doc(reservationId);
  async function jeton(nom:string, claims:Record<string,boolean>) {
    const email = nom+"@example.test", password = "mot-de-passe-de-recette";
    const u = await adminAuth.createUser({email,password,emailVerified:true});
    await adminAuth.setCustomUserClaims(u.uid,claims);
    const r = await fetch("http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({email,password,returnSecureToken:true}),
    });
    assert.equal(r.status,200);
    return (await r.json()).idToken as string;
  }
  try {
    await ref.create({enrolled:[{occupationBureau:marqueur}],enrolledCount:1});
    await pr.create({creneauId:ref.id,reservationId});
    await reservation.create({creneauId:ref.id,status:"confirmed",source:"assistant-bureau-recette",childName:"Cavalier fictif"});
    const avant = (await ref.get()).data();
    const [bureau,famille] = await Promise.all([jeton("bureau-fermeture",{admin:true}),jeton("famille-fermeture",{})]);
    const consulter = (token:string) => voir(new Request("http://127.0.0.1/recette?creneau="+ref.id,{headers:{Authorization:"Bearer "+token}}));
    const refuse = await inscrire(new Request("http://127.0.0.1/recette",{
      method:"POST",headers:{Authorization:"Bearer "+bureau,"Content-Type":"application/json"},
      body:JSON.stringify({action:"inscrire_direct"}),
    }));
    assert.equal(refuse.status,404);
    const lu = await consulter(bureau);
    assert.equal(lu.status,200);
    assert.deepEqual(await lu.json(), {inscrits:[{marqueur,nom:"Cavalier fictif"}]});
    assert.equal((await consulter(famille)).status,403);
    assert.deepEqual((await ref.get()).data(),avant);
    assert.equal((await adminDb.collection("payments").get()).size,0);
    assert.equal((await adminDb.collection("reservations").get()).size,1);
  } finally { await adminDb.terminate(); }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";

test("le dernier jour protégé ou complet refuse le lot sans écriture partielle", { timeout: 45_000 }, async () => {
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, "demo-club-assistant");
  assert.equal(process.env.NEXT_PUBLIC_DIAGNOSTIC_REPRISE_DEMO, "1");
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:18080");
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:19099");
  const { adminAuth, adminDb } = await import("../../src/lib/firebase-admin");
  const { auth, db, default: app } = await import("../../src/lib/firebase");
  const requireClient = createRequire(process.cwd() + "/package.json");
  const { deleteApp } = requireClient("firebase/app") as typeof import("firebase/app");
  const { connectAuthEmulator, signInWithEmailAndPassword } = requireClient("firebase/auth") as typeof import("firebase/auth");
  const { connectFirestoreEmulator, terminate } = requireClient("firebase/firestore") as typeof import("firebase/firestore");
  const { rejoindreLotPourChangementBureauRecette } = await import("../../src/lib/planning-services");
  const p = {childId: "ordinaire-fictif", childName: "Cavalier fictif", familyId: "famille-fictive", familyName: "Famille fictive", enrolledAt: "2099-12-01"};
  const source = [0,1,2,3].map(i=>adminDb.collection("creneaux").doc("source-"+i));
  const cible = [0,1,2,3].map(i=>adminDb.collection("creneaux").doc("cible-"+i));
  const refs = [...source,...cible];
  const commande = adminDb.collection("payments").doc("commande-fictive");
  const lire = async () => (await adminDb.getAll(...refs,commande)).map(s=>[s.id,s.updateTime?.toMillis(),s.data()]);
  try {
    assert.equal(app.options.projectId, "demo-club-assistant");
    connectAuthEmulator(auth, "http://127.0.0.1:19099", {disableWarnings:true});
    connectFirestoreEmulator(db, "127.0.0.1",18080);
    const email = "test-groupe@example.test", password = "mot-de-passe-de-test";
    const staff = await adminAuth.createUser({email,password,emailVerified:true});
    await adminAuth.setCustomUserClaims(staff.uid,{admin:true});
    await signInWithEmailAndPassword(auth,email,password);
    await Promise.all(source.map(ref=>ref.create({status:"planned",maxPlaces:3,enrolled:[p],enrolledCount:1})));
    await Promise.all(cible.map(ref=>ref.create({status:"planned",maxPlaces:2,enrolled:[],enrolledCount:0})));
    await commande.create({status:"pending",totalTTC:122.4,paidAmount:0});
    const rejoindre = () => rejoindreLotPourChangementBureauRecette(refs.map(r=>r.id),cible.map(r=>r.id),p);
    const marqueur = {occupationBureau:"a32df83d-63aa-4ba2-9516-231ffb6bef4d"};
    await cible[3].update({enrolled:[marqueur],enrolledCount:1});
    let avant = await lire();
    assert.equal(await rejoindre(),"pilote_protege");
    assert.deepEqual(await lire(),avant);
    await cible[3].update({maxPlaces:1,enrolled:[{childId:"autre-fictif"}],enrolledCount:1});
    avant = await lire();
    assert.equal(await rejoindre(),"refuse");
    assert.deepEqual(await lire(),avant);
    await cible[3].update({enrolled:[],enrolledCount:0});
    await source[3].update({enrolled:[p,marqueur],enrolledCount:2});
    avant = await lire();
    assert.equal(await rejoindre(),"pilote_protege");
    assert.deepEqual(await lire(),avant);
    await source[3].update({enrolled:[p],enrolledCount:1});
    assert.equal(await rejoindre(),"inscrit");
    const apres = await adminDb.getAll(...cible);
    assert.ok(apres.every(s=>s.get("enrolledCount")===1 && s.get("enrolled")[0].childId===p.childId));
    assert.deepEqual((await commande.get()).data(),{status:"pending",totalTTC:122.4,paidAmount:0});
  } finally {
    await terminate(db);
    await deleteApp(app);
    await adminDb.terminate();
  }
});

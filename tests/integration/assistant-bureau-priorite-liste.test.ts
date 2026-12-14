import assert from "node:assert/strict";
import { test } from "node:test";

test("une seule priorité est attribuée et une place du bureau compte dans la capacité", async () => {
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,"demo-club-assistant");
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,"127.0.0.1:18080");
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,"127.0.0.1:19099");
  const { adminDb } = await import("../../src/lib/firebase-admin");
  const { attribuerPrioriteListeAttente, marquerPropositionListeAttenteEnvoyee } = await import("../../src/lib/waitlist-proposition");
  const places = adminDb.collection("creneaux");
  const candidats = adminDb.collection("waitlist");
  const marker = {occupationBureau:"bureau-fictif"};
  const donnees = {enrolled:[marker],enrolledCount:1,status:"planned"};
  for (const [id,maxPlaces] of [["ouvert-fictif",2],["complet-fictif",1]] as const) {
    await places.doc(id).create({...donnees,maxPlaces});
    await candidats.doc(id+"-groupe").create({creneauId:id,familyId:"g",childId:"g",createdAt:{seconds:0},isStage:true,creneauIds:[id,"autre"]});
    for (const rang of [1,2]) {
      await candidats.doc(id+"-"+rang).create({creneauId:id,familyId:"f"+rang,childId:"c"+rang,createdAt:{seconds:rang},status:"waiting"});
    }
  }
  const results = await Promise.all([attribuerPrioriteListeAttente("ouvert-fictif"),attribuerPrioriteListeAttente("ouvert-fictif")]);
  assert.equal(results.filter(x=>x.ok).length,1);
  const attribuee = results.find(x=>x.ok);
  assert.ok(attribuee?.ok);
  assert.equal(attribuee.id,"ouvert-fictif-1");
  assert.equal((await places.doc("ouvert-fictif").get()).get("waitlistHold.waitlistEntryId"),attribuee.id);
  assert.deepEqual((await places.doc("ouvert-fictif").get()).get("enrolled"),[marker]);
  assert.equal((await candidats.doc("ouvert-fictif-2").get()).get("status"),"waiting");
  await marquerPropositionListeAttenteEnvoyee(attribuee.id,"2000-01-01T10:00:00Z");
  assert.equal((await candidats.doc(attribuee.id).get()).get("proposedEmailSent"),false);
  assert.equal((await attribuerPrioriteListeAttente("complet-fictif")).ok,false);
  assert.equal((await candidats.doc("complet-fictif-1").get()).get("status"),"waiting");
});

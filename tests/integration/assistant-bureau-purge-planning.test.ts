import assert from "node:assert/strict";
import { test } from "node:test";

test("la purge conserve une inscription du bureau ajoutée pendant sa lecture", async () => {
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, "demo-club-assistant");
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:18080");
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:19099");
  const { adminDb } = await import("../../src/lib/firebase-admin");
  const { GET } = await import("../../src/app/api/cron/purger-places-tenues/route");
  delete process.env.CRON_SECRET;
  const absent = new Request("http://127.0.0.1/recette",{headers:{Authorization:"Bearer undefined"}});
  assert.equal((await GET(absent as Parameters<typeof GET>[0])).status,401);
  process.env.CRON_SECRET = "test-purge-fictive";
  const places = adminDb.collection("creneaux");
  const slot = places.doc("fictif-concurrent");
  const ordinary = places.doc("fictif-ordinaire");
  const pending = { childId:"enfant-fictif", familyId:"famille-fictive", pending:true, holdUntil:"2000-01-01T10:00:00Z" };
  const marker = { childId:"marqueur-fictif", occupationBureau:"bureau-fictif" };
  const obsolete = { waitlistEntryId:"obsolete-fictif", until:"2000-01-01T10:00:00Z" };
  const prioritaire = { waitlistEntryId:"priorite-fictive", until:"2099-12-29T10:00:00Z" };
  await adminDb.collection("waitlist").doc(prioritaire.waitlistEntryId).create({status:"notified"});
  await slot.create({date:"2099-12-28",enrolled:[pending],enrolledCount:1,waitlistHold:obsolete});
  await ordinary.create({date:"2099-12-28",enrolled:[{...pending,preinscription:true},marker],enrolledCount:2});
  const proto = Object.getPrototypeOf(slot);
  const original = proto.update;
  let inserted = false;
  proto.update = async function (...args: unknown[]) {
    if (this.path === slot.path && !inserted) {
      inserted = true;
      await original.call(slot, {enrolled:[pending,marker],enrolledCount:2,waitlistHold:prioritaire});
    }
    return original.apply(this,args);
  };
  const purger = () => GET(new Request("http://127.0.0.1/recette",{headers:{Authorization:"Bearer test-purge-fictive"}}) as Parameters<typeof GET>[0]);
  try {
    const first = await purger();
    assert.equal(first.status,200);
    const report = await first.json();
    assert.equal(report.creneauxReportes,1);
    assert.equal(report.placesLiberees,1);
    assert.equal(report.holdsLeves,0);
    assert.equal(inserted,true);
    const after = await slot.get();
    assert.deepEqual(after.get("enrolled"),[pending,marker]);
    assert.deepEqual(after.get("waitlistHold"),prioritaire);
    const normal = (await ordinary.get()).get("enrolled");
    assert.equal(normal[0].preinscription,true);
    assert.equal(normal[0].pending,undefined);
    assert.deepEqual(normal[1],marker);
    const next = await purger();
    assert.equal(next.status,200);
    assert.equal((await next.json()).placesLiberees,1);
    const final = await slot.get();
    assert.deepEqual(final.get("enrolled"),[marker]);
    assert.equal(final.get("enrolledCount"),1);
    assert.deepEqual(final.get("waitlistHold"),prioritaire);
  } finally { proto.update = original; }
});

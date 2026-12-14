import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { NextRequest } from "next/server";

test("le parcours boîte laisse le dossier pilote intact et n'empêche pas une commande ordinaire", {timeout:45_000}, async()=>{
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,"demo-club-assistant");
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,"127.0.0.1:18080");
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,"127.0.0.1:19099");
  const {adminAuth,adminDb}=await import("../../src/lib/firebase-admin");
  assert.equal(adminAuth.app.options.projectId,"demo-club-assistant");
  const {POST}=await import("../../src/app/api/admin/inbox-enroll/route");
  const {refOccupationBureau}=await import("../../src/lib/assistant-occupation-bureau");
  const {attribuerNumeroFacture}=await import("../../src/lib/invoice-number");
  try{
    const email="circuit-bureau@example.test", password=randomUUID();
    const u=await adminAuth.createUser({email,password,emailVerified:true});
    await adminAuth.setCustomUserClaims(u.uid,{admin:true});
    const conn=await fetch("http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key",{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password,returnSecureToken:true}),
    });
    assert.equal(conn.status,200);
    const {idToken}=await conn.json();
    const familyId="famille-fictive";
    const pilotId="assistant-bureau-"+"a".repeat(64);
    const pilot=adminDb.collection("payments").doc(pilotId);
    const enAttente={familyId,status:"pending",paidAmount:0,totalTTC:122.4,dossierBureauSansEncaissement:"recette"};
    await pilot.create(enAttente);
    await adminDb.collection("families").doc(familyId).create({children:[
      {id:"cavalier-pilote",firstName:"Pilote"},{id:"cavalier-normal",firstName:"Ordinaire"},
    ]});
    const slot=adminDb.collection("creneaux").doc("cours-fictif");
    await slot.create({date:"2099-12-28",startTime:"10:00",endTime:"12:00",
      activityType:"cours",activityTitle:"Cours fictif",priceTTC:26,maxPlaces:3,enrolled:[{occupationBureau:"marqueur"}],enrolledCount:1});
    await refOccupationBureau(adminDb,"cavalier-pilote").create({places:[{id:slot.id,marqueur:"marqueur"}]});
    const action=(childId:string)=>POST(new NextRequest("http://127.0.0.1/recette",{method:"POST",
      headers:{Authorization:"Bearer "+idToken,"Content-Type":"application/json"},body:JSON.stringify({creneauIds:[slot.id],familyId,childId})}));
    assert.equal((await action("cavalier-pilote")).status,409);
    assert.equal((await slot.get()).get("enrolledCount"),1);
    assert.equal((await action("cavalier-normal")).status,200);
    assert.equal((await slot.get()).get("enrolledCount"),2);
    assert.deepEqual((await pilot.get()).data(),enAttente);
    const commandes=(await adminDb.collection("payments").get()).docs;
    assert.equal(commandes.length,2);
    assert.equal(commandes.find(d=>d.id!==pilotId)?.get("totalTTC"),26);
    await assert.rejects(attribuerNumeroFacture({paymentId:pilotId}),/réservée au bureau/);
    assert.equal((await adminDb.collection("settings").doc("invoiceCounter").get()).exists,false);
    for(const nom of ["encaissements","cawl_sessions","invoice_audit","mail"])
      assert.ok((await adminDb.collection(nom).get()).empty,nom);
  }finally{await adminDb.terminate();}
});

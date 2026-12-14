import assert from "node:assert/strict";
import { test } from "node:test";

test("le pilote bureau protège commande, réservations et encaissement des écritures ordinaires", { timeout:45_000 }, async () => {
  const projet = "demo-club-assistant";
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, projet);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:18080");
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:19099");
  const { adminAuth, adminDb } = await import("../../src/lib/firebase-admin");
  assert.equal(adminAuth.app.options.projectId, projet);
  const id = "assistant-bureau-" + "a".repeat(64);
  const base = "http://127.0.0.1:18080/v1/projects/" + projet + "/databases/(default)/documents/";
  let token = "";
  const appeler = (path:string,method:string,body?:object) => fetch(base+path,{
    method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
    ...(body ? {body:JSON.stringify(body)} : {}),
  });
  const str = (stringValue:string) => ({stringValue});
  const val = {familyId:"famille-fictive",status:"pending",paidAmount:0};
  try {
    const email = "test-regles-bureau@example.test", password = "test-seulement";
    const staff = await adminAuth.createUser({email,password,emailVerified:true});
    await adminAuth.setCustomUserClaims(staff.uid,{admin:true});
    const connexion = await fetch("http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({email,password,returnSecureToken:true}),
    });
    assert.equal(connexion.status,200);
    token = (await connexion.json()).idToken;
    await adminDb.collection("payments").doc(id).create(val);
    await adminDb.collection("payments").doc("commande-ordinaire").create(val);
    await adminDb.collection("reservations").doc(id+"-0").create({familyId:val.familyId,status:"confirmed"});
    assert.equal((await appeler("payments/"+id,"GET")).status,200);
    assert.equal((await appeler("payments/"+id+"?updateMask.fieldPaths=status","PATCH",{fields:{status:str("paid")}})).status,403);
    assert.equal((await appeler("payments/"+id,"DELETE")).status,403);
    assert.equal((await appeler("reservations/"+id+"-0","DELETE")).status,403);
    assert.equal((await appeler("encaissements?documentId=essai-bureau","POST",{fields:{paymentId:str(id)}})).status,403);
    for (const col of ["echeances-sepa","cheques-differes"]) {
      assert.equal((await appeler(col+"?documentId=essai-bureau","POST",{fields:{paymentId:str(id)}})).status,403);
      assert.equal((await appeler(col+"?documentId=essai-ordinaire","POST",{fields:{paymentId:str("commande-ordinaire")}})).status,200);
    }
    assert.equal((await appeler("payments/commande-ordinaire?updateMask.fieldPaths=note","PATCH",{fields:{note:str("note fictive")}})).status,200);
    assert.equal((await appeler("encaissements?documentId=essai-ordinaire","POST",{fields:{paymentId:str("commande-ordinaire")}})).status,200);
    assert.equal((await appeler("encaissements?documentId=essai-sans-reference","POST",{fields:{familyId:str(val.familyId)}})).status,200);
    const declarations = adminDb.collection("payment_declarations");
    const fields = {familyId:str(staff.uid), status:str("pending_confirmation"), montant:{integerValue:"10"}};
    assert.equal((await appeler("payment_declarations?documentId=ordinaire","POST",
      {fields:{...fields,paymentId:str("commande-ordinaire")}})).status,200);
    assert.equal((await appeler("payment_declarations?documentId=pilote","POST",
      {fields:{...fields,paymentId:str(id)}})).status,403);
    await declarations.doc("historique-fictif").create({familyId:staff.uid,paymentId:id,status:"pending_confirmation",montant:122.4});
    assert.equal((await appeler("payment_declarations/historique-fictif?updateMask.fieldPaths=status","PATCH",
      {fields:{status:str("confirmed")}})).status,403);
    assert.equal((await appeler("payment_declarations/ordinaire?updateMask.fieldPaths=status","PATCH",
      {fields:{status:str("confirmed")}})).status,200);

    const { NextRequest } = await import("next/server");
    const { GET, POST } = await import("../../src/app/api/admin/inscriptions-impayees/route");
    const headers = {authorization:"Bearer "+token,"Content-Type":"application/json"};
    const url = "http://localhost/api/admin/inscriptions-impayees";
    const jour = new Date(Date.now()+7*86400_000).toISOString().slice(0,10);
    await adminDb.collection("creneaux").doc("test-pilote").create({date:jour,enrolled:[{familyId:val.familyId,childId:"test-1"}]});
    await adminDb.collection("creneaux").doc("test-ordinaire").create({date:jour,enrolled:[{familyId:val.familyId,childId:"test-2"}]});
    const p0 = {...val,totalTTC:122.4,items:[{childId:"test-1",creneauIds:["test-pilote"]}]};
    await adminDb.collection("payments").doc(id).set(p0);
    await adminDb.collection("payments").doc("commande-ordinaire").set({...val,totalTTC:10,items:[{childId:"test-2",creneauIds:["test-ordinaire"]}]});
    const liste = await GET(new NextRequest(url,{headers}));
    assert.equal(liste.status,200);
    assert.deepEqual((await liste.json()).impayes.map((r:{paymentId:string})=>r.paymentId),["commande-ordinaire"]);
    const refuse = await POST(new NextRequest(url,{method:"POST",headers,body:JSON.stringify({paymentId:id})}));
    assert.equal(refuse.status,409);
    assert.equal((await adminDb.collection("creneaux").doc("test-pilote").get()).get("enrolled").length,1);
    assert.deepEqual((await adminDb.collection("payments").doc(id).get()).data(),p0);
    assert.equal((await adminDb.collection("reservations").doc(id+"-0").get()).get("status"),"confirmed");
  } finally { await adminDb.terminate(); }
});

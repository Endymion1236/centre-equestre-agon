import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";

test("un accord retiré après préparation laisse les quatre jours libres ; annulation indépendante", {timeout:45_000}, async()=>{
  const projet="demo-club-assistant";
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,projet);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,"127.0.0.1:18080");
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,"127.0.0.1:19099");
  const {adminAuth,adminDb}=await import("../../src/lib/firebase-admin");
  assert.equal(adminAuth.app.options.projectId,projet);
  const {POST}=await import("../../src/app/api/admin/assistant-dossier-bureau/route");
  const email="bureau-direct-serveur@example.test",password=randomUUID();
  try{
    const u=await adminAuth.createUser({email,password,emailVerified:true});
    await adminAuth.setCustomUserClaims(u.uid,{admin:true});
    const conn=await fetch("http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key",{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password,returnSecureToken:true}),
    });
    assert.equal(conn.status,200);
    const {idToken}=await conn.json();
    const {GET}=await import("../../src/app/api/admin/assistant-planning-inscrits/route");
    const {empreinteOuvertureBureau}=await import("../../src/lib/assistant-bureau-ouverture-recette");
    const idCas="essai-inscription-serveur", titre="Galop d’Or fictif";
    const expiration=new Date(Date.now()+30*60000).toISOString().replace(/\.\d{3}Z$/,"Z");
    Object.assign(process.env,{ASSISTANT_BUREAU_PILOTE:"1",ASSISTANT_BUREAU_RESERVATION_TEST:"1",
      ASSISTANT_BUREAU_DIRECT_TEST:"1",ASSISTANT_BUREAU_CASE_ID:idCas,
      ASSISTANT_BUREAU_OPERATEUR_UID:u.uid,ASSISTANT_BUREAU_EXPIRE_A:expiration});
    const jours=[28,29,30,31].map(j=>({id:"direct-"+j,date:"2099-12-"+j,startTime:"10:00",endTime:"12:00"}));
    const refs=jours.map(j=>adminDb.collection("creneaux").doc(j.id));
    await Promise.all(refs.map((ref,i)=>ref.create({...jours[i],activityId:"st-fictif",activityTitle:titre,
      activityType:"stage",maxPlaces:1,tvaTaux:5.5,status:"planned",enrolled:[],enrolledCount:0})));
    await adminDb.collection("families").doc("famille-directe").create({parentName:"Famille fictive",children:[{id:"enfant-direct",firstName:"Poney"}]});
    const autorisation=adminDb.collection("assistant-bureau-autorisations").doc(idCas);
    const dossier={
      source:"email",etat:"valide_par_bureau",validationNiveau:true,forfaitAnnuelVerifie:true,
      validateurUid:u.uid,referenceDemande:"direct-reference-fictive",familyId:"famille-directe",
      childId:"enfant-direct",titre,activiteId:"st-fictif",stageGroupId:"groupe-direct",jours,
      tarifNormalCentimes:14400,tarifAccepteCentimes:12240,valideJusquAu:expiration,
    };
    await autorisation.create(dossier);
    const action=(a:string)=>POST(new Request("http://127.0.0.1/recette",{method:"POST",
      headers:{Authorization:"Bearer "+idToken,"Content-Type":"application/json"},body:JSON.stringify({action:a})}));
    Object.assign(process.env,{
      ASSISTANT_BUREAU_MODE_RECETTE:"ouverture_nominative",
      ASSISTANT_BUREAU_OUVERTURE_EXPIRE_A:expiration,
    });
    assert.equal((await action("inscrire_direct")).status,409);
    process.env.ASSISTANT_BUREAU_OUVERTURE_RECETTE="1";
    assert.equal((await action("inscrire_direct")).status,409);
    process.env.ASSISTANT_BUREAU_EMPREINTE_RECETTE=empreinteOuvertureBureau(idCas,dossier);
    process.env.ASSISTANT_BUREAU_OUVERTURE_EXPIRE_A="2000-01-01T10:00:00Z";
    assert.equal((await action("inscrire_direct")).status,409);
    process.env.ASSISTANT_BUREAU_OUVERTURE_EXPIRE_A=expiration;
    assert.equal((await action("retenir")).status,409);
    await autorisation.update({tarifAccepteCentimes:12241});
    assert.equal((await action("inscrire_direct")).status,409);
    await autorisation.update({tarifAccepteCentimes:dossier.tarifAccepteCentimes});
    const uid=process.env.ASSISTANT_BUREAU_OPERATEUR_UID;
    process.env.ASSISTANT_BUREAU_OPERATEUR_UID="autre-compte-bureau";
    assert.equal((await action("inscrire_direct")).status,403);
    process.env.ASSISTANT_BUREAU_OPERATEUR_UID=uid;
    const projetLocal=process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID="projet-non-emule";
    assert.equal((await action("inscrire_direct")).status,404);
    assert.equal((await action("annuler")).status,404);
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID=projetLocal;
    assert.deepEqual((await adminDb.getAll(...refs)).map(doc=>doc.get("enrolledCount")),[0,0,0,0]);
    assert.ok((await adminDb.collection("payments").get()).empty);
    assert.equal((await action("preparer")).status,200);
    process.env.ASSISTANT_BUREAU_ACCORD_TRANSACTION_TEST="1";
    assert.equal((await action("inscrire_direct")).status,409);
    const ancre=Date.now();
    const accord={reference:"accord-test-1",dossierId:idCas,projet,operateurUid:u.uid,
      perimetre:"inscription_sans_encaissement",empreinte:empreinteOuvertureBureau(idCas,dossier),
      admissionOuverte:true,revoque:false,valideLe:ancre-1000,expireLe:ancre+10*60_000,
      annulationAutorisee:true,annulateurUid:u.uid};
    await autorisation.update({accordTransactionRecette:accord});
    assert.equal((await action("preparer")).status,200);

    await autorisation.update({"accordTransactionRecette.revoque":true});
    const retire=await action("inscrire_direct");
    assert.equal(retire.status,409);
    assert.equal((await retire.json()).erreur,"validation_bureau_requise");
    for(const nom of ["payments","reservations","assistant-planning-inscrits","encaissements","invoice_audit","mail"])
      assert.ok((await adminDb.collection(nom).get()).empty,nom);
    assert.deepEqual((await adminDb.getAll(...refs)).map(doc=>doc.get("enrolledCount")),[0,0,0,0]);

    await autorisation.update({accordTransactionRecette:{...accord,reference:"accord-test-2"}});
    await refs[3].update({enrolled:[{childId:"autre-fictif"}],enrolledCount:1});
    const refus=await action("inscrire_direct");
    assert.equal(refus.status,409);
    assert.equal((await refus.json()).erreur,"complet");
    assert.deepEqual((await adminDb.getAll(...refs)).map(doc=>doc.get("enrolledCount")),[0,0,0,1]);
    assert.ok((await adminDb.collection("payments").get()).empty);
    await refs[3].update({enrolled:[],enrolledCount:0});
    const inscription=await action("inscrire_direct");
    assert.equal(inscription.status,200);
    const rejeu=await action("inscrire_direct");
    assert.equal(rejeu.status,200);
    assert.equal((await rejeu.json()).rejoue,true);
    assert.deepEqual((await adminDb.getAll(...refs)).map(doc=>doc.get("enrolledCount")),[1,1,1,1]);
    const commande=await adminDb.collection("payments").get();
    assert.equal(commande.size,1);
    assert.equal(commande.docs[0].get("totalTTC"),122.4);
    assert.equal(commande.docs[0].get("paidAmount"),0);
    assert.equal(commande.docs[0].get("status"),"pending");
    assert.equal((await adminDb.collection("reservations").get()).size,4);
    assert.equal((await adminDb.collection("assistant-bureau-dossiers").get()).docs[0].get("referenceAccordTransaction"),"accord-test-2");
    await autorisation.update({"accordTransactionRecette.reference":"autre-decision"});
    assert.equal((await action("inscrire_direct")).status,409);
    await autorisation.update({"accordTransactionRecette.reference":"accord-test-2","accordTransactionRecette.revoque":true});
    process.env.ASSISTANT_BUREAU_OUVERTURE_RECETTE="0";
    assert.equal((await action("inscrire_direct")).status,409);
    const planning=await GET(new Request("http://127.0.0.1/recette?creneau="+jours[0].id,{
      headers:{Authorization:"Bearer "+idToken},
    }));
    assert.equal(planning.status,200);
    assert.deepEqual((await planning.json()).inscrits.map((e:{nom:string})=>e.nom),["Poney"]);
    assert.equal((await adminDb.collection("reservations").get()).size,4);

    assert.equal((await action("annuler")).status,409);
    process.env.ASSISTANT_BUREAU_SORTIE_RECETTE="1";
    assert.equal((await action("inscrire_direct")).status,409);
    assert.equal((await action("preparer")).status,409);
    const r=commande.docs[0].ref;
    const mauvaises=adminDb.collection("payment_declarations").doc("trace-fictive");
    await mauvaises.create({paymentId:r.id});
    assert.equal((await action("annuler")).status,409);
    await mauvaises.delete();
    const annulations=await Promise.all([action("annuler"),action("annuler")]);
    assert.deepEqual(annulations.map(a=>a.status),[200,200]);
    assert.deepEqual((await Promise.all(annulations.map(a=>a.json()))).map(a=>a.rejoue).sort(),[false,true]);
    assert.deepEqual((await adminDb.getAll(...refs)).map(d=>d.get("enrolledCount")),[0,0,0,0]);
    const ancienne=await r.get();
    assert.equal(ancienne.get("status"),"cancelled");
    assert.equal(ancienne.get("paidAmount"),0);
    assert.equal((await action("inscrire_direct")).status,409);
    assert.equal((await adminDb.collection("payments").get()).size,1);
    const resas=(await adminDb.collection("reservations").get()).docs;
    assert.equal(resas.filter(d=>d.get("status")==="cancelled").length,4);
    for(const nom of ["encaissements","cawl_sessions","invoice_audit","mail"])
      assert.ok((await adminDb.collection(nom).get()).empty,nom);
  }finally{await adminDb.terminate();}
});

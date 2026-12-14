import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {createRequire} from "node:module";

test("le planning normal ne mélange pas la commande et protège les quatre matinées", {timeout:70_000}, async()=>{
  const projet="demo-club-assistant";
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,projet);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,"127.0.0.1:18080");
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,"127.0.0.1:19099");
  const {adminAuth,adminDb}=await import("../../src/lib/firebase-admin");
  assert.equal(adminAuth.app.options.projectId,projet);
  const req = createRequire(process.cwd()+"/package.json");
  const {deleteApp} = req("firebase/app") as typeof import("firebase/app");
  const {connectAuthEmulator,signInWithEmailAndPassword} = req("firebase/auth") as typeof import("firebase/auth");
  const {connectFirestoreEmulator,doc,deleteDoc,setDoc,updateDoc,terminate} = req("firebase/firestore") as typeof import("firebase/firestore");
  const {auth,db,default:app}=await import("../../src/lib/firebase");
  assert.equal(app.options.projectId,projet);
  connectAuthEmulator(auth,"http://127.0.0.1:19099",{disableWarnings:true});
  connectFirestoreEmulator(db,"127.0.0.1",18080);
  const {inscrireCavalier,desinscrireCavalier}=await import("../../src/app/admin/planning/inscription-actions");
  const {appliquerChangement}=await import("../../src/app/admin/planning/changer-groupe-actions");
  const {verifierActionPlanningOrdinaire,MESSAGE_DOSSIER_BUREAU}=await import("../../src/app/admin/planning/protection-dossier-bureau");
  const {POST,GET: lireDossier}=await import("../../src/app/api/admin/assistant-dossier-bureau/route");
  const email="bureau-direct-serveur@example.test",password=randomUUID();
  try{
    const u=await adminAuth.createUser({email,password,emailVerified:true});
    await adminAuth.setCustomUserClaims(u.uid,{admin:true});
    const conn=await fetch("http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key",{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password,returnSecureToken:true}),
    });
    assert.equal(conn.status,200);
    const {idToken}=await conn.json();
    await signInWithEmailAndPassword(auth,email,password);
    const lire=(jeton=idToken)=>lireDossier(new Request("http://127.0.0.1/recette",{headers:{Authorization:"Bearer "+jeton}}));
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
    process.env.ASSISTANT_BUREAU_SUIVI_DURABLE_TEST="1";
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

    const paiementPilot=commande.docs[0].ref;
    const avantPaiement=(await paiementPilot.get()).data();
    const autreSlot=adminDb.collection("creneaux").doc("seance-sans-chevauchement");
    await autreSlot.create({date:"2099-12-26",startTime:"14:00",endTime:"15:00",activityType:"stage",
      activityId:"stage-ordinaire",activityTitle:"Séance ordinaire fictive",priceTTC:26,tvaTaux:5.5,
      enrolled:[],enrolledCount:0,maxPlaces:6,status:"planned"});
    const messages:string[]=[];
    const ctx={creneaux:[],families:[],payments:[],allForfaits:[],vacationPeriods:[],discountSettings:{familyDiscount:[],multiStageDiscount:[]},
      refreshCreneaux:async()=>[],fetchData:async()=>{},setAllForfaits:()=>{},setSelectedCreneau:()=>{},toast:(s:string)=>messages.push(s)} as unknown as Parameters<typeof inscrireCavalier>[0];
    const enfant=(childId:string,familyId:string)=>({childId,familyId,childName:childId,
      familyName:"Famille fictive",enrolledAt:new Date().toISOString()});
    const autreCommande=await inscrireCavalier(ctx,autreSlot.id,enfant("second-enfant","famille-directe"),undefined,{skipEmail:true,skipRefresh:true});
    assert.equal(typeof autreCommande,"string",JSON.stringify(messages));
    assert.notEqual(autreCommande,paiementPilot.id);
    assert.deepEqual((await paiementPilot.get()).data(),avantPaiement);
    assert.equal((await adminDb.collection("payments").doc(String(autreCommande)).get()).get("totalTTC"),26);
    const temoin=await inscrireCavalier(ctx,autreSlot.id,enfant("temoin-ordinaire","autre-famille"),undefined,{skipEmail:true,skipRefresh:true});
    assert.equal(typeof temoin,"string");
    await verifierActionPlanningOrdinaire(autreSlot.id,"temoin-ordinaire");
    await refs[0].update({waitlistHold:{familyId:"attente-fictive",until:"2099-12-28T13:00:00Z"}});
    const avant=(await adminDb.getAll(...refs,autreSlot,paiementPilot)).map(d=>d.data());
    await desinscrireCavalier(ctx,refs[0].id,"enfant-direct");
    assert.equal(messages.at(-1),MESSAGE_DOSSIER_BUREAU);
    const deplace=await appliquerChangement({creneauId:refs[0].id,childId:"enfant-direct",creneauxConnus:[]},
      {creneaux:[]},{plan:{possible:true}} as Parameters<typeof appliquerChangement>[2],()=>{});
    assert.deepEqual(deplace,{ok:false,message:MESSAGE_DOSSIER_BUREAU});
    await assert.rejects(verifierActionPlanningOrdinaire(refs[0].id,"enfant-direct"),new RegExp("géré au bureau"));
    const refClient=doc(db,"creneaux",refs[0].id);
    await assert.rejects(updateDoc(refClient,{enrolled:[],enrolledCount:0}),{code:"permission-denied"});
    await assert.rejects(updateDoc(refClient,{startTime:"11:00"}),{code:"permission-denied"});
    await assert.rejects(deleteDoc(refClient),{code:"permission-denied"});
    await assert.rejects(updateDoc(doc(db,"payments",paiementPilot.id),{totalTTC:144}),{code:"permission-denied"});
    await assert.rejects(setDoc(doc(db,"assistant-creneau-bureau-verrous",refs[0].id),{marqueur:"fictif"}),{code:"permission-denied"});
    assert.deepEqual((await adminDb.getAll(...refs,autreSlot,paiementPilot)).map(d=>d.data()),avant);
    assert.equal((await adminDb.collection("reservations").where("paymentId","==",paiementPilot.id).get()).size,4);
    // Un ajout ordinaire au même créneau peut préserver le marqueur et le compte.
    const courants=(await refs[0].get()).get("enrolled");
    await updateDoc(refClient,{enrolled:[...courants,enfant("temoin-meme-slot","autre-famille")],enrolledCount:2});
    assert.equal((await refs[0].get()).get("enrolledCount"),2);

    // Les trois autorisations d'admission sont périmées, sans attendre 30 minutes.
    process.env.ASSISTANT_BUREAU_EXPIRE_A="2000-01-01T10:00:00Z";
    process.env.ASSISTANT_BUREAU_OUVERTURE_EXPIRE_A="2000-01-01T10:00:00Z";
    await autorisation.update({"accordTransactionRecette.expireLe":1,valideJusquAu:"2000-01-01T10:00:00Z"});
    assert.equal((await action("inscrire_direct")).status,403);
    assert.equal((await action("preparer")).status,403);
    const dossierAvant=await lire();
    assert.equal(dossierAvant.status,200);
    const contenu=await dossierAvant.json();
    assert.equal(contenu.statutInscription,"inscrit_non_encaisse");
    assert.equal(contenu.tarifCentimes,12240);
    assert.equal(contenu.calendrier.length,4);
    assert.equal(contenu.annulationDisponible,false);
    assert.equal(contenu.familyId,undefined);
    assert.equal(contenu.childId,undefined);
    const autreMail="autre-bureau@example.test", autreMdp=randomUUID();
    const autre=await adminAuth.createUser({email:autreMail,password:autreMdp,emailVerified:true});
    await adminAuth.setCustomUserClaims(autre.uid,{admin:true});
    const autreConn=await fetch("http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key",{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:autreMail,password:autreMdp,returnSecureToken:true}),
    });
    const jetonAutre=(await autreConn.json()).idToken;
    assert.equal((await lire(jetonAutre)).status,403);
    process.env.ASSISTANT_BUREAU_OPERATEUR_UID=autre.uid;
    assert.equal((await lire(jetonAutre)).status,403);
    process.env.ASSISTANT_BUREAU_OPERATEUR_UID=u.uid;
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID="non-emule";
    assert.equal((await lire()).status,404);
    assert.equal((await action("annuler")).status,404);
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID=projet;
    assert.equal((await action("annuler")).status,409);
    process.env.ASSISTANT_BUREAU_SORTIE_RECETTE="1";
    assert.equal((await lire()).status,200);
    assert.equal((await (await lire()).json()).annulationDisponible,true);
    assert.equal((await action("inscrire_direct")).status,403);
    assert.equal((await action("preparer")).status,403);
    const r=commande.docs[0].ref;
    const mauvaises=adminDb.collection("payment_declarations").doc("trace-fictive");
    await mauvaises.create({paymentId:r.id});
    assert.equal((await action("annuler")).status,409);
    await mauvaises.delete();
    const annulations=await Promise.all([action("annuler"),action("annuler")]);
    assert.deepEqual(annulations.map(a=>a.status),[200,200]);
    assert.deepEqual((await Promise.all(annulations.map(a=>a.json()))).map(a=>a.rejoue).sort(),[false,true]);
    assert.deepEqual((await adminDb.getAll(...refs)).map(d=>d.get("enrolledCount")),[1,0,0,0]);
    assert.ok((await adminDb.collection("assistant-creneau-bureau-verrous").get()).empty);
    const ancienne=await r.get();
    assert.equal(ancienne.get("status"),"cancelled");
    assert.equal(ancienne.get("paidAmount"),0);
    assert.equal((await action("inscrire_direct")).status,403);
    const apres=await lire();
    assert.equal(apres.status,200);
    assert.equal((await apres.json()).statutInscription,"annule_non_encaisse");
    assert.equal((await adminDb.collection("payments").get()).size,3);
    const resas=(await adminDb.collection("reservations").get()).docs;
    assert.equal(resas.filter(d=>d.get("status")==="cancelled").length,4);
    for(const nom of ["encaissements","cawl_sessions","invoice_audit","mail"])
      assert.ok((await adminDb.collection(nom).get()).empty,nom);
  }finally{await terminate(db);await deleteApp(app);await adminDb.terminate();}
});

import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {test} from "node:test";

test("suivi bureau nominatif après expiration, sans réouvrir les admissions", {timeout:45_000}, async()=>{
  const projet="demo-club-assistant";
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,projet);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,"127.0.0.1:18080");
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,"127.0.0.1:19099");
  const {adminAuth,adminDb}=await import("../../src/lib/firebase-admin");
  assert.equal(adminAuth.app.options.projectId,projet);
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
    const routeControle=await import("../../src/app/api/admin/assistant-controle-nominatif/route");
    assert.equal("POST" in routeControle,false);
    const {configControleNominatif}=await import("../../src/lib/assistant-bureau-controle-nominatif");
    const armement={VERCEL_ENV:"production",NEXT_PUBLIC_FIREBASE_PROJECT_ID:"gestion-2026",
      ASSISTANT_BUREAU_CONTROLE_REEL:"lecture_seule",ASSISTANT_BUREAU_CONTROLE_DOSSIER:idCas,
      ASSISTANT_BUREAU_CONTROLE_OPERATEUR:u.uid,
      ASSISTANT_BUREAU_CONTROLE_EMPREINTE:empreinteOuvertureBureau(idCas,dossier),
      ASSISTANT_BUREAU_CONTROLE_EXPIRE_A:expiration};
    assert.equal(configControleNominatif(armement)?.dossier,idCas);
    for(const invalide of [{VERCEL_ENV:"preview"},{NEXT_PUBLIC_FIREBASE_PROJECT_ID:projet},
      {FIREBASE_PROJECT_ID:projet},{FIREBASE_AUTH_EMULATOR_HOST:"127.0.0.1:19099"},
      {FIRESTORE_EMULATOR_HOST:"127.0.0.1:18080"},{ASSISTANT_BUREAU_CONTROLE_REEL:"inscrire"},
      {ASSISTANT_BUREAU_CONTROLE_OPERATEUR:""},{ASSISTANT_BUREAU_CONTROLE_DOSSIER:"x/inject"},
      {ASSISTANT_BUREAU_CONTROLE_EMPREINTE:""}])assert.equal(configControleNominatif({...armement,...invalide}),null);
    const controle=(jeton=idToken)=>routeControle.GET(new Request("http://127.0.0.1/controle?dossier=autre",{
      headers:{Authorization:"Bearer "+jeton},
    }));
    assert.equal((await controle()).status,404);
    process.env.ASSISTANT_BUREAU_CONTROLE_RECETTE="1";
    assert.equal((await routeControle.GET(new Request("http://127.0.0.1/controle"))).status,401);
    assert.equal((await controle("jeton-fictif-non-valide")).status,403);
    const uidControle=process.env.ASSISTANT_BUREAU_OPERATEUR_UID;
    process.env.ASSISTANT_BUREAU_OPERATEUR_UID="autre-operateur";
    assert.equal((await controle()).status,403);
    process.env.ASSISTANT_BUREAU_OPERATEUR_UID=uidControle;
    const repControle=await controle();
    assert.equal(repControle.status,200);
    const proposition=await repControle.json();
    assert.equal(proposition.lectureSeule,true);
    assert.equal(proposition.statutInscription,"aucune_place_reservee");
    assert.equal(proposition.tarifCentimes,12240);
    assert.equal(proposition.calendrier.length,4);
    assert.equal(proposition.familyId,undefined);
    assert.equal(proposition.childId,undefined);
    await refs[3].update({enrolled:[{childId:"autre-fictif"}],enrolledCount:1});
    const complet=await controle();
    assert.equal(complet.status,409);
    assert.equal((await complet.json()).erreur,"complet");
    await refs[3].update({enrolled:[],enrolledCount:0});
    await refs[3].update({tvaTaux:20});
    const taux=await controle();
    assert.equal(taux.status,409);
    assert.equal((await taux.json()).erreur,"tarif_a_verifier");
    await refs[3].update({tvaTaux:5.5});
    const impaye=adminDb.collection("payments").doc("ancien-impaye-fictif");
    await impaye.create({familyId:dossier.familyId,status:"pending",totalTTC:26});
    const commandeExistante=await controle();
    assert.equal(commandeExistante.status,409);
    assert.equal((await commandeExistante.json()).erreur,"commande_a_verifier");
    await impaye.delete();
    for(const nom of ["assistant-bureau-dossiers","assistant-bureau-suivis","payments",
      "reservations","assistant-creneau-bureau-verrous","mail","encaissements"])
      assert.ok((await adminDb.collection(nom).get()).empty,nom);
    assert.deepEqual((await adminDb.getAll(...refs)).map(doc=>doc.get("enrolledCount")),[0,0,0,0]);
    delete process.env.ASSISTANT_BUREAU_CONTROLE_RECETTE;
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
    process.env.ASSISTANT_BUREAU_ACCORD_TRANSACTION_TEST="1";
    process.env.ASSISTANT_BUREAU_SUIVI_DURABLE_TEST="1";
    assert.equal((await action("inscrire_direct")).status,409);
    const ancre=Date.now();
    const accord={reference:"accord-test-2",dossierId:idCas,projet,operateurUid:u.uid,
      perimetre:"inscription_sans_encaissement",empreinte:empreinteOuvertureBureau(idCas,dossier),
      admissionOuverte:true,revoque:false,valideLe:ancre-1000,expireLe:ancre+10*60_000,
      annulationAutorisee:true,annulateurUid:u.uid};
    await autorisation.update({accordTransactionRecette:accord});
    const {POST: valider}=await import("../../src/app/api/admin/assistant-valider-controle-recette/route");
    const cliquer=(confirmation:string)=>valider(new Request("http://127.0.0.1/validation",{
      method:"POST",headers:{Authorization:"Bearer "+idToken,"Content-Type":"application/json"},
      body:JSON.stringify({confirmation}),
    }));
    assert.equal((await cliquer("a".repeat(64))).status,404);
    process.env.ASSISTANT_BUREAU_CONTROLE_RECETTE="1";
    process.env.ASSISTANT_BUREAU_VALIDATION_GROUPEE_RECETTE="1";
    const versionVue=(await (await controle()).json()).confirmationRecette;
    assert.match(versionVue,/^[a-f0-9]{64}$/);
    await autorisation.update({"accordTransactionRecette.revoque":true});
    const retire=await cliquer(versionVue);
    assert.equal(retire.status,409);
    assert.equal((await retire.json()).erreur,"validation_bureau_requise");
    await autorisation.update({"accordTransactionRecette.revoque":false});
    await refs[3].update({enrolled:[{childId:"autre-fictif"}],enrolledCount:1});
    const refus=await cliquer(versionVue);
    assert.equal(refus.status,409);
    assert.equal((await refus.json()).erreur,"complet");
    assert.deepEqual((await adminDb.getAll(...refs)).map(doc=>doc.get("enrolledCount")),[0,0,0,1]);
    await refs[3].update({enrolled:[],enrolledCount:0});
    const vieuxControle=await cliquer(versionVue);
    assert.equal(vieuxControle.status,409);
    assert.equal((await vieuxControle.json()).erreur,"controle_perime");
    for(const nom of ["assistant-bureau-dossiers","payments","reservations","assistant-planning-inscrits","encaissements","invoice_audit","mail"])
      assert.ok((await adminDb.collection(nom).get()).empty,nom);
    assert.deepEqual((await adminDb.getAll(...refs)).map(doc=>doc.get("enrolledCount")),[0,0,0,0]);

    const versionRelue=(await (await controle()).json()).confirmationRecette;
    assert.match(versionRelue,/^[a-f0-9]{64}$/);
    assert.notEqual(versionRelue,versionVue);
    const resultats=await Promise.all([cliquer(versionRelue),cliquer(versionRelue)]);
    assert.deepEqual(resultats.map(r=>r.status),[200,200]);
    assert.deepEqual((await Promise.all(resultats.map(r=>r.json()))).map(r=>r.rejoue).sort(),[false,true]);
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

    // Les trois autorisations d'admission sont périmées, sans attendre 30 minutes.
    process.env.ASSISTANT_BUREAU_EXPIRE_A="2000-01-01T10:00:00Z";
    process.env.ASSISTANT_BUREAU_OUVERTURE_EXPIRE_A="2000-01-01T10:00:00Z";
    await autorisation.update({"accordTransactionRecette.expireLe":1,valideJusquAu:"2000-01-01T10:00:00Z"});
    assert.equal((await action("inscrire_direct")).status,403);
    assert.equal((await action("preparer")).status,403);
    // Les outils d'administration anciens tournent côté serveur, pas sous les
    // règles Firestore du navigateur. Tester leurs points d'entrée authentifiés.
    const {NextRequest}=await import("next/server");
    const appels = [
      {nom:"inscrire-stages-semaine", route:(await import("../../src/app/api/admin/inscrire-stages-semaine/route")).POST,
       query:"semaine=2099-12-28&apply=true&confirmProd=INSCRIRE-PROD"},
      {nom:"import-stages-juillet", route:(await import("../../src/app/api/admin/import-stages-juillet/route")).POST,
       query:"apply=true&confirmProd=IMPORT-PROD"},
      {nom:"move-child", route:(await import("../../src/app/api/admin/move-child/route")).POST,
       body:{childId:"enfant-direct",fromFamilyId:"famille-directe",toFamilyId:"famille-cible"}},
      {nom:"reset-family-financial", route:(await import("../../src/app/api/admin/reset-family-financial/route")).POST,
       body:{familyId:"famille-directe",apply:true}},
      {nom:"delete-family", route:(await import("../../src/app/api/admin/delete-family/route")).POST,
       query:"apply=true&email=famille@example.test"},
      {nom:"fix-pending-reservations", route:(await import("../../src/app/api/admin/fix-pending-reservations/route")).GET,
       lecture:true,query:"apply=true&secret=recette-fictive"},
      {nom:"corriger-date-reservation", route:(await import("../../src/app/api/admin/corriger-date-reservation/route")).POST,
       body:{reservationId:commande.docs[0].id+"-0"}},
      {nom:"restore-backup", route:(await import("../../src/app/api/admin/restore-backup/route")).POST,
       query:"apply=true&confirm=RESTAURER",body:{collections:{reservations:[{__id__:commande.docs[0].id+"-0",status:"cancelled"}]}}},
      {nom:"restore-creneaux", route:(await import("../../src/app/api/admin/restore-creneaux/route")).POST,
       body:{confirm:"RESTAURER",date:"2099-12-28",from:"2099-12-28",to:"2099-12-31"}},
      {nom:"reset-donnees", route:(await import("../../src/app/api/admin/reset-donnees/route")).POST,
       query:"apply=true&confirm=EFFACER-PROD"},
      {nom:"reset-compta", route:(await import("../../src/app/api/admin/reset-compta/route")).POST,
       query:"secret=recette-fictive",body:{confirm:"RESET-COMPTA-2099-12-28"}},
      {nom:"migrate-forfait-marker", route:(await import("../../src/app/api/admin/migrate-forfait-marker/route")).POST,
       body:{familyId:"famille-directe",apply:true}},
      {nom:"unenroll-annual", route:(await import("../../src/app/api/admin/unenroll-annual/route")).POST,
       body:{familyId:"famille-directe",childId:"enfant-direct"}},
    ];
    const secretInitial=process.env.CRON_SECRET;
    process.env.CRON_SECRET="recette-fictive";
    const etat=async()=>Promise.all(["families","creneaux","reservations","payments","assistant-bureau-suivis","assistant-creneau-bureau-verrous"]
      .map(async c=>(await adminDb.collection(c).get()).docs.map(d=>[d.id,d.data()])));
    const photo=await etat();
    for(const {nom,route,lecture,query,body} of appels){
      const req=new NextRequest("http://127.0.0.1/api/admin/"+nom+"?"+(query??""),{
        method:lecture?"GET":"POST",headers:{Authorization:"Bearer "+idToken,"Content-Type":"application/json"},
        body:body?JSON.stringify(body):undefined,
      });
      const resp=await route(req);
      assert.equal(resp.status,409,nom);
      assert.equal((await resp.json()).erreur,"maintenance_pilote_suspendue",nom);
    }
    const apercu=await appels[0].route(new NextRequest("http://127.0.0.1/api/admin/inscrire-stages-semaine?semaine=2099-12-28",{
      method:"POST",headers:{Authorization:"Bearer "+idToken},
    }));
    assert.equal(apercu.status,200);
    assert.match((await apercu.json()).mode,/^DRY-RUN/);
    const sansAuth=await appels[2].route(new NextRequest("http://127.0.0.1/api/admin/move-child",{method:"POST"}));
    assert.equal(sansAuth.status,401);
    if(secretInitial===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=secretInitial;
    assert.deepEqual(await etat(),photo);
    const avant=await lire();
    assert.equal(avant.status,200);
    const contenu=await avant.json();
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
    assert.deepEqual((await adminDb.getAll(...refs)).map(d=>d.get("enrolledCount")),[0,0,0,0]);
    const ancienne=await r.get();
    assert.equal(ancienne.get("status"),"cancelled");
    assert.equal(ancienne.get("paidAmount"),0);
    assert.equal((await action("inscrire_direct")).status,403);
    const apres=await lire();
    assert.equal(apres.status,200);
    assert.equal((await apres.json()).statutInscription,"annule_non_encaisse");
    assert.equal((await adminDb.collection("payments").get()).size,1);
    const resas=(await adminDb.collection("reservations").get()).docs;
    assert.equal(resas.filter(d=>d.get("status")==="cancelled").length,4);
    for(const nom of ["encaissements","cawl_sessions","invoice_audit","mail"])
      assert.ok((await adminDb.collection(nom).get()).empty,nom);
  }finally{await adminDb.terminate();}
});

import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { empreinteOuvertureBureau } from "../../src/lib/assistant-bureau-ouverture-recette";
import { test } from "node:test";
import { chromium, type Browser } from "@playwright/test";

const groupe = process.env.ASSISTANT_BUREAU_ECRAN_GROUPE === "1";
const direct=process.env.ASSISTANT_BUREAU_ECRAN_DIRECT === "1";
const planningSeul = process.env.ASSISTANT_BUREAU_ECRAN_PLANNING_SEUL === "1";
test(groupe ? "sur l’écran : vérifier, refuser une place devenue complète, inscrire les quatre jours puis annuler" : planningSeul ? "écran planning : deux consultations après inscription fictive" : direct ? "écran bureau réel : inscrire les quatre jours directement" : "écran bureau réel : préparer, retenir, libérer et inscrire sans encaisser", { timeout: 240_000 }, async () => {
  const projet = "demo-club-assistant";
  assert.equal(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, projet);
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:18080");
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:19099");
  const { adminAuth, adminDb } = await import("../../src/lib/firebase-admin");
  assert.equal(adminAuth.app.options.projectId, projet);
  const moteurLocal = "http://127.0.0.1:18186";
  let local = moteurLocal;
  const protégé = process.env.ASSISTANT_BUREAU_ECRAN_PROTEGE === "1";
  const cleAcces = randomUUID();
  const nomEntete = "x-recette-acces";
  const relais = protégé ? createServer((req, res) => {
    if (req.headers[nomEntete] !== cleAcces) {
      res.writeHead(401,{"Cache-Control":"no-store"}).end();
      return;
    }
    const headers = {...req.headers};
    delete headers[nomEntete];
    const url = new URL(moteurLocal);
    const cible = request({hostname:url.hostname,port:url.port,path:req.url,method:req.method,headers},upstream=>{
      res.writeHead(upstream.statusCode??502,upstream.headers); upstream.pipe(res);
    });
    cible.on("error",()=>{if(!res.headersSent)res.writeHead(502);res.end();});
    req.pipe(cible);
  }) : undefined;
  const viaRelais: typeof globalThis.fetch = (input, init) => {
    const headers = new Headers(init?.headers);
    if (protégé && typeof input === "string" && input.startsWith(local+"/")) headers.set(nomEntete,cleAcces);
    return globalThis.fetch(input,{...init,headers});
  };
  const fetch = viaRelais;
  const authLocal = "http://127.0.0.1:19099", journalLocal = "http://127.0.0.1:18080";
  const email = "assistant-recette-bureau@example.test", password = randomUUID();
  const agent = await adminAuth.createUser({ email, password, emailVerified: true });
  await adminAuth.setCustomUserClaims(agent.uid, { admin: true });
  const jours = [28, 29, 30, 31].map(j => ({ id: "atelier-" + j, date: "2099-12-" + j, startTime: "10:00", endTime: "12:00" }));
  const creneaux = jours.map(j => adminDb.collection("creneaux").doc(j.id));
  const titre = "Galop d’Or fictif", idCas = "atelier-bureau";
  const expiration = new Date(Date.now() + 30*60_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const enfant = { id: "cavalier-demo", firstName: "Prénom Fictif" };
  await adminDb.collection("families").doc("famille-demo").create({ parentName: "Famille Recette Fictive", children: [enfant] });
  await Promise.all(creneaux.map((r, i) => r.create({ ...jours[i], activityId: "stage-demo", activityTitle: titre,
    activityType: "stage", maxPlaces: 1, tvaTaux: 5.5, status: "planned", enrolled: [], enrolledCount: 0 })));
  const dossier = {
    source: "email", etat: "valide_par_bureau", validationNiveau: true, forfaitAnnuelVerifie: true,
    validateurUid: agent.uid, referenceDemande: "atelier-reference-fictive", familyId: "famille-demo",
    childId: enfant.id, titre, activiteId: "stage-demo", stageGroupId: "groupe-demo",
    jours, tarifNormalCentimes: 14400, tarifAccepteCentimes: 12240, valideJusquAu: expiration,
  };
  await adminDb.collection("assistant-bureau-autorisations").doc(idCas).create(dossier);
  if (groupe) {
    assert.ok(protégé && direct && !planningSeul);
    const maintenant = Date.now();
    await adminDb.collection("assistant-bureau-autorisations").doc(idCas).update({
      accordTransactionRecette: {reference:"accord-ecran-fictif", dossierId:idCas, projet, operateurUid:agent.uid,
        perimetre:"inscription_sans_encaissement", empreinte:empreinteOuvertureBureau(idCas,dossier),
        admissionOuverte:true, revoque:false, valideLe:maintenant-1000, expireLe:maintenant+20*60_000,
        annulationAutorisee:true, annulateurUid:agent.uid},
    });
  }
  const moteur = spawn(process.execPath, ["node_modules/next/dist/bin/next", process.env.ASSISTANT_BUREAU_ECRAN_BUILD==="1"?"start":"dev", "-H", "127.0.0.1", "-p", "18186"], {
    cwd: process.cwd(), env: { ...process.env, ASSISTANT_BUREAU_PILOTE: "1", ASSISTANT_BUREAU_RESERVATION_TEST: "1",
      ASSISTANT_BUREAU_DIRECT_TEST: direct ? "1" : "0", ASSISTANT_BUREAU_CASE_ID: idCas, ASSISTANT_BUREAU_OPERATEUR_UID: agent.uid, ASSISTANT_BUREAU_EXPIRE_A: expiration,
      NEXT_PUBLIC_DIAGNOSTIC_REPRISE_DEMO: "1", NEXT_PUBLIC_FIREBASE_API_KEY: "demo-key",
      NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: projet + ".firebaseapp.com", NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: projet + ".appspot.com",
      ...(protégé ? { ASSISTANT_BUREAU_MODE_RECETTE:"ouverture_nominative",
        ASSISTANT_BUREAU_EMPREINTE_RECETTE:empreinteOuvertureBureau(idCas,dossier),
        ASSISTANT_BUREAU_OUVERTURE_RECETTE:"1", ASSISTANT_BUREAU_OUVERTURE_EXPIRE_A:expiration } : {}),
      ...(groupe ? { ASSISTANT_BUREAU_CONTROLE_RECETTE:"1", ASSISTANT_BUREAU_VALIDATION_GROUPEE_RECETTE:"1",
        ASSISTANT_BUREAU_ACCORD_TRANSACTION_TEST:"1", ASSISTANT_BUREAU_SUIVI_DURABLE_TEST:"1",
        ASSISTANT_BUREAU_SORTIE_RECETTE:"1" } : {}),
      NEXT_TELEMETRY_DISABLED: "1" },
    stdio: ["ignore", "pipe", "pipe"], detached: true,
  });
  let messages = "", navigateur: Browser | undefined;
  const capturer = (s: Buffer) => { messages = (messages + s.toString()).slice(-8000); };
  moteur.stdout.on("data", capturer); moteur.stderr.on("data", capturer);
  try {
    for (let i=0; i<100 && moteur.exitCode===null && !/Ready in/.test(messages); i++)
      await new Promise(resolve => setTimeout(resolve, 400));
    assert.match(messages, /Ready in/);
    if (relais) {
      await new Promise<void>((ok, err)=>{relais.once("error",err).listen(0,"127.0.0.1",ok);});
      local = "http://127.0.0.1:"+(relais.address() as AddressInfo).port;
      for(const path of ["/espace-moniteur","/admin/assistant-inscription","/api/admin/assistant-dossier-bureau"]) {
        const refuse = await globalThis.fetch(local+path);
        assert.equal(refuse.status,401);
      }
      const sansSession=await fetch(local+"/api/admin/assistant-dossier-bureau");
      assert.equal(sansSession.status,401);
      assert.equal((await sansSession.json()).error,"Non authentifié");
    }
    navigateur = await chromium.launch({ executablePath: process.env.ASSISTANT_DEMO_CHROMIUM || "/usr/bin/chromium",
      args: ["--no-sandbox", "--disable-dev-shm-usage"] });
    const page = await navigateur.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    page.setDefaultTimeout(protégé ? 60_000 : 25_000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Runtime.enable");
    cdp.on("Runtime.exceptionThrown", ({ exceptionDetails:e }) =>
      console.log("Navigateur recette :",e.text, e.url || "(script de la page)",e.lineNumber,e.columnNumber,e.exception?.description?.split("\n")[0]));
    let renduEnBoucle = false;
    page.on("console", m => {
      if (m.type() !== "error") return;
      if (m.text().includes("Maximum update depth exceeded")) {
        if (!renduEnBoucle) console.log("Console recette : rendu en boucle");
        renduEnBoucle = true;
        return;
      }
      console.log("Console recette :",m.text().slice(0,200));
    });
    page.on("response", r => {
      const chemin = new URL(r.url()).pathname;
      if (["/espace-moniteur","/admin/assistant-inscription","/api/admin/assistant-dossier-bureau","/admin/paiements","/admin/planning"].includes(chemin))
        console.log("Recette", r.request().method(), chemin, r.status());
    });
    await page.route("**/*", route => [local, authLocal, journalLocal].some(o => route.request().url().startsWith(o + "/"))
      ? route.continue(protégé && route.request().url().startsWith(local+"/")
        ? {headers:{...route.request().headers(),[nomEntete]:cleAcces}} : undefined) : route.abort());
    await page.goto(local + "/espace-moniteur", { timeout: 90_000 });
    await page.getByPlaceholder("votre.email@exemple.fr").fill(email, { timeout: 40_000 });
    await page.locator("input[type=password]").fill(password);
    await page.getByRole("button", { name: "Se connecter", exact: true }).click();
    await page.waitForURL("**/admin/dashboard", { timeout: 90_000 });
    const connexionAdmin = await fetch(authLocal + "/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({ email, password, returnSecureToken:true }),
    });
    assert.equal(connexionAdmin.status,200);
    const tokenAdmin = (await connexionAdmin.json()).idToken;
    const verifierPlanning = async () => {
      const suivi: string[] = [];
      page.on("request", r => {
        if (/\/api\/(?:cron|ai|notifications|email|admin\/confirmation-stage)(?:[/-]|$)/.test(new URL(r.url()).pathname))
          suivi.push(r.url());
      });
      const avant = (await creneaux[0].get()).get("enrolled");
      await creneaux[0].update({ maxPlaces: 3, enrolledCount: 2, enrolled: [
        { childId:"ordinaire", familyId:"autre-famille", childName:"Cavalier Ordinaire", familyName:"Autre Famille" },
        ...avant,
      ] });
      const occupationAvant = await creneaux[0].get();
      const cheminPlanning = local + "/admin/planning?date=" + jours[0].date;
      for (let visite=0; visite<2; visite++) {
        await page.goto(cheminPlanning, {timeout: 90_000});
        await page.getByText(titre, {exact:true}).first().click({timeout:60_000});
        await page.getByRole("heading", { name: "Inscrits (2)", exact:true }).waitFor();
        await page.getByText("Prénom Fictif", {exact:true}).waitFor();
        assert.equal(await page.getByText("Prénom Fictif", {exact:true}).count(),1);
        assert.ok(await page.getByText("Cavalier Ordinaire", {exact:true}).count() >= 1);
        assert.equal(await page.getByText("Place retenue par le bureau", {exact:true}).count(),0);
      }
      assert.equal(renduEnBoucle,false,"Le planning ne doit pas boucler au rendu.");
      const occupationApres = await creneaux[0].get();
      assert.equal(occupationApres.updateTime?.toMillis(), occupationAvant.updateTime?.toMillis());
      assert.deepEqual(occupationApres.get("enrolled")[1], avant[0]);
      assert.deepEqual(suivi, []);
      return {occupationAvant, marqueurAvant: avant[0]};
    };
    if (planningSeul) {
      assert.ok(direct && protégé);
      const preparation = await fetch(local+"/api/admin/assistant-dossier-bureau",{
        method:"POST",headers:{Authorization:"Bearer "+tokenAdmin,"Content-Type":"application/json"},
        body:JSON.stringify({action:"preparer"}),
      });
      assert.equal(preparation.status,200);
      const inscription = await fetch(local+"/api/admin/assistant-dossier-bureau",{
        method:"POST",headers:{Authorization:"Bearer "+tokenAdmin,"Content-Type":"application/json"},
        body:JSON.stringify({action:"inscrire_direct"}),
      });
      console.log("Inscription fictive API", inscription.status);
      assert.equal(inscription.status,200);
      assert.equal((await adminDb.collection("payments").get()).size,1);
      assert.equal((await adminDb.collection("reservations").get()).size,4);
      await verifierPlanning();
      assert.ok((await adminDb.collection("mail").get()).empty);
      console.log("Deux consultations stables : 2 inscrits, nom fictif unique, créneau inchangé.");
      return;
    }
    const jetonPour = async (nom:string, claims:Record<string,boolean> = {}, uid?:string) => {
      const adresse = nom + "@example.test";
      const u = await adminAuth.createUser({ email:adresse, password, emailVerified:true, ...(uid ? { uid } : {}) });
      if (Object.keys(claims).length) await adminAuth.setCustomUserClaims(u.uid,claims);
      const connexion = await fetch(authLocal + "/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({ email:adresse, password, returnSecureToken:true }),
      });
      assert.equal(connexion.status,200);
      return (await connexion.json()).idToken as string;
    };
    if (direct) {
      const tokens = await Promise.all([
        jetonPour("autre-admin",{admin:true}), jetonPour("moniteur",{moniteur:true}),
        jetonPour("assistant-dedie",{admin:true,assistantDedie:true}), jetonPour("famille-sans-droits"),
      ]);
      for (const token of tokens) {
        const h = {Authorization:"Bearer "+token,"Content-Type":"application/json"};
        assert.equal((await fetch(local+"/api/admin/assistant-dossier-bureau",{headers:h})).status,403);
        const refus = await fetch(local+"/api/admin/assistant-dossier-bureau",{
          method:"POST",headers:h,body:JSON.stringify({action:"inscrire_direct"}),
        });
        assert.equal(refus.status,403);
      }
      for (const nom of ["assistant-bureau-dossiers","payments","reservations"])
        assert.ok((await adminDb.collection(nom).get()).empty,nom);
    }
    const testerBlocage = async (cible: string, origine: string) => {
      const r = await fetch(local + "/api/admin/inscrire-cavalier", {
        method:"POST", headers:{Authorization:"Bearer " + tokenAdmin, "Content-Type":"application/json"},
        body:JSON.stringify({ origine, creneauId:cible, childId:enfant.id, familyId:"famille-demo" }),
      });
      assert.equal(r.status,409);
      assert.equal((await r.json()).code,"conflit");
    };
    await page.goto(local + "/admin/assistant-inscription", { timeout: 90_000 });
    const section = page.getByRole("region", { name: "Inscription assistant · recette bureau" });
    if (groupe) {
      const verifier = section.getByRole("button", {name:"Vérifier le dossier",exact:true});
      const confirmer = section.getByRole("button", {name:"Valider les quatre matinées sans encaisser en test",exact:true});
      const compter = async () => (await adminDb.getAll(...creneaux)).map(s=>s.get("enrolledCount"));
      const aucuneEcriture = async () => {
        for (const nom of ["assistant-bureau-dossiers","payments","reservations","assistant-planning-inscrits","encaissements","invoice_audit","mail"])
          assert.ok((await adminDb.collection(nom).get()).empty,nom);
      };
      await verifier.click();
      await confirmer.waitFor();
      assert.equal(await section.getByRole("listitem").count(),4);
      assert.match(await section.innerText(),/122,40\s*€/);
      await aucuneEcriture();
      // Un autre cavalier prend la dernière place après le premier contrôle.
      await creneaux[3].update({enrolled:[{childId:"autre-fictif"}],enrolledCount:1});
      await confirmer.click();
      await section.getByRole("alert").getByText(/une des journées est complète/i).waitFor();
      assert.deepEqual(await compter(),[0,0,0,1]);
      await aucuneEcriture();
      await creneaux[3].update({enrolled:[],enrolledCount:0});
      await verifier.click();
      await confirmer.click();
      await section.getByText("Inscrit en test, commande non réglée.").waitFor();
      assert.deepEqual(await compter(),[1,1,1,1]);
      const paiements=await adminDb.collection("payments").get();
      assert.equal(paiements.size,1);
      const paiement=paiements.docs[0];
      assert.equal(paiement.get("totalTTC"),122.40);
      assert.equal(paiement.get("paidAmount"),0);
      assert.equal(paiement.get("invoiceNumber"),undefined);
      const reservations=await adminDb.collection("reservations").get();
      assert.equal(reservations.size,4);
      assert.deepEqual(reservations.docs.map(r=>r.get("date")).sort(),jours.map(j=>j.date));
      await page.reload();
      await section.getByRole("button",{name:"Relire une inscription de test",exact:true}).click();
      await section.getByText("Inscrit en test, commande non réglée.").waitFor();
      assert.equal((await adminDb.collection("payments").get()).size,1);
      assert.equal((await adminDb.collection("reservations").get()).size,4);
      await section.getByRole("button",{name:"Annuler l’inscription test",exact:true}).click();
      await section.getByRole("button",{name:"Confirmer l’annulation des quatre matinées",exact:true}).click();
      await section.getByText("Inscription annulée, sans paiement ni facture.").waitFor();
      assert.deepEqual(await compter(),[0,0,0,0]);
      assert.equal((await paiement.ref.get()).get("status"),"cancelled");
      assert.ok((await adminDb.collection("reservations").get()).docs.every(r=>r.get("status")==="cancelled"));
      for (const nom of ["encaissements","invoice_audit","mail"])
        assert.ok((await adminDb.collection(nom).get()).empty,nom);
      return;
    }
    await section.getByRole("button", { name: "Vérifier et préparer" }).click({ timeout: 45_000 });
    await section.getByText("Aucune place réservée.").waitFor();
    assert.match(await section.innerText(), /122,40\s*€/);
    assert.equal(await section.getByRole("listitem").count(), 4);
    const compte = async () => (await adminDb.getAll(...creneaux)).map(s=>s.get("enrolledCount"));
    const actionInitiale=direct ? "Inscrire sans encaisser en test" : "Retenir les quatre places en test";
    if(direct)assert.equal(await section.getByRole("button", {name:/Retenir les quatre/}).count(),0);
    await creneaux[3].update({ enrolled: [{childId:"autre-fictif"}], enrolledCount: 1 });
    await section.getByRole("button", { name: actionInitiale }).click();
    await section.getByRole("alert").getByText(/une des journées est complète/i).waitFor();
    assert.deepEqual(await compte(), [0,0,0,1]);
    for (const nom of ["payments", "reservations", "assistant-planning-inscrits"])
      assert.ok((await adminDb.collection(nom).get()).empty,nom);
    await creneaux[3].update({ enrolled: [], enrolledCount: 0 });
    await section.getByRole("button", { name: "Relire le dossier" }).click();
    if(direct){
      const api=local + "/api/admin/assistant-dossier-bureau";
      const post=()=>fetch(api,{method:"POST",
        headers:{Authorization:"Bearer "+tokenAdmin,"Content-Type":"application/json"},
        body:JSON.stringify({action:"inscrire_direct"})});
      const [a,b]=await Promise.all([post(),post(),section.getByRole("button",{name:actionInitiale}).click()]);
      assert.equal(a.status,200); assert.equal(b.status,200);
      const rejoues=[(await a.json()).rejoue,(await b.json()).rejoue];
      assert.ok(rejoues.some(r=>r===true));
      assert.ok((await adminDb.collection("assistant-bureau-dossiers").get()).docs.every(doc=>
        doc.get("statutInscription")==="inscrit_non_encaisse" && !doc.get("retenuLe") && !doc.get("expireRetenueMs")));
    } else {
      await section.getByRole("button", { name: "Retenir les quatre places en test" }).click();
      await section.getByText("Quatre places retenues, non encaissées.").waitFor();
      assert.deepEqual(await compte(), [1,1,1,1]);
      assert.doesNotMatch(await section.innerText(), /Prénom Fictif|cavalier-demo|famille-demo/);
      await creneaux[0].update({maxPlaces:3});
      for (const origine of ["planning-test", "montoir-test"]) await testerBlocage(jours[0].id, origine);
      assert.deepEqual(await compte(), [1,1,1,1]);
      await page.reload();
      await section.getByRole("button", { name: "Relire le dossier" }).click();
      await section.getByRole("button", { name: "Libérer les quatre places" }).click();
      await section.getByText("Les quatre places ont été libérées.").waitFor();
      assert.deepEqual(await compte(), [0,0,0,0]);
      await section.getByRole("button", { name: "Retenir les quatre places en test" }).click();
      await section.getByRole("button", { name: "Inscrire sans encaisser en test" }).click();
    }
    await section.getByText("Inscrit en test, commande non réglée.").waitFor();
    assert.deepEqual(await compte(), [1,1,1,1]);
    const commandes=await adminDb.collection("payments").get();
    assert.equal(commandes.size,1);
    const commande=commandes.docs[0];
    assert.equal(commande.get("totalTTC"),122.40);
    assert.equal(commande.get("paidAmount"),0);
    assert.equal(commande.get("status"),"pending");
    assert.equal(commande.get("invoiceNumber"),undefined);
    assert.equal(commande.get("items").length,1);
    assert.equal(commande.get("items")[0].priceHT,116.02);
    if (direct) {
      const tokenProprietaire = await jetonPour("proprietaire-recette",{},"famille-demo");
      const dateAvant = commande.updateTime?.toMillis();
      for (const token of [tokenAdmin,tokenProprietaire]) {
        const paiement = await fetch(local+"/api/cawl/checkout",{
          method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
          body:JSON.stringify({paymentId:commande.id,familyId:"famille-demo",items:[{priceInCents:12240}]}),
        });
        assert.equal(paiement.status,409);
        assert.equal((await paiement.json()).code,"BUREAU_SANS_ENCAISSEMENT");
      }
      const annuler = await fetch(local+"/api/annuler-reservation",{
        method:"POST",headers:{Authorization:"Bearer "+tokenProprietaire,"Content-Type":"application/json"},
        body:JSON.stringify({paymentId:commande.id}),
      });
      assert.equal(annuler.status,409);
      assert.equal((await annuler.json()).code,"BUREAU_SANS_ENCAISSEMENT");
      for (const route of ["admin/attribuer-numero-facture","admin/test-mit-charge",
        "admin/stage-acompte-recu","admin/recaler-commande","send-email"]) {
        const refus = await fetch(local+"/api/"+route,{
          method:"POST",headers:{Authorization:"Bearer "+tokenAdmin,"Content-Type":"application/json"},
          body:JSON.stringify({paymentId:commande.id,dryRun:true}),
        });
        assert.equal(refus.status,409,route);
        assert.equal((await refus.json()).code,"BUREAU_SANS_ENCAISSEMENT",route);
      }
      assert.equal((await commande.ref.get()).updateTime?.toMillis(),dateAvant);
      assert.deepEqual(await compte(),[1,1,1,1]);
    }
    const resas=await adminDb.collection("reservations").get();
    assert.equal(resas.size,4);
    assert.deepEqual(resas.docs.map(r=>r.get("date")).sort(),jours.map(j=>j.date));
    assert.ok(resas.docs.every(r=>r.get("paymentId")===commande.id&&r.get("priceTTC")===30.60));
    await page.reload();
    await section.getByRole("button", { name: "Relire le dossier" }).click();
    await section.getByText("Inscrit en test, commande non réglée.").waitFor();
    assert.equal((await adminDb.collection("payments").get()).size,1);
    assert.equal((await adminDb.collection("reservations").get()).size,4);
    for(const slot of await adminDb.getAll(...creneaux))
      assert.deepEqual(Object.keys(slot.get("enrolled")[0]),["occupationBureau"]);
    assert.doesNotMatch(await section.innerText(), /Prénom Fictif|cavalier-demo|famille-demo/);
    await page.goto(local + "/admin/paiements?tab=impayes", {timeout: 90_000});
    await page.getByText("Famille Recette Fictive", {exact:true}).first().waitFor({timeout:45_000});
    const carteBureau=page.getByRole("region",{name:"Inscription bureau sans encaissement"});
    await carteBureau.getByText("Inscription bureau · règlement et relances indisponibles ici").waitFor();
    assert.equal(await carteBureau.getByRole("button").count(),0);
    assert.match(await carteBureau.innerText(),/122[,.]40\s*€/);
    const impayes=await page.locator("main").innerText();
    assert.match(impayes, /122[,.]40\s*€/);
    assert.match(impayes, /Galop d’Or fictif/);
    const {occupationAvant, marqueurAvant} = await verifierPlanning();
    const projectionURL = local + "/api/admin/assistant-planning-inscrits?creneau=" + jours[0].id;
    assert.equal((await fetch(projectionURL)).status,401);
    const familleAuth = await adminAuth.createUser({ email:"famille-ordinaire@example.test", password, emailVerified:true });
    assert.ok(familleAuth.uid);
    const connexionFamille = await fetch(authLocal + "/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({ email:"famille-ordinaire@example.test", password, returnSecureToken:true }),
    });
    assert.equal(connexionFamille.status,200);
    const tokenFamille = (await connexionFamille.json()).idToken;
    const sortieFamille = await fetch(projectionURL, {headers:{Authorization:"Bearer " + tokenFamille}});
    assert.equal(sortieFamille.status,403);
    assert.doesNotMatch(await sortieFamille.text(), /Prénom Fictif/);
    const docFamille = await fetch(journalLocal + "/v1/projects/" + projet + "/databases/(default)/documents/creneaux/" + jours[0].id,
      {headers:{Authorization:"Bearer " + tokenFamille}});
    assert.equal(docFamille.status,200);
    const champsFamille = (await docFamille.json()).fields;
    const marqueurFamille = champsFamille.enrolled.arrayValue.values[1].mapValue.fields;
    assert.deepEqual(Object.keys(marqueurFamille), ["occupationBureau"]);
    assert.doesNotMatch(JSON.stringify(champsFamille), /Prénom Fictif|cavalier-demo|famille-demo|atelier-reference-fictive|122[,.]4/);
    const indexFamille = await fetch(journalLocal + "/v1/projects/" + projet + "/databases/(default)/documents/assistant-planning-inscrits/" +
      marqueurFamille.occupationBureau.stringValue, {headers:{Authorization:"Bearer " + tokenFamille}});
    assert.equal(indexFamille.status,403);
    const creneauChevauche = adminDb.collection("creneaux").doc("atelier-chevauchement");
    await creneauChevauche.create({ ...jours[0], id:creneauChevauche.id, startTime:"11:00", endTime:"12:30",
      activityId:"autre", activityTitle:"Cours fictif", activityType:"cours", maxPlaces:3,
      status:"planned", enrolled:[], enrolledCount:0 });
    for (const origine of ["planning-test", "montoir-test"]) {
      for (const cible of [jours[0].id, creneauChevauche.id]) await testerBlocage(cible, origine);
    }
    assert.equal((await creneaux[0].get()).updateTime?.toMillis(), occupationAvant.updateTime?.toMillis());
    assert.equal((await creneauChevauche.get()).get("enrolledCount"),0);
    const routeInscrire = local + "/api/admin/inscrire-cavalier";
    const autre = {id:"nouveau-fictif", firstName:"Nouveau Cavalier"};
    await adminDb.collection("families").doc("famille-autre").create({ children:[autre] });
    const ajoute = await fetch(routeInscrire, {
      method:"POST", headers:{Authorization:"Bearer " + tokenAdmin, "Content-Type":"application/json"},
      body:JSON.stringify({ origine:"montoir-test", creneauId:jours[0].id, childId:autre.id, familyId:"famille-autre" }),
    });
    assert.equal(ajoute.status,200);
    const apresAjout = (await creneaux[0].get()).get("enrolled");
    assert.equal(apresAjout.length,3);
    assert.deepEqual(apresAjout[1], marqueurAvant);
    assert.equal(apresAjout[0].childId,"ordinaire");
    const { doitDemanderSolde, doitRelancerSolde } = await import("../../src/lib/solde-stage-rappel");
    const payment = { stageDate:commande.get("stageDate"), dossierBureauSansEncaissement:commande.get("dossierBureauSansEncaissement"), totalTTC:commande.get("totalTTC"), paidAmount:commande.get("paidAmount"), status:commande.get("status"), familyEmail:"test@example.test" };
    assert.equal(doitDemanderSolde(payment, "2099-12-21", "2099-12-28"),false);
    assert.equal(doitDemanderSolde({ ...payment, dossierBureauSansEncaissement: undefined }, "2099-12-21", "2099-12-28"),true);
    assert.equal(doitRelancerSolde({ ...payment, soldeReminderSentAt:1 }, "2099-12-23", "2099-12-28", 3*86400000),false);
    assert.equal(doitRelancerSolde({ ...payment, dossierBureauSansEncaissement:undefined, soldeReminderSentAt:1 }, "2099-12-23", "2099-12-28", 3*86400000),true);
    for (const nom of ["encaissements", "stage_confirmations", "invoice_audit", "invoiceCounter", "mail", "cawl_sessions"])
      assert.ok((await adminDb.collection(nom).get()).empty, nom);
    if (direct) {
      const introuvable=await fetch(local+"/api/admin/assistant-reglement-bureau",{
        method:"POST",headers:{Authorization:"Bearer "+tokenAdmin,"Content-Type":"application/json"},
        body:JSON.stringify({action:"constater_cheque_fictif"}),
      });
      assert.equal(introuvable.status,404);
      assert.equal((await adminDb.collection("payments").get()).size,1);
      assert.equal((await adminDb.collection("reservations").get()).size,4);
      assert.ok((await adminDb.collection("encaissements").get()).empty);
    }
  } catch (e) {
    throw new Error(messages, { cause: e });
  } finally {
    relais?.closeAllConnections();
    relais?.close();
    await navigateur?.close();
    if (moteur.pid && moteur.exitCode===null) { try { process.kill(-moteur.pid,"SIGTERM"); } catch {} }
    await adminDb.terminate();
  }
});

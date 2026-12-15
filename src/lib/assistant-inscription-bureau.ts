import { configControleNominatif, configSuiviNominatif, configLectureSuiviNominatif, configAdmissionNominative, attestationAdmissionCorrespond, suspensionMaintenanceReelle, modeRecetteBureauCompatible, SOURCE_INSCRIPTION_REELLE } from "./assistant-bureau-controle-nominatif";
import { perimetreBureauRecette } from "@/lib/assistant-bureau-perimetre-recette";
import {createHash,randomUUID} from "node:crypto";
import {FieldValue} from "firebase-admin/firestore";
import {empreinteOuvertureBureau,ouvertureNominativeRecetteAutorisee} from "./assistant-bureau-ouverture-recette";
import {accesPiloteBureauAutorise} from "./assistant-bureau-isolation";
import {formatStageSchedule} from "./format-stage";
import {debutPremiereSeanceStage} from "./assistant-debut-stage";
import {chevauche,creneauxEnConflit,type CreneauHoraire} from "./conflit-horaire";

import {DUREE_RETENUE_BUREAU_MS,libererLotBureauSansCommande,relireLotBureau} from "./assistant-expiration-bureau";
import {annulerInscriptionBureauRecette,aUneReservationBloquanteRecette} from "./assistant-bureau-annulation-recette";
import {lireOccupationsBureau,refOccupationBureau} from "./assistant-occupation-bureau";

const id=(s:unknown):s is string=>typeof s==="string"&&/^[-_a-zA-Z0-9]{1,128}$/.test(s);
const cents=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>0;
const heure=(s:unknown)=>typeof s==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const refus=(raison:string)=>({ok:false,raison} as const);

/** Prépare un dossier interne sans inscrire, réserver, facturer ou notifier. */
export function preparerDossierBureauSansReservation(demandeId:string,jeton:string,date?:Date){
  return consulterDossier("preparer",demandeId,jeton,date);
}

/** Lecture du seul dossier armé côté serveur, avec contrôles actualisés. */
export function lireDossierBureauSansReservation(jeton:string,date?:Date){
  return consulterDossier("lire",process.env.ASSISTANT_BUREAU_CASE_ID??"",jeton,date);
}

/** Lecture du dossier autorisé, avec exactement la même vérification des places,
 * de la famille et des commandes que l'inscription directe de recette. */
export function verifierDossierNominatifSansEcriture(jeton:string) {
  const production=configControleNominatif();
  const recette=perimetreBureauRecette()&&process.env.ASSISTANT_BUREAU_CONTROLE_RECETTE==="1";
  if(!production&&!recette)return Promise.resolve(refus("indisponible"));
  const demande=production?.dossier??casConfigure();
  return consulterDossier("controle",demande,jeton);
}

export function validationGroupeeRecetteActive() {
  return perimetreBureauRecette()&&process.env.ASSISTANT_BUREAU_CONTROLE_RECETTE==="1"&&
    process.env.ASSISTANT_BUREAU_VALIDATION_GROUPEE_RECETTE==="1"&&
    process.env.ASSISTANT_BUREAU_DIRECT_TEST==="1"&&
    process.env.ASSISTANT_BUREAU_MODE_RECETTE==="ouverture_nominative"&&
    process.env.ASSISTANT_BUREAU_ACCORD_TRANSACTION_TEST==="1"&&
    process.env.ASSISTANT_BUREAU_SUIVI_DURABLE_TEST==="1";
}

/** Un seul geste après contrôle et uniquement dans la recette isolée. */
export function validerBureauApresControleRecette(jeton:string,confirmation:string) {
  if(!validationGroupeeRecetteActive()||!/^[a-f0-9]{64}$/.test(confirmation))
    return Promise.resolve(refus("indisponible"));
  return consulterDossier("valider_controle",casConfigure(),jeton,undefined,confirmation);
}

export function muterDossierNominatif(jeton:string,action:"confirmer"|"annuler",confirmation?:string){
  const cfg=action==="confirmer"?configAdmissionNominative():configSuiviNominatif();
  if(!cfg||(action==="confirmer"&&!/^[a-f0-9]{64}$/.test(confirmation??""))||
     (action==="annuler"&&(process.env.ASSISTANT_BUREAU_SORTIE_REEL!=="1"||!suspensionMaintenanceReelle())))
    return Promise.resolve(refus("indisponible"));
  return consulterDossier(action==="confirmer"?"valider_controle":"annuler",cfg.dossier,jeton,undefined,confirmation,true);
}
export function relireDossierNominatif(jeton:string,reference?:string){
  const cfg=configLectureSuiviNominatif(reference);
  if(!cfg)return Promise.resolve(refus("indisponible"));
  return consulterDossier("lire",cfg.dossier,jeton,undefined,undefined,true,reference!==undefined);
}

type Action = "valider_controle"|"controle"|"lire"|"preparer"|"retenir"|"liberer"|"inscrire"|"inscrire_direct"|"annuler";
const casConfigure=()=>process.env.ASSISTANT_BUREAU_CASE_ID??"";
export function actionDossierBureau(action:Exclude<Action,"lire"|"controle"|"valider_controle">,jeton:string,date?:Date){
  return consulterDossier(action,casConfigure(),jeton,date);
}

async function consulterDossier(action:Action,demandeId:string,jeton:string,dateRecette?:Date,confirmation?:string,operationReelle=false,lectureCiblee=false){
  const armement=configAdmissionNominative();
  const production=action==="controle"?configControleNominatif():!operationReelle?null:
    action==="valider_controle"?armement:
      action==="lire"&&lectureCiblee?configLectureSuiviNominatif(demandeId):configSuiviNominatif();
  if(operationReelle&&!production)return refus("indisponible");
  const sourceCommande=production?SOURCE_INSCRIPTION_REELLE:"assistant-bureau-recette";
  if((!production&&!perimetreBureauRecette())||!id(demandeId)||!jeton||jeton.length>10000)
    return refus("indisponible");
  const {adminAuth:auth,adminDb:db}=await import("./firebase-admin");
  if(auth.app.options.projectId!==(production?.projet??"demo-club-assistant")) return refus("indisponible");
  if(action==="inscrire_direct"&&process.env.ASSISTANT_BUREAU_DIRECT_TEST!=="1")return refus("indisponible");
  const operateur=await auth.verifyIdToken(jeton,true).catch(()=>null);
  if(!operateur||operateur.assistantDedie===true||operateur.service===true||
      operateur.admin!==true||operateur.email_verified!==true||
      !id(operateur.uid)||operateur.uid!==(production?.operateur??process.env.ASSISTANT_BUREAU_OPERATEUR_UID))
    return refus("interdit");

  const modeRecette=production?undefined:process.env.ASSISTANT_BUREAU_MODE_RECETTE;
  const accordTxActif=production?!!armement:process.env.ASSISTANT_BUREAU_ACCORD_TRANSACTION_TEST==="1";
  if(!modeRecetteBureauCompatible(!!production,modeRecette,accordTxActif))return refus("indisponible");
  const suiviActif=production?!!configSuiviNominatif():accordTxActif && process.env.ASSISTANT_BUREAU_SUIVI_DURABLE_TEST==="1";
  const suiviRef=db.collection(production?"assistant-bureau-suivis-reels":"assistant-bureau-suivis").doc(demandeId);
  const accesAdmission=(date:Date)=>accesPiloteBureauAutorise({
    caseId:production?.dossier??process.env.ASSISTANT_BUREAU_CASE_ID,
    operateurUid:production?.operateur??process.env.ASSISTANT_BUREAU_OPERATEUR_UID,
    expireA:production?.expireA??process.env.ASSISTANT_BUREAU_EXPIRE_A,
  },{caseId:demandeId,uid:operateur.uid,admin:true,emailVerified:true},date);
  const source=db.collection(production?"assistant-bureau-controles":"assistant-bureau-autorisations").doc(demandeId);
  const creneaux=db.collection("creneaux");
  return db.runTransaction(async tx=>{
    const date=dateRecette??new Date();
    // Le suivi ne permet ni de préparer un dossier ni de créer/rajouter une place.
    // Son lien est écrit avec la commande, pas construit à partir d'une demande éditable.
    if(suiviActif && (action==="lire"||action==="annuler")){
      const suivi=await tx.get(suiviRef);
      if(suivi.exists){
        const cle=suivi.get("dossierId"), reference=suivi.get("referenceAccord");
        if(demandeId!==(production?.dossier??casConfigure())||suivi.get("operateurUid")!==operateur.uid||
           typeof cle!=="string"||!(/^[a-f0-9]{64}$/).test(cle)||!id(reference))return refus("interdit");
        const dossier=await tx.get(db.collection("assistant-bureau-dossiers").doc(cle));
        const etat=dossier.get("statutInscription"), tarif=dossier.get("tarifAccepteCentimes");
        const calendrier=dossier.get("calendrier"), ids=dossier.get("creneauIds"), titre=dossier.get("titre");
        if(dossier.get("demandeId")!==demandeId||dossier.get("creePar")!==operateur.uid||
          (production&&dossier.get("sourceAdmission")!==SOURCE_INSCRIPTION_REELLE)||
          dossier.get("referenceAccordTransaction")!==reference||dossier.get("statutReglement")!=="non_encaisse"||
          (etat!=="inscrit_non_encaisse"&&etat!=="annule_non_encaisse")||!cents(tarif)||typeof titre!=="string"||
          !Array.isArray(ids)||ids.length!==4||!ids.every(id)||new Set(ids).size!==4||
          !Array.isArray(calendrier)||calendrier.length!==4)return refus("commande_a_verifier");
        const debut=debutPremiereSeanceStage(calendrier);
        if(debut===undefined)return refus("commande_a_verifier");
        const pId="assistant-bureau-"+cle;
        const [p,...r]=await tx.getAll(db.collection("payments").doc(pId),
          ...ids.map((_,i)=>db.collection("reservations").doc(pId+"-"+i)));
        const confirme=etat==="inscrit_non_encaisse";
        if(p.get("dossierBureauSansEncaissement")!==cle||p.get("source")!==sourceCommande||
           p.get("familyId")!==dossier.get("familyId")||p.get("totalTTC")!==tarif/100||p.get("paidAmount")!==0||
           p.get("status")!==(confirme?"pending":"cancelled")||
           r.some((v,i)=>v.get("source")!==sourceCommande||v.get("dossierBureauSansEncaissement")!==cle||v.get("paymentId")!==pId||v.get("creneauId")!==ids[i]||
             v.get("familyId")!==dossier.get("familyId")||v.get("childId")!==dossier.get("childId")||
             v.get("status")!==(confirme?"confirmed":"cancelled")))return refus("commande_a_verifier");
        const autoriserAnnulation=(production ? suspensionMaintenanceReelle() && process.env.ASSISTANT_BUREAU_SORTIE_REEL==="1" : process.env.ASSISTANT_BUREAU_SORTIE_RECETTE==="1") &&
          suivi.get("annulateurUid")===operateur.uid && suivi.get("annulationAutorisee")===true &&
          (!confirme||date.getTime()<debut);
        const rendre=(annule:boolean,rejoue:boolean)=>({ok:true as const,rejoue,dossierId:cle,
          dossier:{titre,calendrier:calendrier.map((j:{date:string;startTime:string;endTime:string})=>({
            date:j.date,startTime:j.startTime,endTime:j.endTime})),tarifCentimes:tarif,
            statutInscription:annule?"annule_non_encaisse" as const:"inscrit_non_encaisse" as const,
            statutReglement:"non_encaisse" as const,annulationDisponible:!lectureCiblee&&!annule&&autoriserAnnulation}});
        if(action==="lire")return rendre(!confirme,true);
        if(!autoriserAnnulation)return refus("validation_bureau_requise");
        const seances=await tx.getAll(...ids.map(i=>creneaux.doc(i)));
        const annulation=await annulerInscriptionBureauRecette(db,tx,dossier,seances,operateur.uid,!!production);
        return annulation==="a_verifier"?refus("commande_a_verifier"):rendre(true,annulation==="rejoue");
      }
    }
    if(production&&(action==="lire"||action==="annuler"))return refus("pas_de_dossier");
    if(!accesAdmission(date))return refus("interdit");
    const d=(await tx.get(source)).data();
    const jours=d?.jours;
    if(!d||d.source!=="email"||d.etat!=="valide_par_bureau"||d.validationNiveau!==true||d.forfaitAnnuelVerifie!==true||d.validateurUid!==operateur.uid||
       !id(d.validateurUid)||!id(d.referenceDemande)||!id(d.familyId)||!id(d.childId)||!id(d.stageGroupId)||!id(d.activiteId)||
       typeof d.titre!=="string"||!d.titre.trim()||
       !cents(d.tarifAccepteCentimes)||!cents(d.tarifNormalCentimes)||d.tarifAccepteCentimes>d.tarifNormalCentimes||
       !Array.isArray(jours)||jours.length!==4||!jours.every(j=>id(j?.id)&&typeof j.date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(j.date)&&
         heure(j.startTime)&&heure(j.endTime)&&j.startTime<j.endTime)||
       new Set(jours.map(j=>j.id)).size!==4||new Set(jours.map(j=>j.date)).size!==4)
      return refus("validation_bureau_requise");
    const empreinteDossier=empreinteOuvertureBureau(demandeId,{
      referenceDemande:d.referenceDemande,familyId:d.familyId,childId:d.childId,
      stageGroupId:d.stageGroupId,activiteId:d.activiteId,titre:d.titre,jours,
      tarifNormalCentimes:d.tarifNormalCentimes,tarifAccepteCentimes:d.tarifAccepteCentimes,
      validateurUid:d.validateurUid,valideJusquAu:d.valideJusquAu,
    });
    if(production&&(empreinteDossier!==production.empreinte||d.perimetre!=="controle_sans_ecriture"))
      return refus("validation_bureau_requise");
    const actionOuverture=action==="valider_controle"?"inscrire_direct":action;
    const ouvertureConfig={
      ouverte:process.env.ASSISTANT_BUREAU_OUVERTURE_RECETTE,
      sortie:process.env.ASSISTANT_BUREAU_SORTIE_RECETTE,
      empreinte:process.env.ASSISTANT_BUREAU_EMPREINTE_RECETTE,
      expireA:process.env.ASSISTANT_BUREAU_OUVERTURE_EXPIRE_A,
    };
    if(modeRecette==="ouverture_nominative"&&action!=="controle"&&action!=="lire" &&
       !ouvertureNominativeRecetteAutorisee(ouvertureConfig,actionOuverture,empreinteDossier,date))
      return refus("validation_bureau_requise");
    // Ce document serveur a déjà été lu dans la transaction. Un retrait
    // concurrent oblige Firestore à départager les opérations au commit.
    const attestationOK=!!armement&&attestationAdmissionCorrespond(d.protectionAdmission,armement.revisionRegles);
    const accordTx=production?d.accordAdmissionNominative:d.accordTransactionRecette;
    const accordLie=accordTxActif&&(!production||attestationOK)&&id(accordTx?.reference)&&accordTx?.dossierId===demandeId&&
      accordTx?.projet===auth.app.options.projectId&&accordTx?.operateurUid===operateur.uid&&
      accordTx?.perimetre==="inscription_sans_encaissement"&&accordTx?.empreinte===empreinteDossier&&
      (!production||(accordTx.annulationAutorisee===true&&accordTx.annulateurUid===operateur.uid));
    const accordAdmission=(maintenant:number)=>accordLie&&accordTx.admissionOuverte===true&&
      accordTx.revoque===false&&Number.isSafeInteger(accordTx.valideLe)&&Number.isSafeInteger(accordTx.expireLe)&&
      accordTx.valideLe>0&&accordTx.expireLe-accordTx.valideLe<=30*60_000&&
      maintenant>=accordTx.valideLe&&maintenant<accordTx.expireLe;
    if(accordTxActif&&action!=="controle"&&action!=="lire"&&action!=="annuler"&&
       (!["preparer","inscrire_direct","valider_controle"].includes(action)||!accordAdmission(date.getTime())))
      return refus("validation_bureau_requise");
    const premier=debutPremiereSeanceStage(jours);
    if(action!=="liberer"&&(premier===undefined||premier<=date.getTime()||!(Date.parse(d.valideJusquAu)>date.getTime())))
      return refus("demande_expiree");

    const cle=createHash("sha256").update(d.referenceDemande).digest("hex");
    const signature=createHash("sha256").update(JSON.stringify([d.familyId,d.childId,d.stageGroupId,d.activiteId,d.titre,jours,
      d.tarifAccepteCentimes,d.tarifNormalCentimes,d.validateurUid])).digest("hex");
    const inscription=db.collection("assistant-bureau-dossiers").doc(cle);
    const [existant, famille,...seances]=await tx.getAll(inscription,db.collection("families").doc(d.familyId),...jours.map(j=>creneaux.doc(j.id)));
    const enfants:unknown=famille.get("children");
    const enfant=Array.isArray(enfants)?enfants.find(c=>c?.id===d.childId):null;
    if(!famille.exists||famille.get("status")==="merged"||typeof enfant?.firstName!=="string"||!enfant.firstName.trim())
      return refus("cavalier_a_verifier");
    const calendrier=(jours as {date:string;startTime:string;endTime:string}[])
      .map(j=>({date:j.date,startTime:j.startTime,endTime:j.endTime})).sort((a,b)=>a.date.localeCompare(b.date));
    const ids=jours.map(j=>j.id) as string[];
    const resultat=(statutInscription:"aucune_place_reservee"|"places_retenues"|"inscrit_non_encaisse"|"annule_non_encaisse",rejoue:boolean)=>({
      ok:true,rejoue,dossierId:cle,
      dossier:{titre:d.titre as string,calendrier,tarifCentimes:d.tarifAccepteCentimes as number,
        statutInscription,statutReglement:"non_encaisse"}
    } as const);
    const indexRef=refOccupationBureau(db,d.childId);
    if(existant.exists&&(existant.get("signature")!==signature||
        existant.get("tarifAccepteCentimes")!==d.tarifAccepteCentimes))
      return refus("rejeu_a_verifier");
    if(action==="controle"&&existant.exists)return refus("commande_a_verifier");
    const confirmationCourante=()=>createHash("sha256").update(JSON.stringify([
      "confirmation-bureau-v1",sourceCommande,empreinteDossier,accordTx?.reference,accordTx?.expireLe,operateur.uid,
      ...seances.map(s=>[s.id,s.updateTime?.seconds,s.updateTime?.nanoseconds]),
    ])).digest("hex");
    if(action==="valider_controle"&&existant.exists){
      // Permet seulement de relire le reçu du même geste ; jamais de retenter
      // en créant d'autres places ou une deuxième commande.
      if(existant.get("confirmationControle")!==confirmation || existant.get("statutInscription")!=="inscrit_non_encaisse")
        return refus("commande_a_verifier");
    }
    const etat=existant.get("statutInscription");
    const paiementRef=db.collection("payments").doc("assistant-bureau-"+cle);
    const reservations=db.collection("reservations");
    const reservationRefs=ids.map((_,i)=>reservations.doc("assistant-bureau-"+cle+"-"+i));
    const montant=d.tarifAccepteCentimes/100;
    const etatReglement=existant.get("statutReglement");
    if (etatReglement==="regle_cheque_recette") {
      if (action!=="lire" || etat!=="inscrit_non_encaisse") return refus("commande_a_verifier");
      const [commande, ...resas] = await tx.getAll(paiementRef,...reservationRefs);
      if (commande.get("dossierBureauSansEncaissement")!==cle || commande.get("familyId")!==d.familyId ||
          commande.get("status")!=="paid" || commande.get("paymentMode")!=="cheque" ||
          commande.get("totalTTC")!==montant || commande.get("paidAmount")!==montant ||
          typeof commande.get("invoiceNumber")!=="string" ||
          resas.some((r,i)=>r.get("paymentId")!==paiementRef.id || r.get("creneauId")!==ids[i] ||
            r.get("status")!=="confirmed")) return refus("commande_a_verifier");
      const r=resultat("inscrit_non_encaisse",true);
      return {...r,dossier:{...r.dossier,statutReglement:"regle_cheque_recette" as const}};
    }
    if(existant.exists && etatReglement!=="non_encaisse") return refus("rejeu_a_verifier");
    if(action==="annuler"||etat==="annule_non_encaisse"){
      if(action==="lire")return resultat("annule_non_encaisse",true);
      if(action!=="annuler")return refus("commande_annulee");
      if(accordTxActif&&(!accordLie||accordTx.annulationAutorisee!==true||
        accordTx.annulateurUid!==operateur.uid||
        existant.get("referenceAccordTransaction")!==accordTx.reference))return refus("validation_bureau_requise");
      if(!accesPiloteBureauAutorise({caseId:demandeId,operateurUid:process.env.ASSISTANT_BUREAU_OPERATEUR_UID,
        expireA:process.env.ASSISTANT_BUREAU_EXPIRE_A},
        {caseId:demandeId,uid:operateur.uid,admin:operateur.admin===true,emailVerified:operateur.email_verified===true},
        dateRecette??new Date())) return refus("interdit");
      const annulation=await annulerInscriptionBureauRecette(db,tx,existant,seances,operateur.uid);
      return annulation==="a_verifier"?refus("commande_a_verifier"):resultat("annule_non_encaisse",annulation==="rejoue");
    }
    const tvaLot=()=>{
      const taux=seances[0].get("tvaTaux");
      return typeof taux==="number"&&[0,2.1,5.5,10,20].includes(taux)&&seances.every(s=>s.get("tvaTaux")===taux)?taux:null;
    };
    const metaDossier={signature,demandeId,referenceDemande:d.referenceDemande,familyId:d.familyId,childId:d.childId,
      creneauIds:ids,tarifNormalCentimes:d.tarifNormalCentimes,tarifAccepteCentimes:d.tarifAccepteCentimes,
      statutReglement:"non_encaisse",titre:d.titre,calendrier,creePar:operateur.uid,creeLe:FieldValue.serverTimestamp()};
    const enregistrerInscription=(marqueurs:string[],direct=false)=>{
      if(accordTxActif&&!accordAdmission(dateRecette?.getTime()??Date.now()))
        return refus("validation_bureau_requise");
      if(suiviActif && (!direct || !accordLie))return refus("validation_bureau_requise");
      const tva=tvaLot();
      if(tva===null)return refus("tarif_a_verifier");
      const stageKey=d.titre+"_"+calendrier[0].date;
      const childName=[enfant.firstName,enfant.lastName].filter(n=>typeof n==="string").join(" ").trim();
      const parent=famille.get("parentName");
      const identite={familyId:d.familyId, familyName:typeof parent==="string"?parent:"", childId:d.childId, childName};
      tx.create(paiementRef,{ orderId:(production?"BUREAU-":"BUREAU-TEST-")+cle.slice(0,20),
        familyId:identite.familyId,familyName:identite.familyName,
        items:[{...identite,activityId:d.activiteId,activityTitle:d.titre,activityType:"stage",
          creneauId:ids[0],creneauIds:ids,stageKey,stageDates:calendrier,stageSchedule:formatStageSchedule(calendrier),
          priceHT:Math.round(d.tarifAccepteCentimes/(1+tva/100))/100,tva,priceTTC:montant}],
        stageDate:calendrier[0].date,stageTitle:d.titre,totalTTC:montant,paidAmount:0,
        status:"pending",paymentMode:"",paymentRef:"",source:sourceCommande,
        dossierBureauSansEncaissement:cle,date:FieldValue.serverTimestamp(),
      });
      const base=Math.floor(d.tarifAccepteCentimes/4), reste=d.tarifAccepteCentimes%4;
      for(const [i,j] of jours.entries()){
        tx.create(db.collection("assistant-planning-inscrits").doc(marqueurs[i]), {
          creneauId: ids[i], reservationId: reservationRefs[i].id,
        });
        tx.create(reservationRefs[i],{...identite,activityTitle:d.titre,activityType:"stage",
          creneauId:ids[i],date:j.date,startTime:j.startTime,endTime:j.endTime,
          priceTTC:(base+(i<reste?1:0))/100,paymentId:paiementRef.id,status:"confirmed",
          source:sourceCommande,dossierBureauSansEncaissement:cle,createdAt:FieldValue.serverTimestamp()});
      }
      const resultatDossier={statutInscription:"inscrit_non_encaisse",marqueurs,inscritLe:FieldValue.serverTimestamp(),
        ...(accordTxActif?{referenceAccordTransaction:accordTx.reference}:{})};
      if(action==="valider_controle")
        tx.create(inscription,{...metaDossier,...resultatDossier,confirmationControle:confirmation,sourceAdmission:sourceCommande});
      else tx.update(inscription,{...resultatDossier,expireRetenueMs:FieldValue.delete()});
      if(suiviActif)tx.create(suiviRef,{dossierId:cle,operateurUid:operateur.uid,
        referenceAccord:accordTx.reference,annulationAutorisee:accordTx.annulationAutorisee===true&&
          accordTx.annulateurUid===operateur.uid,annulateurUid:operateur.uid,creeLe:FieldValue.serverTimestamp()});
      if(suiviActif)for(const [i,creneauId] of ids.entries()){
        tx.create(db.collection("assistant-creneau-bureau-verrous").doc(creneauId),
          {dossierId:cle,marqueur:marqueurs[i]});
      }
      if(direct)occuperCreneaux(marqueurs);
      return resultat("inscrit_non_encaisse",false);
    };
    function occuperCreneaux(marqueurs:string[]){
      for(const [i,s] of seances.entries()){
        const enrolled=[...s.get("enrolled"),{occupationBureau:marqueurs[i]}];
        tx.update(s.ref,{enrolled,enrolledCount:enrolled.length});
      }
      tx.create(indexRef,{dossierId:cle,places:ids.map((id,i)=>({id,marqueur:marqueurs[i]}))});
    }
    if(etat==="places_retenues"||etat==="inscrit_non_encaisse"){
      const lot=await relireLotBureau(db,tx,existant,seances);
      if(!lot)return refus("rejeu_a_verifier");
      const {marqueurs,restants}=lot;
      if(action==="liberer"&&etat==="inscrit_non_encaisse")return refus("commande_a_verifier");
      if(action==="liberer"){
        if (!await libererLotBureauSansCommande(db, tx, existant, seances, lot, "manuelle"))
          return refus("commande_a_verifier");
        return resultat("aucune_place_reservee",false);
      }
      if(etat==="places_retenues"&&action==="inscrire_direct")return refus("occupation_bureau");
      if(etat==="places_retenues"){
        const expire=existant.get("expireRetenueMs");
        if(!Number.isSafeInteger(expire)||expire<=0)return refus("rejeu_a_verifier");
        if(date.getTime()>=expire)return refus("retenue_expiree");
      }
      if(seances.some((s,i)=>{
        const c=s.data(), j=jours[i];
        return !c||c.activityType!=="stage"||c.activityId!==d.activiteId||c.activityTitle!==d.titre||
          (c.stageGroupId!=null&&c.stageGroupId!==d.stageGroupId)||c.date!==j.date||
          c.startTime!==j.startTime||c.endTime!==j.endTime||c.annule===true||c.cancelled===true||
          (c.status!=null&&c.status!=="planned")||c.surDemande===true;
      }))return refus("planning_modifie");
      if(etat==="inscrit_non_encaisse"||action==="inscrire"){
        const [paiement,...journees]=await tx.getAll(paiementRef,...reservationRefs);
        if(etat==="inscrit_non_encaisse"){
          if(accordTxActif&&action!=="lire"&&existant.get("referenceAccordTransaction")!==accordTx.reference)
            return refus("rejeu_a_verifier");
          if(!paiement.exists||paiement.get("familyId")!==d.familyId||paiement.get("totalTTC")!==montant||
             paiement.get("status")!=="pending"||paiement.get("paidAmount")!==0||
             paiement.get("dossierBureauSansEncaissement")!==cle||
             journees.some((r,i)=>!r.exists||r.get("creneauId")!==ids[i]||r.get("paymentId")!==paiementRef.id||
               r.get("familyId")!==d.familyId||r.get("childId")!==d.childId||r.get("status")!=="confirmed"))
            return refus("rejeu_a_verifier");
          return resultat("inscrit_non_encaisse",true);
        }
        const commandes=await tx.get(db.collection("payments").where("familyId","==",d.familyId)
          .where("status","in",["pending","partial"]).limit(1));
        if(paiement.exists||journees.some(r=>r.exists)||!commandes.empty)return refus("commande_a_verifier");
        for(const [i,s] of seances.entries()){
          const autres=restants[i]!;
          if(!cents(s.get("maxPlaces"))||autres.length>=s.get("maxPlaces"))return refus("complet");
          if(autres.some(e=>e!=null&&typeof e==="object"&&"childId" in e&&e.childId===d.childId))return refus("deja_present");
          const j=jours[i];
          const memeJour=await tx.get(creneaux.where("date","==",j.date).limit(301));
          const horaires=memeJour.docs.map(x=>({...x.data(),id:x.id} as CreneauHoraire));
          if(memeJour.size>=301||creneauxEnConflit(d.childId,j,horaires,ids).length)
            return refus("conflit");
          if(await aUneReservationBloquanteRecette(db,tx,{childId:d.childId,creneauId:ids[i],familyId:d.familyId}))return refus("deja_present");
          const priorite=s.get("waitlistHold");
          if(priorite!=null&&(!Number.isFinite(Date.parse(priorite.until))||
             (Date.parse(priorite.until)>date.getTime()&&(priorite.familyId!==d.familyId||priorite.childId!==d.childId))))
            return refus("priorite_attente");
        }
        // Une tentative relancée ou ralentie ne prolonge pas son délai.
        if ((dateRecette?.getTime() ?? Date.now()) >= existant.get("expireRetenueMs"))
          return refus("retenue_expiree");
        return enregistrerInscription(marqueurs);
      }
      return resultat("places_retenues",true);
    }
    if(existant.exists&&existant.get("statutInscription")!=="aucune_place_reservee")
      return refus("rejeu_a_verifier");
    if(!existant.exists&&(action==="lire"||action==="retenir"||action==="liberer"||action==="inscrire"||action==="inscrire_direct"))
      return refus("pas_de_dossier");
    if(action==="liberer")return resultat("aucune_place_reservee",true);
    if(action==="inscrire")return refus("retenue_requise");
    if (suiviActif && (action === "controle" || action === "valider_controle")) {
      // Un verrou reste propre à son dossier. Lire les quatre avant toute
      // écriture et conserver tx.create pour la garantie d'unicité.
      const verrous = await tx.getAll(...ids.map(id => db.collection("assistant-creneau-bureau-verrous").doc(id)));
      if (verrous.some(v => v.exists)) return refus("creneau_bureau_protege");
    }
    const commandes=await tx.get(db.collection("payments").where("familyId","==",d.familyId)
      .where("status","in",["pending","partial"]).limit(1));
    if(!commandes.empty)return refus("commande_a_verifier");
    const occupations=await lireOccupationsBureau(db,tx,d.childId);
    // Le premier lot ne superpose pas deux dossiers privés pour le même cavalier.
    if((action==="controle"||action==="valider_controle"||action==="retenir"||action==="inscrire_direct")&&occupations.length)return refus("occupation_bureau");

    for(const [i,s] of seances.entries()){
      const c=s.data(), j=jours[i];
      if(!c||c.activityType!=="stage"||c.activityId!==d.activiteId||c.activityTitle!==d.titre||
         (c.stageGroupId!=null&&c.stageGroupId!==d.stageGroupId)||c.date!==j.date||c.startTime!==j.startTime||c.endTime!==j.endTime||
         c.annule===true||c.cancelled===true||(c.status!=null&&c.status!=="planned")||c.surDemande===true)
        return refus("planning_modifie");
      if(c.waitlistHold!=null&&(!Number.isFinite(Date.parse(c.waitlistHold.until))||
         (Date.parse(c.waitlistHold.until)>date.getTime()&&(c.waitlistHold.familyId!==d.familyId||c.waitlistHold.childId!==d.childId))))
        return refus("priorite_attente");
      if(!cents(c.maxPlaces)||!Array.isArray(c.enrolled)||c.assistantPrisesAtelier?.length||
         (c.enrolledCount!=null&&c.enrolledCount!==c.enrolled.length))return refus("capacite_a_verifier");
      if(occupations.some(o=>o.id===s.id||chevauche(o,c)))return refus("occupation_bureau");
      if(c.enrolled.some(e=>e?.childId===d.childId))return refus("deja_present");
      if(c.enrolled.length>=c.maxPlaces)return refus("complet");
      const memeJour=await tx.get(creneaux.where("date","==",j.date).limit(301));
      const autres=memeJour.docs.map(x=>({...x.data(),id:x.id} as CreneauHoraire));
      if(memeJour.size>=301||creneauxEnConflit(d.childId,{...c,id:s.id} as CreneauHoraire,autres,ids).length)
        return refus("conflit");
    }
    if(action==="lire")return resultat("aucune_place_reservee",true);
    if(action==="controle"||action==="valider_controle"||action==="inscrire_direct"){
      const [paiement,...journees]=await tx.getAll(paiementRef,...reservationRefs);
      if(paiement.exists||journees.some(r=>r.exists))return refus("commande_a_verifier");
      for(const creneauId of ids){
        if(await aUneReservationBloquanteRecette(db,tx,{childId:d.childId,creneauId:creneauId,familyId:d.familyId}))return refus("deja_present");
      }
      if((dateRecette?.getTime()??Date.now())>=Math.min(premier!,Date.parse(d.valideJusquAu),
        Date.parse((production?.expireA??process.env.ASSISTANT_BUREAU_EXPIRE_A)!)))return refus("demande_expiree");
      if(action==="controle"){
        if(tvaLot()===null)return refus("tarif_a_verifier");
        const r=resultat("aucune_place_reservee",false);
        if(production&&attestationOK&&accordAdmission(date.getTime()))
          return {...r,dossier:{...r.dossier,confirmationNominative:confirmationCourante()}};
        if(!production&&validationGroupeeRecetteActive()&&accordAdmission(date.getTime())&&
           ouvertureNominativeRecetteAutorisee(ouvertureConfig,"inscrire_direct",empreinteDossier,date))
          return {...r,dossier:{...r.dossier,confirmationRecette:confirmationCourante()}};
        return r;
      }
      if(action==="valider_controle"&&confirmation!==confirmationCourante())return refus("controle_perime");
      return enregistrerInscription(ids.map(()=>randomUUID()),true);
    }
    if(action==="retenir"){
      const marqueurs=ids.map(()=>randomUUID());
      occuperCreneaux(marqueurs);
      const expireRetenueMs=Math.min(date.getTime()+DUREE_RETENUE_BUREAU_MS, premier!,
        Date.parse(d.valideJusquAu), Date.parse(process.env.ASSISTANT_BUREAU_EXPIRE_A!));
      if(!Number.isSafeInteger(expireRetenueMs)||expireRetenueMs<=date.getTime())
        throw new Error("Échéance de retenue invalide");
      tx.update(inscription,{statutInscription:"places_retenues",marqueurs,expireRetenueMs,retenuLe:FieldValue.serverTimestamp()});
      return resultat("places_retenues",false);
    }
    if(existant.exists)return resultat("aucune_place_reservee",true);
    tx.create(inscription,{...metaDossier,statutInscription:"aucune_place_reservee"});
    return resultat("aucune_place_reservee",false);
  },action==="controle"||(operationReelle&&action==="lire")?{readOnly:true}:undefined);
}

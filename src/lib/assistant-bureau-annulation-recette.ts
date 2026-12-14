import { configSuiviNominatif, suspensionMaintenanceReelle, SOURCE_INSCRIPTION_REELLE } from "./assistant-bureau-controle-nominatif";
import { FieldValue, type DocumentSnapshot, type Firestore, type Transaction } from "firebase-admin/firestore";
import { relireLotBureau } from "./assistant-expiration-bureau";

const refsCompta = ["encaissements","invoice_audit","cawl_sessions","payment_declarations","cawl_confirmations"];
async function contientTraceDeReglement(db:Firestore,tx:Transaction,paymentId:string){
  for(const nom of refsCompta)
    if(!(await tx.get(db.collection(nom).where("paymentId","==",paymentId).limit(1))).empty)return true;
  return false;
}
const montantNul = (p:DocumentSnapshot) => p.get("paidAmount")===0 && !p.get("invoiceNumber") &&
  !p.get("invoiceDate") && !p.get("paymentRef") && !p.get("paymentMode") && !p.get("cawlHostedCheckoutId");

/** L'appelant a vérifié le projet, les deux émulateurs et l'accord nominatif. */
export async function annulerInscriptionBureauRecette(
  db: Firestore, tx: Transaction, dossier: DocumentSnapshot, seances: DocumentSnapshot[], uid: string, reel = false,
): Promise<"annule"|"rejoue"|"a_verifier"> {
  const prod=reel?configSuiviNominatif():null;
  if(reel ? (!prod || uid!==prod.operateur || dossier.get("demandeId")!==prod.dossier ||
    dossier.get("sourceAdmission")!==SOURCE_INSCRIPTION_REELLE || !suspensionMaintenanceReelle() || process.env.ASSISTANT_BUREAU_SORTIE_REEL!=="1")
    : (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID!=="demo-club-assistant" ||
       process.env.FIRESTORE_EMULATOR_HOST!=="127.0.0.1:18080" ||
       process.env.FIREBASE_AUTH_EMULATOR_HOST!=="127.0.0.1:19099")) return "a_verifier";
  const source=reel?SOURCE_INSCRIPTION_REELLE:"assistant-bureau-recette";
  const etat=dossier.get("statutInscription"), famille=dossier.get("familyId"), enfant=dossier.get("childId");
  const marqueurs:unknown=dossier.get("marqueurs"), ids:unknown=dossier.get("creneauIds");
  if(!["inscrit_non_encaisse","annule_non_encaisse"].includes(etat) || dossier.get("statutReglement")!=="non_encaisse" ||
     !Array.isArray(ids)||ids.length!==4||new Set(ids).size!==4||seances.length!==4||seances.some((s,i)=>s.id!==ids[i])||
     !Array.isArray(marqueurs)||marqueurs.length!==4||new Set(marqueurs).size!==4||
     !marqueurs.every(v=>typeof v==="string"&&/^[-_a-zA-Z0-9]{1,128}$/.test(v))) return "a_verifier";
  const id="assistant-bureau-"+dossier.id, ref=db.collection("payments").doc(id);
  const [p,...projections]=await tx.getAll(ref,...marqueurs.map(m=>db.collection("assistant-planning-inscrits").doc(m)));
  const snap=await tx.get(db.collection("reservations").where("paymentId","==",id).limit(5));
  const map=new Map(snap.docs.map(d=>[d.id,d]));
  const jours=ids.map((_,i)=>map.get(id+"-"+i));
  const items=p.get("items");
  if(!p.exists||p.get("source")!==source||p.get("dossierBureauSansEncaissement")!==dossier.id||
     p.get("familyId")!==famille||p.get("totalTTC")!==dossier.get("tarifAccepteCentimes")/100||!montantNul(p)||
     !Array.isArray(items)||items.length!==1||items[0]?.childId!==enfant||
     !Array.isArray(items[0]?.creneauIds)||items[0].creneauIds.length!==4||
     items[0].creneauIds.some((v:unknown,i:number)=>v!==ids[i])||snap.size!==4||
     jours.some((r,i)=>!r||r.get("creneauId")!==ids[i]||r.get("familyId")!==famille||r.get("childId")!==enfant||
       r.get("source")!==source||r.get("dossierBureauSansEncaissement")!==dossier.id)||
     await contientTraceDeReglement(db,tx,id)) return "a_verifier";
  if(etat==="annule_non_encaisse") return p.get("status")==="cancelled"&&p.get("annuleParBureau")===uid&&
    jours.every(r=>r?.get("status")==="cancelled")&&projections.every(x=>!x.exists)&&
    seances.every((s,i)=>Array.isArray(s.get("enrolled"))&&
      !s.get("enrolled").some((x: {occupationBureau?: string})=>x?.occupationBureau===marqueurs[i])) ? "rejoue" : "a_verifier";
  if(p.get("status")!=="pending"||jours.some(r=>r!.get("status")!=="confirmed")||
    projections.some((v,i)=>v.get("creneauId")!==ids[i]||v.get("reservationId")!==jours[i]!.id)) return "a_verifier";
  const lot=await relireLotBureau(db,tx,dossier,seances);
  if(!lot)return "a_verifier";
  const verrous=await tx.getAll(...ids.map(i=>db.collection("assistant-creneau-bureau-verrous").doc(i)));
  if((reel&&verrous.some(v=>!v.exists))||verrous.some((v,i)=>v.exists&&(v.get("dossierId")!==dossier.id||v.get("marqueur")!==marqueurs[i]))||
     (verrous.some(v=>v.exists)&&verrous.some(v=>!v.exists)))return "a_verifier";
  const date=FieldValue.serverTimestamp();
  for(const [i,s] of seances.entries()){
    tx.update(s.ref,{enrolled:lot.restants[i],enrolledCount:lot.restants[i].length});
    tx.update(jours[i]!.ref,{status:"cancelled",annuleParBureau:uid,cancelledAt:date});
    tx.delete(projections[i].ref);
    if(verrous[i].exists)tx.delete(verrous[i].ref);
  }
  tx.delete(lot.indexRef);
  tx.update(ref,{status:"cancelled",annuleParBureau:uid,cancelledAt:date});
  tx.update(dossier.ref,{statutInscription:"annule_non_encaisse",annulePar:uid,annuleLe:date});
  return "annule";
}

/** Uniquement une annulation de bureau cohérente peut être ignorée au moment
 * d'une nouvelle autorisation. Toute ligne active ou inconnue bloque. */
export async function aUneReservationBloquanteRecette(db: Firestore,tx:Transaction,o:{childId:string;creneauId:string;familyId:string}){
  const traces=await tx.get(db.collection("reservations").where("childId","==",o.childId).where("creneauId","==",o.creneauId).limit(21));
  if(traces.size>=21)return true;
  for(const r of traces.docs){
    const cle=r.get("dossierBureauSansEncaissement"), uid=r.get("annuleParBureau");
    if(r.get("status")!=="cancelled"||r.get("source")!=="assistant-bureau-recette"||r.get("familyId")!==o.familyId||
       typeof cle!=="string"||!(/^[a-f0-9]{64}$/).test(cle)||typeof uid!=="string"||!uid||!r.get("cancelledAt"))return true;
    const id="assistant-bureau-"+cle;
    if(r.get("paymentId")!==id||!new RegExp("^"+id+"-[0-3]$").test(r.id))return true;
    const [d,p]=await tx.getAll(db.collection("assistant-bureau-dossiers").doc(cle),db.collection("payments").doc(id));
    const jours=d.get("creneauIds");
    if(d.get("statutInscription")!=="annule_non_encaisse"||d.get("statutReglement")!=="non_encaisse"||
       d.get("familyId")!==o.familyId||d.get("childId")!==o.childId||d.get("annulePar")!==uid||!d.get("annuleLe")||
       !Array.isArray(jours)||jours[Number(r.id.at(-1))]!==o.creneauId||p.get("source")!=="assistant-bureau-recette"||
       p.get("familyId")!==o.familyId||p.get("dossierBureauSansEncaissement")!==cle||p.get("status")!=="cancelled"||
       p.get("annuleParBureau")!==uid||!p.get("cancelledAt")||!montantNul(p)||await contientTraceDeReglement(db,tx,id))return true;
  }
  return false;
}

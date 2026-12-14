import {createHash,timingSafeEqual} from "node:crypto";

type Seance={id:string;date:string;startTime:string;endTime:string};
type DossierApprouve={
  referenceDemande:string;familyId:string;childId:string;stageGroupId:string;activiteId:string;
  titre:string;jours:Seance[];tarifNormalCentimes:number;tarifAccepteCentimes:number;
  validateurUid:string;valideJusquAu:string;
};

/** Empreinte de la proposition validée, indépendante de l'ordre des champs Firestore. */
export function empreinteOuvertureBureau(caseId:string,d:DossierApprouve):string {
  return createHash("sha256").update(JSON.stringify([
    "assistant-bureau/ouverture-recette/v1",caseId,d.referenceDemande,d.familyId,d.childId,
    d.stageGroupId,d.activiteId,d.titre,d.jours.map(j=>[j.id,j.date,j.startTime,j.endTime]),
    d.tarifNormalCentimes,d.tarifAccepteCentimes,d.validateurUid,d.valideJusquAu,
  ])).digest("hex");
}

/** Ne permet aucune écriture à elle seule. Le verrou des deux émulateurs reste obligatoire. */
export function ouvertureNominativeRecetteAutorisee(
  config:{ouverte?:string;sortie?:string;empreinte?:string;expireA?:string},
  action:string,attendue:string,date:Date,
):boolean {
  // Une fenêtre de sortie distincte ne permet jamais une nouvelle inscription.
  const autorise = action==="annuler" ? config.ouverte==="1" || config.sortie==="1" :
    config.ouverte==="1" && ["preparer","inscrire_direct"].includes(action);
  if(!autorise ||
     !/^[a-f0-9]{64}$/.test(config.empreinte??"") || !/^[a-f0-9]{64}$/.test(attendue) ||
     !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(config.expireA??"")) return false;
  const expiration=Date.parse(config.expireA!);
  if(!Number.isFinite(expiration)||new Date(expiration).toISOString().replace(".000Z","Z")!==config.expireA)
    return false;
  const restant=expiration-date.getTime();
  return restant>0&&restant<=60*60*1000&&
    timingSafeEqual(Buffer.from(config.empreinte!,"hex"),Buffer.from(attendue,"hex"));
}

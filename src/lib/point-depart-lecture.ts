import type { Firestore, QueryDocumentSnapshot } from "firebase-admin/firestore";
import { mesurerContenu } from "./point-depart-contenu";
import { mesurer, PLAFOND, type Repere } from "./point-depart-versions";

export type PointDepart = {
  schema: 1;
  journal: Repere;
  versionsJournal: Repere;
  clotures: Repere;
  compteur: Repere;
  versionsCompteur: Repere;
};
const simple = (d: QueryDocumentSnapshot) => ({
  id:d.id, seconds:d.updateTime.seconds, nanoseconds:d.updateTime.nanoseconds,
});
function meme(a:Repere,b:Repere) {
  return a.schema===b.schema && a.nombre===b.nombre && a.empreinte===b.empreinte;
}

// Une seule lecture : on ne crée pas de
// nouveau départ et on ne modifie ni les dates, ni les clôtures existantes.
export async function mesurerPointDepart(db: Firestore) {
  return db.runTransaction(async tx => {
    const [journal,clotures,compteur]=await Promise.all([
      tx.get(db.collection("encaissements").limit(PLAFOND+1)),
      tx.get(db.collection("cloturesJournalieres").select().limit(PLAFOND+1)),
      tx.get(db.collection("settings").doc("invoiceCounter")),
    ]);
    if (journal.size>PLAFOND || clotures.size>PLAFOND) return { ok:false, raison:"incomplet" } as const;
    if ([...journal.docs,...clotures.docs].some(d=>!d.updateTime) || compteur.exists && !compteur.updateTime)
      return { ok:false, raison:"version_invalide" } as const;
    const j=mesurerContenu(journal.docs.map(d=>({...simple(d),donnees:d.data()})),true);
    const z=mesurer(clotures.docs.map(simple),true);
    const data=compteur.data();
    if (compteur.exists && (!data || ["remiseId","reconciledAt","reconciledByBank"].some(k=>k in data)))
      return { ok:false, raison:"compteur_non_pris_en_charge" } as const;
    const f=mesurerContenu(compteur.exists?[{id:compteur.id,seconds:compteur.updateTime!.seconds,
      nanoseconds:compteur.updateTime!.nanoseconds,donnees:data}]:[],true);
    if (!j.ok) return j;
    if (!z.ok) return z;
    if (!f.ok) return f;
    const point:PointDepart={schema:1,journal:j.contenu,versionsJournal:j.versions,
      clotures:z.repere,compteur:f.contenu,versionsCompteur:f.versions};
    return {ok:true,point} as const;
  },{readOnly:true});
}

export function comparerPointsDepart(a:PointDepart,b:PointDepart) {
  const etats={
    contenuDuJournal:meme(a.journal,b.journal)?"inchange":"modifie",
    versionsDuJournal:meme(a.versionsJournal,b.versionsJournal)?"inchangees":"modifiees",
    clotures:meme(a.clotures,b.clotures)?"inchangees":"modifiees",
    compteur:meme(a.compteur,b.compteur) && meme(a.versionsCompteur,b.versionsCompteur)?"inchange":"modifie",
  } as const;
  return { ...etats, examenNecessaire:etats.contenuDuJournal==="modifie" || etats.versionsDuJournal==="modifiees" ||
    etats.clotures==="modifiees" || etats.compteur==="modifie", ouvertureAutorisee:false as const };
}

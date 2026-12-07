import { test } from "node:test";
import { strict as a } from "node:assert";
import { pistesCarte as p } from "../../src/lib/diagnostic-pistes-carte";
const cmd={id:"C1",aExaminer:true,paidAmount:120,paymentRef:"CAWL-R1"};
const rec={id:"J1",ref:"CAWL-R1",mode:"cb_online",montant:48};
const t={paymentId:"C1",source:"status",amountCents:4800};
const bilan=(pisteCarte:number,ambiguite:number,traceSeule:number,sansIndiceCarte:number)=>({
  commandesSansLien:pisteCarte+ambiguite+traceSeule+sansIndiceCarte,pisteCarte,ambiguite,traceSeule,sansIndiceCarte,
});
test("une référence exacte permet une piste même pour un acompte",()=>a.deepEqual(p([cmd],[rec],[],true),bilan(1,0,0,0)));
test("un montant ou une référence similaire ne suffit pas",()=>{
  for(const ref of ["CAWL-R2","cawl-R1","CAWL-R1bis"]) a.deepEqual(p([cmd],[{...rec,ref}],[],true),bilan(0,0,0,1));
});
test("un verrou de traitement n’est jamais une écriture ni une confirmation",()=>a.deepEqual(p([cmd],[],[t],true),bilan(0,0,1,0)));
test("une collision de référence hors du mois suffit à exclure la piste",()=>a.deepEqual(p([cmd,{...cmd,id:"C2",aExaminer:false}],[rec],[],true),bilan(0,1,0,0)));
test("une écriture attribuée à une autre commande ou un doublon ne sont jamais réutilisés",()=>{
  a.deepEqual(p([cmd],[{...rec,paymentId:"C2"}],[],true),bilan(0,1,0,0));
  a.deepEqual(p([cmd],[rec,{...rec,id:"J2"}],[],true),bilan(0,1,0,0));
});
test("un lien direct n’est pas recompté",()=>a.deepEqual(p([cmd],[{...rec,paymentId:"C1"}],[t],true),bilan(0,0,0,0)));
test("rejet d’une correction, d’un avoir, d’une écriture annulée ou incohérente",()=>{
  for(const j of [{...rec,correctionDe:"J0"},{...rec,montant:-48},{...rec,isAvoir:true},{...rec,montant:120.01},{...rec,mode:"cb"}])
    a.deepEqual(p([cmd],[j],[t],true),bilan(0,1,0,0));
  a.deepEqual(p([cmd],[rec,{id:"J2",correctionDe:"J1"}],[],true),bilan(0,1,0,0));
});
test("refuse les lectures tronquées et les identifiants en double",()=>{
  a.equal(p([cmd],[],[],false),null);
  a.equal(p([cmd,cmd],[],[],true),null);
  a.equal(p([cmd],[rec,rec],[],true),null);
});

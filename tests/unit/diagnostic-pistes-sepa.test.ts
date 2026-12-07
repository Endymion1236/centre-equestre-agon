import { test } from "node:test";
import { strict as a } from "node:assert";
import { pistesSepa as p } from "../../src/lib/diagnostic-pistes-sepa";
import { commandeDansCouverture } from "../../src/lib/diagnostic-couverture-reglements";
import { estPrelevementSepa, regrouperParMandat, type SepaTransaction } from "../../src/lib/sepa";
const c = {id:"C", orderId:"O", aExaminer:true};
const e = {id:"E", montant:55, status:"preleve"};
const r = {sepaEcheanceId:"E", montant:55, mode:"prelevement_sepa"};
const bilan = (u:number, x:number, s:number) => ({sansLienDirect:u+x+s,pisteSepaUnique:u,pisteSepaAmbigue:x,sansPisteSepa:s});
test("lien alternatif par identifiant de commande, sans détail dans la sortie", () => a.deepEqual(p([c],[{...e,paymentId:"C"}],[r],true),bilan(1,0,0)));
test("référence secondaire unique globalement", () => a.deepEqual(p([c],[{...e,orderId:"O"}],[r],true),bilan(1,0,0)));
test("même référence sur un autre mois = ambiguë", () => a.deepEqual(p([c,{...c,id:"D",aExaminer:false}],[{...e,orderId:"O"}],[r],true),bilan(0,1,0)));
test("identifiant et référence contradictoires", () => a.deepEqual(p([c,{id:"D", orderId:"P", aExaminer:false}],[{...e,paymentId:"C",orderId:"P"}],[r],true),bilan(0,1,0)));
test("identifiant explicite inconnu ne cède pas la place à la référence secondaire", () => a.deepEqual(p([c],[{...e,paymentId:"D",orderId:"O"}],[r],true),bilan(0,1,0)));
test("écarte doublon, correction, restauration, rejet et divergence de centime", () => {
  for(const rows of [[r,r],[{...r,correctionDe:"X"}],[{...r,retablitDe:"X"}],[{...r,montant:55.01}],[{...r,paymentId:"D"}]]) a.deepEqual(p([c],[{...e,paymentId:"C"}],rows,true),bilan(0,1,0));
  a.deepEqual(p([c],[{...e,paymentId:"C",status:"rejete"}],[r],true),bilan(0,1,0));
});
test("ne rapproche pas sur le montant seul", () => a.deepEqual(p([c],[{...e,paymentId:"C"}],[{...r,sepaEcheanceId:"X"}],true),bilan(0,0,1)));
test("un lien direct exclut du périmètre, même si ce lien doit être contrôlé séparément", () => a.deepEqual(p([c],[{...e,paymentId:"C"}],[{...r,paymentId:"C"}],true),bilan(0,0,0)));
test("aucun résultat si instantané partiel, volume excessif ou doublon d'identité", () => {
  a.equal(p([c],[],[],false),null); a.equal(p([c,c],[],[],true),null);
  a.equal(p([c],[e,e],[],true),null); a.equal(p([c],[],Array(5001).fill(r),true),null);
});

test("une contre-passation sans identifiant SEPA invalide la piste d'origine", () => {
  a.deepEqual(p([c],[{...e,paymentId:"C"}],[{...r,id:"initial"},{correctionDe:"initial",montant:-55}],true),bilan(0,1,0));
});

test("un débit bancaire groupé ne remplace jamais les deux écritures d’échéance", () => {
  const operation = (id: string): SepaTransaction => ({
    instrId: id, endToEndId: id, amount: 69.90, mandatId: "mandat-fictif",
    mandatDate: "2031-02-01", debtorName: "Famille fictive", debtorIban: "COMPTE-FICTIF",
    debtorBic: "FICTIF", remittanceInfo: id,
  });
  const debit = regrouperParMandat([operation("E1"), operation("E2")]);
  a.deepEqual(debit.map(t => t.amount), [139.80]);

  const brutes = ["C1", "C2"].map(id => ({
    id, date: new Date("2031-02-04T10:00:00Z"), paidAmount: 69.90,
    status: "partial", paymentMode: "prelevement_sepa",
  }));
  a.ok(brutes.every(estPrelevementSepa));
  const commandes = brutes.map(c => ({ id: c.id, aExaminer: commandeDansCouverture(c, "2031-02") }));
  const echeances = commandes.map((c, i) => ({ ...e, id: "E" + (i + 1), paymentId: c.id, montant: 69.90 }));
  const recus = echeances.map(x => ({ ...r, sepaEcheanceId: x.id, montant: x.montant }));
  a.deepEqual(p(commandes, echeances, recus, true), bilan(2, 0, 0));
  for (const recu of recus) a.deepEqual(p(commandes, echeances, [recu], true), bilan(1, 0, 1));
  a.deepEqual(p(commandes, echeances, [{ ...recus[0], montant: debit[0].amount }], true), bilan(0, 1, 1));
});

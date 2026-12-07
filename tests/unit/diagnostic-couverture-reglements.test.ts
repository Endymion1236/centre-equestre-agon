import assert from "node:assert/strict";
import { test } from "node:test";
import { mesurerCouvertureReglements as mesurer, PLAFOND_COUVERTURE } from "../../src/lib/diagnostic-couverture-reglements";

test("refuse les instantanés tronqués, ambigus ou trop volumineux", () => {
  const etat = "controle_indisponible";
  const c = { id: "x", status: "paid", paidAmount: 12.35, date: new Date("2031-02-01T10:00:00Z") };
  assert.equal(mesurer("2031-02", [c], [], false).etat, etat);
  assert.equal(mesurer("2031-02", [c, c], [], true).etat, etat);
  assert.equal(mesurer("2031-02", [], Array.from({ length: PLAFOND_COUVERTURE + 1 }, () => ({})), true).etat, etat);
  assert.equal(mesurer("2031-13", [], [], true).etat, etat);
});

test("une écriture de correction ou d’avoir seule n’est pas un règlement initial", () => {
  const date = new Date("2031-02-01T10:00:00Z");
  const cas = [
    { mode: "cb_terminal", montant: -25, correctionDe: "r1" },
    { mode: "cb_terminal", montant: 25, retablitDe: "r2" },
    { mode: "avoir", montant: 10 },
    { mode: "remboursement_cb", montant: -10 },
    { mode: "especes", montant: 20, isApportCaisse: true },
  ];
  const commandes = cas.map((_, i) => ({ id: String(i), date, status: "paid", paidAmount: 25 }));
  const r = mesurer("2031-02", commandes, cas.map((l, i) => ({ ...l, paymentId: String(i) })), true);
  assert.equal(r.etat, "controle_disponible");
  if (r.etat !== "controle_disponible") return;
  assert.equal(r.sansLien, 0);
  assert.equal(r.liees, 0);
  assert.equal(r.avecLienSansLignePositiveInitiale, cas.length);
  assert.deepEqual(r.natureLiensSansInitiale,{avoirOuBon:1,correctionOuRemboursement:3,tresorerie:1,mixtes:0,aVerifier:0});
});

test("un seul compteur par commande, sans identifiant ni montant individuel dans le bilan",()=>{
  const date = new Date("2031-02-01T10:00:00Z");
  const commandes = ["mix","incomplet","positif","hors-mois"].map(id=>({
    id,date:id==="hors-mois"?new Date("2031-03-01T10:00:00Z"):date,status:"paid",paidAmount:35,
  }));
  const journal = [
    {paymentId:"mix",mode:"avoir",montant:5},{paymentId:"mix",mode:"avoir",montant:10},
    {paymentId:"mix",mode:"cb_online",montant:-5,correctionDe:"ref-privee"},
    {paymentId:"incomplet",mode:"avoir",montant:5},{paymentId:"incomplet",mode:"cb",montant:-21},
    {paymentId:"positif",mode:"avoir",montant:5},{paymentId:"positif",mode:"cheque",montant:10},
    {paymentId:"hors-mois",mode:"avoir",montant:5},
  ];
  const r = mesurer("2031-02",commandes,journal,true);
  assert.deepEqual(r,mesurer("2031-02",commandes,[...journal].reverse(),true));
  assert.equal(r.etat,"controle_disponible");
  if (r.etat!=="controle_disponible") return;
  assert.equal(r.avecLienSansLignePositiveInitiale,2);
  assert.equal(r.liees,1);
  assert.deepEqual(r.natureLiensSansInitiale,{avoirOuBon:0,correctionOuRemboursement:0,tresorerie:0,mixtes:1,aVerifier:1});
  assert.doesNotMatch(JSON.stringify(r),/ref-privee|hors-mois|incomplet/);
});

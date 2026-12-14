import {test} from "node:test";
import assert from "node:assert/strict";
import {dossierBureauSansEncaissement,accesPiloteBureauAutorise} from "../../src/lib/assistant-bureau-isolation";
import {doitDemanderSolde,doitRelancerSolde} from "../../src/lib/solde-stage-rappel";

test("ni demande J-7 ni relance J-5 sur la commande marquée, même partiellement réglée",()=>{
  const base={stageDate:"2026-12-28",totalTTC:122.4,paidAmount:0,status:"pending"};
  const bureau={...base,dossierBureauSansEncaissement:"recette-unitaire"};
  assert.equal(doitDemanderSolde(base,"2026-12-21","2026-12-28"),true);
  assert.equal(doitDemanderSolde(bureau,"2026-12-21","2026-12-28"),false);
  const moment=Date.parse("2026-12-23T12:00Z");
  const partiel={paidAmount:30,status:"partial",soldeReminderSentAt:Date.parse("2026-12-21T11:00Z")};
  assert.equal(doitRelancerSolde({...base,...partiel},"2026-12-23","2026-12-28",moment),true);
  assert.equal(doitRelancerSolde({...bureau,...partiel},"2026-12-23","2026-12-28",moment),false);
  assert.equal(dossierBureauSansEncaissement({}),false);
  assert.equal(dossierBureauSansEncaissement({dossierBureauSansEncaissement:"recette-unitaire"}),true);
});

test("autorisation vide, mauvais dossier, autre opérateur ou échéance dépassée : fermé",()=>{
  const maintenant=new Date("2026-12-09T08:30:00Z");
  const config={caseId:"dossier-fictif",operateurUid:"admin-fictif",expireA:"2026-12-09T09:00:00Z"};
  const entree={caseId:"dossier-fictif",uid:"admin-fictif",admin:true,emailVerified:true};
  assert.equal(accesPiloteBureauAutorise({},entree,maintenant),false);
  assert.equal(accesPiloteBureauAutorise(config,entree,maintenant),true);
  assert.equal(accesPiloteBureauAutorise(config,{...entree,caseId:"autre"},maintenant),false);
  assert.equal(accesPiloteBureauAutorise(config,{...entree,uid:"autre"},maintenant),false);
  assert.equal(accesPiloteBureauAutorise(config,{...entree,emailVerified:false},maintenant),false);
  assert.equal(accesPiloteBureauAutorise(config,{...entree,admin:false},maintenant),false);
  assert.equal(accesPiloteBureauAutorise(config,entree,new Date(config.expireA)),false);
  assert.equal(accesPiloteBureauAutorise({...config,expireA:"2026-12-10T09:00:00Z"},entree,maintenant),false);
});

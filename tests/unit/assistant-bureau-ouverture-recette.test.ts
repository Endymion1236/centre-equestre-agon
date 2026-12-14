import assert from "node:assert/strict";
import {test} from "node:test";
import {empreinteOuvertureBureau,ouvertureNominativeRecetteAutorisee} from "../../src/lib/assistant-bureau-ouverture-recette";

test("refus par défaut, heure bornée et opération unique",()=>{
  const maintenant=new Date("2026-12-12T08:00:00Z");
  const empreinte="a".repeat(64), config={empreinte,ouverte:"1",expireA:"2026-12-12T09:00:00Z"};
  assert.equal(ouvertureNominativeRecetteAutorisee(config,"inscrire_direct",empreinte,maintenant),true);
  for(const c of [{},{...config,ouverte:"0"},{...config,expireA:"2026-12-12T09:00:01Z"},
    {...config,expireA:"2026-12-12T08:00:00Z"},{...config,expireA:"2026-11-31T08:30:00Z"},
    {...config,empreinte:"b".repeat(64)}]) {
    assert.equal(ouvertureNominativeRecetteAutorisee(c,"inscrire_direct",empreinte,maintenant),false);
  }
  for(const action of ["retenir","liberer","inscrire","regler"]) {
    assert.equal(ouvertureNominativeRecetteAutorisee(config,action,empreinte,maintenant),false);
  }
});
test("l’approbation couvre le dossier, la famille, le créneau et le montant",()=>{
  const d={referenceDemande:"demo",familyId:"famille",childId:"enfant",stageGroupId:"groupe",
    activiteId:"stage",titre:"Stage",validateurUid:"bureau",tarifNormalCentimes:14400,tarifAccepteCentimes:12240,
    valideJusquAu:"2026-12-12T09:00:00Z",jours:[{id:"x",date:"2099-12-28",startTime:"10:00",endTime:"12:00"}]};
  const empreinte=empreinteOuvertureBureau("A",d);
  assert.notEqual(empreinteOuvertureBureau("B",d),empreinte);
  for(const mod of [{familyId:"autre-famille"},{childId:"autre-enfant"},{tarifAccepteCentimes:12241},
    {jours:[{...d.jours[0],endTime:"12:01"}]},{validateurUid:"autre-bureau"}]) {
    assert.notEqual(empreinteOuvertureBureau("A",{...d,...mod}),empreinte);
  }
});

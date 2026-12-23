import assert from "node:assert/strict";
import {
  CONSIGNE_ENSEIGNANT, choixPourEnseignant, estEnseignantSeul, fusionRefuseeParLaBase, refusInscriptionEnseignant,
} from "../../src/app/admin/planning/inscription-enseignant";
import { GABARIT_BIENVENUE, destinataireBienvenue, envoiPermisEnseignant } from "../../src/lib/email-enseignant";

let passes = 0;
function test(nom: string, fn: () => void) {
  try {
    fn();
    passes++;
    console.log(`  ✅ ${nom}`);
  } catch (e: any) {
    console.error(`  ❌ ${nom}\n     ${e.message}`);
    process.exitCode = 1;
  }
}

console.log("── Enseignant : inscrire sans encaisser (23/12/2026) ──");

test("un enseignant est un moniteur qui n'est pas administrateur", () => {
  assert.equal(estEnseignantSeul({ isAdmin: false, isMoniteur: true }), true);
  assert.equal(estEnseignantSeul({ isAdmin: true, isMoniteur: true }), false);
  assert.equal(estEnseignantSeul({ isAdmin: true, isMoniteur: false }), false);
  assert.equal(estEnseignantSeul({ isAdmin: false, isMoniteur: false }), false);
  assert.equal(estEnseignantSeul({}), false);
});

const coche = {
  showPay: true, payMode: "especes", freeEnroll: true, freeReason: "Geste commercial", preinscription: true,
  prevenirFamille: true, showAcompte: true, acompteReglement: "sur_place" as const,
  stageAcompte: 60, stageSolde: 300, stageTotalTTC: 360, selChild: "c1", useRattrapage: "r1",
};

test("ses choix de règlement sont ramenés à : rien d'encaissé, rien d'offert, rien d'envoyé", () => {
  const c = choixPourEnseignant(coche);
  assert.equal(c.showPay, false);
  assert.equal(c.freeEnroll, false);
  assert.equal(c.preinscription, false);
  assert.equal(c.prevenirFamille, false);
});

test("un stage part pour son prix entier, sans acompte ni encaissement au comptoir", () => {
  const c = choixPourEnseignant(coche);
  assert.equal(c.showAcompte, false);
  assert.equal(c.acompteReglement, "lien");
  assert.equal(c.stageAcompte, 360);
  assert.equal(c.stageSolde, 0);
  assert.equal(c.stageTotalTTC, 360);
});

test("le reste du formulaire n'est pas touché (cavalier choisi, rattrapage), et l'original non plus", () => {
  const c = choixPourEnseignant(coche);
  assert.equal(c.selChild, "c1");
  assert.equal(c.useRattrapage, "r1");
  assert.equal(c.payMode, "especes");
  assert.equal(coche.showPay, true);
  assert.equal(coche.stageAcompte, 60);
});

test("l'inscription à l'année lui est refusée, la séance non", () => {
  assert.match(refusInscriptionEnseignant({ inscriptionMode: "annuel" }), /bureau/);
  assert.equal(refusInscriptionEnseignant({ inscriptionMode: "ponctuel" }), "");
  assert.equal(refusInscriptionEnseignant({}), "");
});

test("la consigne affichée dit qui encaisse", () => {
  assert.match(CONSIGNE_ENSEIGNANT, /sans encaisser/);
  assert.match(CONSIGNE_ENSEIGNANT, /bureau/);
});

test("fusion refusée par la base : seul le refus de droit ouvre une commande à part", () => {
  assert.equal(fusionRefuseeParLaBase({ code: "permission-denied" }), true);
  assert.equal(fusionRefuseeParLaBase({ code: "firestore/permission-denied" }), true);
  assert.equal(fusionRefuseeParLaBase({ code: "unavailable" }), false);
  assert.equal(fusionRefuseeParLaBase(new Error("réseau")), false);
  assert.equal(fusionRefuseeParLaBase(null), false);
});

console.log("── Enseignant : le seul email permis, la bienvenue d'une fiche ──");

test("seule la bienvenue, rattachée à une fiche, est permise", () => {
  assert.equal(envoiPermisEnseignant({ template: GABARIT_BIENVENUE, familyId: "abc" }), true);
  assert.equal(envoiPermisEnseignant({ template: GABARIT_BIENVENUE }), false);
  assert.equal(envoiPermisEnseignant({ template: GABARIT_BIENVENUE, familyId: "  " }), false);
  assert.equal(envoiPermisEnseignant({ template: "confirmationCours", familyId: "abc" }), false);
  assert.equal(envoiPermisEnseignant({ familyId: "abc" }), false);
  assert.equal(envoiPermisEnseignant({ template: GABARIT_BIENVENUE, familyId: 12 }), false);
});

test("le destinataire vient de la fiche relue, jamais du navigateur", () => {
  assert.deepEqual(destinataireBienvenue({ parentName: " DUPONT Marie ", parentEmail: " Marie@Exemple.fr " }), { to: "marie@exemple.fr", parentName: "DUPONT Marie" });
  assert.equal(destinataireBienvenue(null), null);
  assert.equal(destinataireBienvenue({ parentName: "X", parentEmail: "" }), null);
  assert.equal(destinataireBienvenue({ parentName: "X", parentEmail: "pas-une-adresse" }), null);
  assert.equal(destinataireBienvenue({ parentName: "X", parentEmail: "x@exemple.fr", status: "merged" }), null);
});

console.log(`\n✅ ${passes} tests passés\n`);

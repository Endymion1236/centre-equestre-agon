import assert from "node:assert/strict";
import { test } from "node:test";
import { cibleAssistantValide, creneauLectureAssistant, inscritsLectureAssistant, peutLireInscritsAssistant, peutLirePlanningAssistant, periodePlanningValide } from "../../src/lib/acces-assistant";

const compte = { uid: "assistant", email: "Assistant@example.test", email_verified: true, assistantDedie: true };
const droit = { actif: true, email: "assistant@example.test", planningLecture: true };

test("la lecture exige une identité vérifiée et le droit exact, actif et rattaché à l'adresse", () => {
  assert.equal(peutLirePlanningAssistant(compte, droit), true);
  assert.equal(peutLirePlanningAssistant(compte, undefined), false);
  assert.equal(peutLirePlanningAssistant({ ...compte, assistantDedie: undefined }, droit), false);
  assert.equal(peutLirePlanningAssistant(compte, { ...droit, actif: false }), false);
  assert.equal(peutLirePlanningAssistant(compte, { ...droit, planningLecture: "true" }), false);
  assert.equal(peutLirePlanningAssistant({ ...compte, email_verified: false }, droit), false);
  assert.equal(peutLirePlanningAssistant({ ...compte, email: "autre@example.test" }, droit), false);
  for (const role of ["admin", "moniteur", "service"]) {
    assert.equal(peutLirePlanningAssistant({ ...compte, [role]: true }, droit), false);
  }
});

test("l'attribution refuse une identité non vérifiée, le compte admin courant et les autres rôles", () => {
  assert.equal(cibleAssistantValide("proprietaire", compte), true);
  assert.equal(cibleAssistantValide("assistant", compte), false);
  assert.equal(cibleAssistantValide("proprietaire", { ...compte, assistantDedie: false }), false);
  assert.equal(cibleAssistantValide("proprietaire", { ...compte, email_verified: false }), false);
  for (const role of ["admin", "moniteur", "service"]) {
    assert.equal(cibleAssistantValide("proprietaire", { ...compte, [role]: true }), false);
  }
});

test("la période est bornée et doit contenir de vraies dates", () => {
  assert.equal(periodePlanningValide("2026-12-01", "2026-12-14"), true);
  assert.equal(periodePlanningValide("2026-12-01", "2026-12-15"), false);
  assert.equal(periodePlanningValide("2026-12-02", "2026-12-01"), false);
  assert.equal(periodePlanningValide("2026-02-30", "2026-03-05"), false);
});

test("la projection ne transmet aucun champ d'inscription, de famille ou de contact", () => {
  assert.deepEqual(creneauLectureAssistant("slot", { date: "2026-12-03", activityTitle: "Cours",
    type: "cours", enrolled: [{ familyId: "prive" }], notes: "privé", contact: "prive@example.test" }),
    { id: "slot", date: "2026-12-03", debut: null, fin: null, titre: "Cours", type: "cours" });
});

test("les noms des inscrits nécessitent un droit distinct en plus du planning", () => {
  assert.equal(peutLireInscritsAssistant(compte, droit), false);
  assert.equal(peutLireInscritsAssistant(compte, { ...droit, inscritsLecture: "true" }), false);
  assert.equal(peutLireInscritsAssistant(compte, { ...droit, inscritsLecture: true }), true);
  assert.equal(peutLireInscritsAssistant(compte, { ...droit, inscritsLecture: true, planningLecture: false }), false);
  assert.equal(peutLireInscritsAssistant(compte, { ...droit, inscritsLecture: true, actif: false }), false);
});

test("la liste nominative ne transmet ni identifiant, ni fiche famille, ni paiement", () => {
  assert.deepEqual(inscritsLectureAssistant([
    { childName: " Camille Exemple ", childId: "prive", familyId: "prive", paymentSource: "prive",
      certificat: "prive", contact: "prive@example.test" },
    { childName: " " }, { childName: 42 }, null,
  ]), [{ nom: "Camille Exemple" }]);
  assert.deepEqual(inscritsLectureAssistant(null), []);
});

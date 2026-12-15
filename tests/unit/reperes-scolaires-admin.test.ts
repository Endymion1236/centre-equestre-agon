import assert from "node:assert/strict";
import test from "node:test";
import { reperesScolairesParDate } from "../../src/app/admin/planning/reperes-scolaires";

test("repères admin séparés des créneaux, par jour et sans coordonnées", () => {
  const valid = {
    id: "rdv-1", category: "administratif", title: "RPI Cambernon · GS/CP · APE — provisoire",
    date: "2027-03-09", startTime: "14:00", endTime: "16:00", reminderEmail: "test@example.test",
  };
  const rep = reperesScolairesParDate([
    valid, valid,
    { ...valid, id: "rdv-2", title: "RPI Cambernon · CP/CE1 · subvention en attente", startTime: "10:00", endTime: "12:00" },
    { ...valid, id: "rdv-3", title: "Rendez-vous professionnel" },
    { ...valid, id: "rdv-4", category: "autre" },
    { ...valid, id: "rdv-5", endTime: "09:00" },
  ]);
  assert.deepEqual(rep, {
    "2027-03-09": [
      { id: "rdv-2", date: "2027-03-09", startTime: "10:00", endTime: "12:00", classe: "CP/CE1", suivi: "subvention en attente" },
      { id: "rdv-1", date: "2027-03-09", startTime: "14:00", endTime: "16:00", classe: "GS/CP", suivi: "APE — provisoire" },
    ],
  });
});
test("repère le scolaire sans modifier les catégories ou places", async () => {
  const { estCreneauScolaireAdmin } = await import("../../src/app/admin/planning/reperes-scolaires");
  assert.equal(estCreneauScolaireAdmin({ activityTitle: "Scolaires" }), true);
  assert.equal(estCreneauScolaireAdmin({ activityTitle: "Accueil scolaire · Gouville" }), true);
  assert.equal(estCreneauScolaireAdmin({ activityTitle: "Séances scolaires" }), true);
  assert.equal(estCreneauScolaireAdmin({ activityTitle: "Stage vacances scolaires" }), false);
  assert.equal(estCreneauScolaireAdmin({ activityTitle: "Jean Paul II" }), true);
  assert.equal(estCreneauScolaireAdmin({ activityTitle: "Rencontre des sections sportives" }), true);
  assert.equal(estCreneauScolaireAdmin({ activityTitle: "Groupe école", activityId: "It2MnLDLN8HTCgzYZ0eA" }), true);
  assert.equal(estCreneauScolaireAdmin({ activityTitle: "Cours Galop 3" }), false);
});

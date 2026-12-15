import assert from "node:assert/strict";
import test from "node:test";
import { informationScolairePublique, reperesScolairesPublics } from "../src/lib/rpi-reperes-publics";

const legit = {
  title: "RPI Cambernon · GS/CP · APE — provisoire",
  date: "2027-03-09", startTime: "14:00", endTime: "16:00",
  category: "administratif", notes: "Note privée",
  reminderEmail: "secret@example.test", priceTTC: 19, enrolled: ["donnée privée"],
};

test("seuls les repères exacts et dans la fenêtre sont projetés, sans doublon ni données privées", () => {
  const slots = reperesScolairesPublics([
    legit, legit,
    { ...legit, title: "Autre RDV" },
    { ...legit, date: "2027-04-06" },
    { ...legit, category: "veterinaire" },
    { ...legit, endTime: "15:00" },
    { ...legit, title: "RPI Cambernon · CP/CE1 · subvention en attente" },
  ], "2027-03-08", "2027-05-28");
  assert.deepEqual(slots, [{
    id: "info-scolaire-2027-03-09-14:00", date: "2027-03-09",
    startTime: "14:00", endTime: "16:00",
    activityTitle: "Accueil scolaire · date provisoire", activityType: "information_scolaire",
    indicationSansReservation: true, monitor: "", maxPlaces: 0, enrolledCount: 0,
  }]);
  assert.deepEqual(reperesScolairesPublics([legit], "2027-03-10", "2027-03-15"), []);
});

test("Scolaires et section sportive partagent le filtre public, sans prix ni places", () => {
  const source = {
    id: "c1", date: "2027-06-03", startTime: "14:00", endTime: "16:00",
    activityTitle: "Scolaires", activityType: "cycle", activityId: "It2MnLDLN8HTCgzYZ0eA",
    maxPlaces: 8, enrolledCount: 3, monitor: "Prénom",
    priceTTC: 16, details: { description: "École nommée dans le catalogue" },
  };
  assert.deepEqual(informationScolairePublique(source), {
    id: "c1", date: "2027-06-03", startTime: "14:00", endTime: "16:00",
    activityTitle: "Accueil scolaire", activityType: "information_scolaire",
    indicationSansReservation: true, status: "groupe_scolaire", monitor: "",
    maxPlaces: 0, enrolledCount: 0,
  });
  const section = informationScolairePublique({ ...source, activityTitle: "Jean Paul II", activityId: "oruWJpiC6UOsVDprmEa5" });
  assert.equal(section.activityTitle, "Section sportive scolaire");
  assert.equal(section.indicationSansReservation, true);
  assert.equal(informationScolairePublique({ ...source, activityId: "other", activityTitle: "Rencontre des sections sportives" }).activityTitle, "Section sportive scolaire");
  const ordinary = { ...source, activityId: "other", activityType: "stage", activityTitle: "Stage Galop d’Or" };
  assert.equal(informationScolairePublique(ordinary), ordinary);
});

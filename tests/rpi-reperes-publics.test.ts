import assert from "node:assert/strict";
import test from "node:test";
import { reperesScolairesPublics } from "../src/lib/rpi-reperes-publics";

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

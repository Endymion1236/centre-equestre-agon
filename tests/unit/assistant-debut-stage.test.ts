import assert from "node:assert/strict";
import { test } from "node:test";
import { debutPremiereSeanceStage, instantStageParis } from "../../src/lib/assistant-debut-stage";

test("le premier départ utilise Paris en hiver et en été, tous jours confondus", () => {
  assert.equal(instantStageParis("2031-02-03", "10:00"), Date.parse("2031-02-03T09:00:00Z"));
  assert.equal(instantStageParis("2031-07-07", "10:00"), Date.parse("2031-07-07T08:00:00Z"));
  assert.equal(debutPremiereSeanceStage([
    { date: "2031-07-08", startTime: "08:00" }, { date: "2031-07-07", startTime: "10:00" },
  ]), Date.parse("2031-07-07T08:00:00Z"));
});

test("une date invalide ou une heure locale impossible ou équivoque ne définit pas la limite", () => {
  assert.equal(instantStageParis("2027-03-28", "02:30"), undefined);
  assert.equal(instantStageParis("2027-10-31", "02:30"), undefined);
  assert.equal(instantStageParis("2031-02-30", "08:00"), undefined);
});

import assert from "node:assert/strict";
import { echeancesAReporter, echeancesSansMandatActif, mandatDeRemplacement } from "../../src/lib/sepa-changement-rib";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}
const ech = [
  { id: "a", familyId: "F1", mandatId: "ANCIEN", status: "pending" },
  { id: "b", familyId: "F1", mandatId: "ANCIEN", status: "preleve" },
  { id: "c", familyId: "F1", mandatId: "AUTRE", status: "pending" },
  { id: "d", familyId: "F2", mandatId: "ANCIEN", status: "pending" },
];

test("changement de RIB : seules les échéances à venir de la famille, sur l'ancien mandat, passent au nouveau", () => {
  assert.deepEqual(echeancesAReporter(ech, "F1", ["ANCIEN"]), ["a"]);
  assert.deepEqual(echeancesAReporter(ech, "F1", []), []);
});
test("remise : une échéance sur un mandat révoqué ou introuvable est écartée", () => {
  const mandats = [{ mandatId: "ANCIEN", status: "revoked" }, { mandatId: "AUTRE", status: "active" }];
  assert.deepEqual(echeancesSansMandatActif(ech, mandats).map((e) => e.id), ["a", "b", "d"]);
  assert.deepEqual(echeancesSansMandatActif([{ mandatId: "INCONNU" }], mandats).length, 1);
});

test("réparation : le seul mandat actif de la famille remplace l'ancien ; deux mandats actifs → pas de choix automatique", () => {
  const m = [{ mandatId: "ANCIEN", status: "revoked", familyId: "F1" }, { mandatId: "NOUVEAU", status: "active", familyId: "F1" }, { mandatId: "X", status: "active", familyId: "F2" }, { mandatId: "Y", status: "active", familyId: "F2" }];
  assert.equal(mandatDeRemplacement({ familyId: "F1" }, m), "NOUVEAU");
  assert.equal(mandatDeRemplacement({ familyId: "F2" }, m), null);
  assert.equal(mandatDeRemplacement({ familyId: "F3" }, m), null);
});

console.log(`\n✅ ${passes} tests passés`);

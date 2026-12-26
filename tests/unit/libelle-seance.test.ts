import assert from "node:assert/strict";
import { dureeSeance, laSeance } from "../../src/lib/libelle-seance";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}

test("durées : 2 h, 1 h 30, 45 min", () => {
  assert.equal(dureeSeance("14:00", "16:00"), "2 h");
  assert.equal(dureeSeance("10:00", "11:30"), "1 h 30");
  assert.equal(dureeSeance("16:30", "17:15"), "45 min");
});
test("« la séance de 2 h », « la séance d'1 h » (26/12/2026, pas « la journée »)", () => {
  assert.equal(laSeance("14:00", "16:00"), "la séance de 2 h");
  assert.equal(laSeance("09:00", "10:00"), "la séance d'1 h");
  assert.equal(laSeance("09:00", "10:15"), "la séance d'1 h 15");
  assert.equal(laSeance("16:30", "17:15"), "la séance de 45 min");
});
test("heures illisibles : « la séance » tout court", () => {
  assert.equal(laSeance("", "16:00"), "la séance");
  assert.equal(laSeance("16:00", "14:00"), "la séance");
});

console.log(`\n✅ ${passes} tests passés`);

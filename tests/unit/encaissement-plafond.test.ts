import assert from "node:assert/strict";
import { refusDepassement } from "../../src/lib/encaissement-plafond";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}

test("470 € sur une facture de 349 € : refusé, le message dit quoi faire (12/2026)", () => {
  const m = refusDepassement(349, 0, 470);
  assert.ok(m && m.includes("349,00 €") && m.includes("121,00 €"), m ?? "");
});
test("le reste dû exact passe, au centime près", () => {
  assert.equal(refusDepassement(349, 0, 349), null);
  assert.equal(refusDepassement(100, 33.33, 66.67), null);
  assert.ok(refusDepassement(100, 33.33, 66.68));
});
test("facture déjà réglée : refusé", () => {
  assert.ok(refusDepassement(349, 349, 10)!.includes("déjà entièrement réglée"));
});
test("une contre-passation (montant négatif) ou une facture à 0 € ne sont pas concernées", () => {
  assert.equal(refusDepassement(349, 349, -349), null);
  assert.equal(refusDepassement(0, 0, 10), null);
});

console.log(`\n✅ ${passes} tests passés`);

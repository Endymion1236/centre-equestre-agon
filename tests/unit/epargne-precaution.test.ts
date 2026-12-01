/**
 * tests/unit/epargne-precaution.test.ts — plafond de la déduction pour
 * épargne de précaution (01/12/2026).
 *   npx tsx tests/unit/epargne-precaution.test.ts
 */
import assert from "node:assert/strict";
import { BAREMES_DEP, baremeDep, controleDep, plafondDep } from "../../src/lib/epargne-precaution";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}

test("petit bénéfice : tout le bénéfice peut être déduit", () => {
  assert.equal(plafondDep(20_000, 2026).plafond, 20_000);
  assert.equal(plafondDep(33_234, 2026).plafond, 33_234);
  assert.equal(plafondDep(20_000.9, 2026).plafond, 20_000);
});

test("bénéfice nul ou déficit : aucune déduction", () => {
  assert.equal(plafondDep(0, 2026).plafond, 0);
  assert.equal(plafondDep(-5_000, 2026).plafond, 0);
});

test("deuxième tranche : 33 234 € + 30 % du surplus (bilan 2025 : 35 394 €)", () => {
  const p = plafondDep(35_394, 2026);
  assert.equal(p.plafond, 33_882);
  assert.equal(p.estime, false);
});

test("troisième tranche : 41 728 € + 20 % du surplus (bilan 2026 : 84 610 €)", () => {
  assert.equal(plafondDep(61_544, 2026).plafond, 41_728);
  assert.equal(plafondDep(84_610, 2026).plafond, 46_341);
});

test("le barème ne recule jamais d'une tranche à l'autre", () => {
  for (const b of BAREMES_DEP) {
    for (let i = 1; i < b.tranches.length; i++) {
      const avant = b.tranches[i - 1], t = b.tranches[i];
      const finAvant = avant.base + ((t.de - avant.de) * avant.taux) / 100;
      assert.ok(Math.abs(finAvant - t.base) <= 2, `tranche ${t.de} : ${finAvant} → ${t.base}`);
    }
  }
});

test("dernière tranche : montants estimés, maximum fixe", () => {
  const p = plafondDep(100_000, 2026);
  assert.equal(p.plafond, 48_651);
  assert.equal(p.estime, true);
  assert.equal(plafondDep(300_000, 2026).plafond, 50_960);
});

test("année sans barème : le plus récent connu sert, résultat dit estimé", () => {
  assert.equal(baremeDep(2027).bareme.annee, 2026);
  assert.equal(baremeDep(2027).autreAnnee, true);
  assert.equal(baremeDep(2024).bareme.annee, 2026);
  const p = plafondDep(35_394, 2027);
  assert.equal(p.anneeBareme, 2026);
  assert.equal(p.estime, true);
});

test("contrôle : déduction sous le plafond", () => {
  const c = controleDep({ annee: 2026, resultatFiscal: 84_610, epargnePrecaution: 40_000 });
  assert.equal(c.niveau, "ok");
  assert.equal(c.depassement, 0);
  assert.equal(c.epargneMinimale, 20_000);
});

test("contrôle : bilan 2026 du cabinet, 46 € au-dessus → à faire confirmer", () => {
  const c = controleDep({ annee: 2026, resultatFiscal: 84_610, epargnePrecaution: 46_387 });
  assert.equal(c.plafond, 46_341);
  assert.equal(c.depassement, 46);
  assert.equal(c.niveau, "a-confirmer");
  assert.equal(c.epargneMinimale, 23_194);
});

test("contrôle : dépassement franc", () => {
  const c = controleDep({ annee: 2026, resultatFiscal: 35_394, epargnePrecaution: 35_394 });
  assert.equal(c.niveau, "depasse");
  assert.equal(c.depassement, 1_512);
});

test("contrôle : pas d'épargne, rien à signaler", () => {
  const c = controleDep({ annee: 2025, resultatFiscal: 35_394 });
  assert.equal(c.niveau, "ok");
  assert.equal(c.epargneMinimale, 0);
});

test("plafond pluriannuel : cumul des déductions jusqu'à l'exercice", () => {
  const exercices = [
    { annee: 2024, epargnePrecaution: 60_000 },
    { annee: 2025, epargnePrecaution: 60_000 },
    { annee: 2026, epargnePrecaution: 40_000 },
    { annee: 2027, epargnePrecaution: 99_000 },
  ];
  const c = controleDep({ annee: 2026, resultatFiscal: 84_610, epargnePrecaution: 40_000 }, exercices);
  assert.equal(c.cumul, 160_000);
  assert.equal(c.cumulDepasse, true);
  const d = controleDep({ annee: 2025, resultatFiscal: 200_000, epargnePrecaution: 50_000 }, exercices);
  assert.equal(d.cumul, 110_000);
  assert.equal(d.cumulDepasse, false);
});

console.log(`\n✅ ${passes} tests passés`);

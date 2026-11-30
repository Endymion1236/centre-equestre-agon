/**
 * tests/unit/prevision-impot.test.ts — impôt sur le revenu du foyer (30/11/2026).
 *   npx tsx tests/unit/prevision-impot.test.ts
 */
import assert from "node:assert/strict";
import { FOYER_DEFAUT, impotDeLAnnee, lireFoyer, partsDeLAnnee } from "../../src/lib/prevision-impot";
import { impotSurLeRevenu } from "../../src/lib/projet-trois-ans";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}

test("parts : 1,5 jusqu'aux revenus 2026, 2 à partir de 2027", () => {
  assert.equal(partsDeLAnnee(FOYER_DEFAUT, 2026), 1.5);
  assert.equal(partsDeLAnnee(FOYER_DEFAUT, 2027), 2);
  assert.equal(partsDeLAnnee({ parts: {}, autresRevenus: {} }, 2030), 2);
});

test("revenus 2026 : bénéfice moins épargne de précaution, payé en 2027", () => {
  const r = impotDeLAnnee({ annee: 2026, resultatFiscal: 84_610, epargnePrecaution: 46_387 } as any, FOYER_DEFAUT);
  assert.equal(r.revenuAgricole, 38_223);
  assert.equal(r.parts, 1.5);
  assert.equal(r.payeEn, 2027);
  assert.equal(r.impot, impotSurLeRevenu(38_223, 1.5));
  assert.ok(r.impot > 2_000 && r.impot < 4_000, String(r.impot));
});

test("plus d'épargne de précaution = moins d'impôt ; autres revenus ajoutés", () => {
  const base = { annee: 2026, resultatFiscal: 84_610 } as any;
  const sans = impotDeLAnnee({ ...base, epargnePrecaution: 0 }, FOYER_DEFAUT).impot;
  const avec = impotDeLAnnee({ ...base, epargnePrecaution: 23_000 }, FOYER_DEFAUT).impot;
  assert.ok(avec < sans);
  const autres = impotDeLAnnee({ ...base, epargnePrecaution: 23_000 }, { ...FOYER_DEFAUT, autresRevenus: { "2026": 5_000 } });
  assert.ok(autres.impot > avec);
});

test("lecture : valeurs incohérentes écartées, défauts gardés", () => {
  const f = lireFoyer({ parts: { "2026": 2.5, "2027": 0, x: 3 }, autresRevenus: { "2026": "1200", "2025": -5 } });
  assert.equal(f.parts["2026"], 2.5);
  assert.equal(f.parts["2027"], 2);
  assert.deepEqual(f.autresRevenus, { "2026": 1200 });
});

console.log(`\n✅ ${passes} tests passés`);

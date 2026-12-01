/**
 * tests/unit/prevision-impot.test.ts — impôt sur le revenu du foyer (30/11/2026).
 *   npx tsx tests/unit/prevision-impot.test.ts
 */
import assert from "node:assert/strict";
import { FOYER_DEFAUT, impotDeLAnnee, lireFoyer, partsDeLAnnee, plafondPer } from "../../src/lib/prevision-impot";
import { impotSurLeRevenu } from "../../src/lib/projet-trois-ans";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}

test("parts : 1,5 jusqu'aux revenus 2026, 2 à partir de 2027", () => {
  assert.equal(partsDeLAnnee(FOYER_DEFAUT, 2026), 1.5);
  assert.equal(partsDeLAnnee(FOYER_DEFAUT, 2027), 2);
  assert.equal(partsDeLAnnee({ parts: {}, autresRevenus: {}, per: {} }, 2030), 2);
});

test("revenus 2026 : bénéfice moins épargne de précaution, payé en 2027", () => {
  const r = impotDeLAnnee({ annee: 2026, resultatFiscal: 84_610, epargnePrecaution: 46_387 } as any, FOYER_DEFAUT);
  assert.equal(r.revenuAgricole, 38_223);
  assert.equal(r.parts, 1.5);
  assert.equal(r.payeEn, 2027);
  assert.equal(r.per, 3_933); // 327,74 € par mois
  assert.equal(r.impot, impotSurLeRevenu(38_223 - 3_933, 1.5));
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

test("PER : déduit du revenu dans la limite du plafond ; sans PER, impôt plein", () => {
  const e = { annee: 2026, resultatFiscal: 84_610, epargnePrecaution: 30_000 } as any;
  const avec = impotDeLAnnee(e, FOYER_DEFAUT);
  const sans = impotDeLAnnee(e, { ...FOYER_DEFAUT, per: {} });
  assert.equal(sans.impot, impotSurLeRevenu(54_610, 1.5));
  assert.ok(sans.impot - avec.impot > 1_000, String(sans.impot - avec.impot)); // tranche à 30 %
  assert.equal(plafondPer(2026, 54_610), 5_461);
  assert.equal(plafondPer(2026, 10_000), 4_806); // au moins 10 % du PASS
  const trop = impotDeLAnnee(e, { ...FOYER_DEFAUT, per: { "2026": 9_000 } });
  assert.equal(trop.perDeduit, 5_461);
});

test("lecture : un ancien enregistrement sans PER reçoit les versements par défaut ; un PER vidé reste vide", () => {
  assert.equal(lireFoyer({ parts: {} }).per["2026"], 3_933);
  assert.deepEqual(lireFoyer({ per: {} }).per, {});
});

console.log(`\n✅ ${passes} tests passés`);

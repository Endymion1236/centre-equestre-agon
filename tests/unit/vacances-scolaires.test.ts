/**
 * tests/unit/vacances-scolaires.test.ts — zones en vacances sur le planning (30/11/2026).
 *   npx tsx tests/unit/vacances-scolaires.test.ts
 */
import assert from "node:assert/strict";
import { CALENDRIER_SCOLAIRE, prochainesVacances, vacancesDeLaSemaine, zonesEnVacances } from "../../src/lib/vacances-scolaires";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}
const semaine = (lundi: string) => Array.from({ length: 7 }, (_, i) => { const d = new Date(`${lundi}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); });

test("calendrier cohérent : chaque période finit après son début", () => {
  for (const p of CALENDRIER_SCOLAIRE) assert.ok(p.reprise > p.debut, `${p.nom} ${p.debut}`);
});

test("zones en vacances un jour donné ; le jour de reprise n'en fait plus partie", () => {
  assert.deepEqual(zonesEnVacances("2027-02-15"), ["A", "C"]);
  assert.deepEqual(zonesEnVacances("2027-02-22"), ["A", "B"]); // C reprend le 22, B est parti le 20
  assert.deepEqual(zonesEnVacances("2026-12-25"), ["A", "B", "C"]);
  assert.deepEqual(zonesEnVacances("2026-11-02"), []);
  assert.deepEqual(zonesEnVacances("2026-08-15"), ["A", "B", "C"]);
});

test("semaine du 15 février 2027 : zone C toute la semaine, A toute la semaine, B à partir du samedi", () => {
  const v = vacancesDeLaSemaine(semaine("2027-02-15"));
  assert.deepEqual(v.map((x) => [x.zones.join(), x.joursDansLaSemaine]), [["C", 7], ["A", 7], ["B", 2]]);
  assert.equal(v[2].libelle, "Zone B · Hiver du 20/02 au 07/03");
});

test("Noël : toutes les zones regroupées", () => {
  const v = vacancesDeLaSemaine(semaine("2026-12-21"));
  assert.equal(v.length, 1);
  assert.equal(v[0].libelle, "Toutes les zones · Noël du 19/12 au 03/01");
});

test("semaine sans vacances : les prochaines, avec le délai", () => {
  assert.deepEqual(vacancesDeLaSemaine(semaine("2026-11-30")), []);
  const p = prochainesVacances("2026-11-30")!;
  assert.equal(p.nom, "Noël");
  assert.equal(p.semaines, 3);
  assert.match(p.libelle, /Toutes les zones · Noël à partir du 19\/12 \(dans 3 semaines\)/);
});

test("dates à confirmer signalées", () => {
  const v = vacancesDeLaSemaine(semaine("2028-02-21"));
  assert.ok(v.some((x) => x.aConfirmer && /à confirmer/.test(x.libelle)));
});

console.log(`\n✅ ${passes} tests passés`);

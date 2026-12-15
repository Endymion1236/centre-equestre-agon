/**
 * tests/unit/vacances-scolaires.test.ts — zones en vacances sur le planning (30/11/2026).
 *   npx tsx tests/unit/vacances-scolaires.test.ts
 */
import assert from "node:assert/strict";
import { CALENDRIER_SCOLAIRE, prochainesVacances, vacancesDeLaSemaine, zonesEnVacances, grilleMois } from "../../src/lib/vacances-scolaires";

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
  assert.deepEqual(zonesEnVacances("2027-02-15", undefined, ["A", "B", "C"]), ["A", "C"]);
  assert.deepEqual(zonesEnVacances("2027-02-22", undefined, ["A", "B", "C"]), ["A", "B"]); // C reprend le 22, B est parti le 20
  assert.deepEqual(zonesEnVacances("2026-12-25", undefined, ["A", "B", "C"]), ["A", "B", "C"]);
  assert.deepEqual(zonesEnVacances("2026-11-02"), []);
  // Planning : seules la zone B et Paris (C) sont suivies.
  assert.deepEqual(zonesEnVacances("2027-02-15"), ["C"]);
  assert.deepEqual(zonesEnVacances("2027-02-22"), ["B"]);
  assert.deepEqual(zonesEnVacances("2026-12-25"), ["B", "C"]);
  assert.deepEqual(zonesEnVacances("2026-08-15"), ["B", "C"]);
});

test("semaine du 15 février 2027 : Paris toute la semaine, zone B à partir du samedi, zone A non affichée", () => {
  const v = vacancesDeLaSemaine(semaine("2027-02-15"));
  assert.deepEqual(v.map((x) => [x.zones.join(), x.joursDansLaSemaine]), [["C", 7], ["B", 2]]);
  assert.equal(v[0].libelle, "Zone C (Paris) · Hiver du 06/02 au 21/02");
  assert.equal(v[1].libelle, "Zone B (nous) · Hiver du 20/02 au 07/03");
  assert.equal(vacancesDeLaSemaine(semaine("2027-02-15"), undefined, ["A", "B", "C"]).length, 3);
});

test("une semaine où seule la zone A est en vacances : rien d'affiché", () => {
  // Printemps 2027 : C du 03/04 au 18/04, A du 10/04 au 25/04, B du 17/04 au 02/05 → la semaine du 19/04 a A et B.
  assert.deepEqual(vacancesDeLaSemaine(semaine("2027-04-19")).map((x) => x.zones.join()), ["B"]);
  const p = prochainesVacances("2028-02-20", undefined, "2028-02-20")!; // A part le 19/02/2028, déjà passée pour B et C
  assert.notEqual(p.zones.join(), "A");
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


test("grille de décembre 2026 : lundi en tête, Noël coloré (zones B et C)", () => {
  const g = grilleMois(2026, 12);
  assert.equal(g[0][0].jour, "2026-11-30");
  assert.equal(g[0][0].duMois, false);
  assert.equal(g[g.length - 1][6].jour, "2027-01-03");
  const noel = g.flat().find((j) => j.jour === "2026-12-25")!;
  assert.deepEqual(noel.zones, ["B", "C"]);
  assert.equal(noel.vacances, "Noël");
  const avant = g.flat().find((j) => j.jour === "2026-12-15")!;
  assert.deepEqual(avant.zones, []);
  assert.equal(avant.vacances, null);
});

test("grille : un mois qui commence un lundi ne garde pas de semaine vide", () => {
  const g = grilleMois(2027, 2); // 1er février 2027 = lundi
  assert.equal(g[0][0].jour, "2027-02-01");
  assert.ok(g.every((s) => s.some((j) => j.duMois)));
});

console.log(`\n✅ ${passes} tests passés`);

/**
 * tests/unit/cockpit-exercice.test.ts — cockpit de l'année en cours (30/11/2026).
 *   npx tsx tests/unit/cockpit-exercice.test.ts
 */
import assert from "node:assert/strict";
import { cockpitExercice, moisExercice, posteDuCompte, profilDepenses } from "../../src/lib/cockpit-exercice";
import { POSTES_DEPENSES_2026 } from "../../src/lib/projet-trois-ans";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}
const proche = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b} (± ${tol})`);

test("compte du cabinet → poste du projet", () => {
  assert.equal(posteDuCompte("60143000"), "aliments");
  assert.equal(posteDuCompte("60278100"), "aliments");
  assert.equal(posteDuCompte("62250000"), "veterinaire");
  assert.equal(posteDuCompte("61562000"), "entretien");
  assert.equal(posteDuCompte("61323000"), "loyers");
  assert.equal(posteDuCompte("62262000"), "honoraires");
  assert.equal(posteDuCompte("62710000"), "banque");
  assert.equal(posteDuCompte("62880000"), "cotisations");
  assert.equal(posteDuCompte("63330000"), "impots");
  assert.equal(posteDuCompte("64110000"), null);
  assert.equal(posteDuCompte("21830000"), null);
  assert.equal(posteDuCompte("66120000"), null);
});

test("calendrier des dépenses de 2025-2026 : douze poids qui font 1", () => {
  const p = profilDepenses(2027);
  assert.equal(p.size, 12);
  proche([...p.values()].reduce((s, x) => s + x, 0), 1, 1e-9);
  assert.deepEqual([moisExercice(2027)[0], moisExercice(2027)[11]], ["2026-07", "2027-06"]);
});

test("cockpit : réel des mois tenus + estimé des mois du cabinet + budget à venir", () => {
  const postes = [{ id: "aliments", libelle: "Aliments", montant: 12_000, hausse: null }, { id: "carburant", libelle: "Carburant", montant: 1_200, hausse: null }];
  const c = cockpitExercice({ anneeFin: 2027, dernierMoisClos: "2026-10", depensesDepuis: "2026-08", postes, reels: [
    { mois: "2026-08", parPoste: { aliments: 2_000, carburant: 100 } },
    { mois: "2026-09", parPoste: { aliments: 1_000 } },
    { mois: "2026-10", parPoste: { aliments: 1_500, autres: 80 } },
  ] });
  const poids = profilDepenses(2027);
  const al = c.lignes.find((l) => l.id === "aliments")!;
  assert.equal(al.realise, 4_500);
  proche(al.estimeMoisNonTenus, 12_000 * poids.get("2026-07")!, 1);
  const avenir = moisExercice(2027).filter((m) => m > "2026-10").reduce((s, m) => s + poids.get(m)!, 0);
  proche(al.resteAVenir, 12_000 * avenir, 1);
  proche(al.annee, al.realise + al.estimeMoisNonTenus + al.resteAVenir, 1);
  assert.equal(c.moisEcoules, 4);
  // Une dépense sans poste connu fait apparaître « Autres ».
  const autres = c.lignes.find((l) => l.id === "autres")!;
  assert.equal(autres.realise, 80);
  assert.equal(c.postesAlimentes.find((x) => x.id === "autres")!.montant, 80);
  assert.equal(c.postesAlimentes.find((x) => x.id === "aliments")!.montant, al.annee);
});

test("début d'exercice (rien d'écoulé) : l'année = le budget", () => {
  const c = cockpitExercice({ anneeFin: 2027, dernierMoisClos: "2026-06", depensesDepuis: "2026-08", postes: POSTES_DEPENSES_2026, reels: [] });
  assert.equal(c.moisEcoules, 0);
  proche(c.totaux.annee, Math.round(POSTES_DEPENSES_2026.reduce((s, p) => s + p.montant, 0)), 20);
});

console.log(`\n✅ ${passes} tests passés`);

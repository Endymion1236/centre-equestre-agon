/**
 * tests/unit/recap-cartes.test.ts — récapitulatif des frais de carte face aux encaissements (01/12/2026).
 *   npx tsx tests/unit/recap-cartes.test.ts
 */
import assert from "node:assert/strict";
import { canalDuContrat, canalDuMode, comparerRecap, lireRecap } from "../../src/lib/recap-cartes";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}

// Récapitulatif d'octobre 2026 tel que lu sur le PDF du Crédit Agricole.
const lecture = {
  periodeDebut: "01.10.2026", periodeFin: "31.10.2026",
  contrats: [
    { numero: "1535124", libelle: "PAIEMENT DE PROXIMITE", type: "proximite", nombre: 37, montant: "7 354,40", commissions: 30.66 },
    { numero: "8067954", libelle: "E-COMMERCE DE CAWL", type: "distance", nombre: 48, montant: 5798.6, commissions: 29.03 },
    { numero: "1535134", libelle: "PAIEMENT SANS CONTACT", type: "proximite", nombre: 36, montant: 2420.2, commissions: 8.82 },
  ],
  services: [{ libelle: "Solution paiement en ligne", ht: 52.3, tva: 10.46, ttc: 62.76 }, { libelle: "Autres Services", ht: 10, tva: 0, ttc: 10 }],
  total: { nombre: 121, montant: 15573.2, commissions: 68.51 },
};

test("canaux : proximité et sans contact au terminal, e-commerce CAWL en ligne", () => {
  assert.equal(canalDuContrat("proximite", "PAIEMENT SANS CONTACT"), "terminal");
  assert.equal(canalDuContrat("distance", "E-COMMERCE DE CAWL"), "en-ligne");
  assert.equal(canalDuContrat("", "E-COMMERCE DE CAWL"), "en-ligne");
  assert.equal(canalDuMode("cb_terminal"), "terminal");
  assert.equal(canalDuMode("cb"), "en-ligne");
  assert.equal(canalDuMode("especes"), null);
});

test("lecture d'octobre : mois, dates, sommes justes sans avertissement", () => {
  const r = lireRecap(lecture)!;
  assert.equal(r.mois, "2026-10");
  assert.equal(r.periodeFin, "2026-10-31");
  assert.equal(r.contrats[0].montant, 7354.4);
  assert.deepEqual(r.avertissements, []);
});

test("lecture fausse : la somme des contrats ne fait pas le total → avertissement", () => {
  const r = lireRecap({ ...lecture, contrats: lecture.contrats.slice(1) })!;
  assert.equal(r.avertissements.length, 1);
  assert.match(r.avertissements[0], /vérifiez la lecture/);
  assert.equal(lireRecap({ contrats: [] }), null);
});

test("comparaison : terminal juste, en ligne avec un paiement oublié, corrections comptées", () => {
  const r = lireRecap(lecture)!;
  const encs = [
    { montant: 9774.6, mode: "cb_terminal", jour: "2026-10-12" },
    { montant: 50, mode: "cb_terminal", jour: "2026-10-13" },
    { montant: -50, mode: "cb_terminal", jour: "2026-10-14", correctionDe: "x" }, // saisi en carte par erreur, corrigé
    { montant: 5758.6, mode: "cb_online", jour: "2026-10-20" },
    { montant: 999, mode: "cb_online", jour: "2026-11-01" }, // autre mois
    { montant: 80, mode: "especes", jour: "2026-10-20" },
  ];
  const c = comparerRecap(r, encs);
  const [terminal, enLigne] = c.canaux;
  assert.equal(terminal.ok, true);
  assert.equal(terminal.application.corrections, -50);
  assert.equal(terminal.application.nombre, 2);
  assert.equal(terminal.banque.montant, 9774.6);
  assert.equal(enLigne.ecart, -40);
  assert.equal(c.ecartTotal, -40);
  assert.equal(c.frais.total, 141.27);
  assert.equal(c.frais.services.tva, 10.46);
  assert.equal(c.inversionProbable, false);
});

test("paiement saisi dans le mauvais canal : signalé comme inversion", () => {
  const r = lireRecap(lecture)!;
  const c = comparerRecap(r, [
    { montant: 9774.6 - 60, mode: "cb_terminal", jour: "2026-10-05" },
    { montant: 5798.6 + 60, mode: "cb_online", jour: "2026-10-05" },
  ]);
  assert.equal(c.inversionProbable, true);
  assert.equal(c.ecartTotal, 0);
});

console.log(`\n✅ ${passes} tests passés`);

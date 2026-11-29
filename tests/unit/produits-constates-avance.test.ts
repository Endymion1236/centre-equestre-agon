/**
 * tests/unit/produits-constates-avance.test.ts — ventes à reporter sur l'exercice suivant (29/11/2026).
 *   npx tsx tests/unit/produits-constates-avance.test.ts
 */
import assert from "node:assert/strict";
import { calculerPca, csvPca, moisDeSaisonApres, type CommandePca } from "../../src/lib/produits-constates-avance";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}
const cmd = (patch: Partial<CommandePca>): CommandePca => ({ id: "c", famille: "MARTIN", facture: "F-2027-0100", dateEmission: "2027-05-10", lignes: [], ...patch });
const calc = (commandes: CommandePca[], extra: Partial<Parameters<typeof calculerPca>[0]> = {}) =>
  calculerPca({ dateCloture: "2027-06-30", commandes, datesCreneaux: {}, cartes: {}, ...extra });

test("stage de juillet vendu en mai : reporté en entier ; stage à cheval : au prorata des jours", () => {
  const r = calc([cmd({ lignes: [
    { activityTitle: "Stage été", priceHT: 200, priceTTC: 211, stageDates: [{ date: "2027-07-05" }, { date: "2027-07-06" }] },
    { activityTitle: "Stage fin juin", priceHT: 100, priceTTC: 105.5, stageDates: [{ date: "2027-06-29" }, { date: "2027-06-30" }, { date: "2027-07-01" }, { date: "2027-07-02" }] },
  ] })]);
  assert.equal(r.details[0].pcaHT, 200);
  assert.equal(r.details[1].pcaHT, 50); assert.equal(r.details[1].part, 0.5);
  assert.equal(r.totaux.stage.ht, 250);
});

test("séance datée par son créneau ; vente émise après la clôture : hors de l'exercice", () => {
  const r = calc([
    cmd({ id: "a", lignes: [{ activityTitle: "Balade", priceHT: 30, priceTTC: 31.65, creneauId: "cr1" }] }),
    cmd({ id: "b", dateEmission: "2027-07-02", lignes: [{ activityTitle: "Balade", priceHT: 30, priceTTC: 31.65, creneauId: "cr1" }] }),
    cmd({ id: "c", lignes: [{ activityTitle: "Cours passé", priceHT: 20, priceTTC: 21.1, creneauId: "cr0" }] }),
  ], { datesCreneaux: { cr1: "2027-07-14", cr0: "2027-06-12" } });
  assert.deepEqual(r.details.map(d => [d.commandeId, d.nature, d.pcaHT]), [["a", "seance", 30]]);
});

test("forfait annuel : saison suivante vendue en juin reportée en entier, saison en cours terminée au 30 juin", () => {
  assert.equal(moisDeSaisonApres(2027, "2027-06-30"), 10);
  assert.equal(moisDeSaisonApres(2026, "2027-06-30"), 0);
  assert.equal(moisDeSaisonApres(2026, "2026-11-30"), 7);
  const r = calc([
    cmd({ id: "n1", forfait: true, saisonForfait: 2027, lignes: [{ activityTitle: "Forfait 2027-2028", priceHT: 500, priceTTC: 527.5 }] }),
    cmd({ id: "n0", forfait: true, saisonForfait: 2026, lignes: [{ activityTitle: "Forfait 2026-2027", priceHT: 500, priceTTC: 527.5 }] }),
  ]);
  assert.deepEqual(r.details.map(d => [d.commandeId, d.pcaHT]), [["n1", 500]]);
});

test("carte de séances : séances non prises à la clôture (celles prises après comptent comme restantes)", () => {
  const r = calc([cmd({ lignes: [{ activityTitle: "Carte 10", priceHT: 237, priceTTC: 250, cardId: "k" }] })], {
    cartes: { k: { totalSessions: 10, history: [
      { creneauDate: "2027-05-02" }, { creneauDate: "2027-05-09" }, { creneauDate: "2027-05-16", presence: "absent" },
      { creneauDate: "2027-06-20", annule: true }, { date: "2027-06-27" }, { creneauDate: "2027-07-04" }, { credit: true, date: "2027-06-01" },
    ] } },
  });
  assert.equal(r.details[0].part, 0.7);
  assert.equal(r.details[0].pcaHT, 165.9);
  assert.equal(r.totaux.carte.ht, 165.9);
});

test("ligne sans date (cotisation, licence) : rien de reporté, listée à part", () => {
  const r = calc([cmd({ lignes: [{ activityTitle: "Cotisation", priceHT: 25, priceTTC: 30 }] })]);
  assert.equal(r.details.length, 0);
  assert.deepEqual(r.nonDatees.map(x => x.libelle), ["Cotisation"]);
});

test("CSV pour le cabinet : une ligne par vente reportée et le total, virgule décimale", () => {
  const r = calc([cmd({ lignes: [{ activityTitle: "Stage; été", priceHT: 200, priceTTC: 211, stageDates: [{ date: "2027-07-05" }] }] })]);
  const csv = csvPca(r).trim().split("\n");
  assert.equal(csv.length, 3);
  assert.match(csv[1], /"Stage; été";200,00;100 %;200,00;211,00/);
  assert.match(csv[2], /^Total;.*;200,00;211,00;$/);
});

console.log(`\n✅ ${passes} tests passés`);

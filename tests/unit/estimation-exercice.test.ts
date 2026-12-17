/**
 * tests/unit/estimation-exercice.test.ts — résultat estimé de l'exercice en cours (29/11/2026).
 *   npx tsx tests/unit/estimation-exercice.test.ts
 */
import assert from "node:assert/strict";
import { DEBUT_DEPENSES_APPLICATION } from "../../src/lib/estimation-exercice-dates";
import { DEBUT_ACHATS_APPLICATION } from "../../src/lib/fec-achats-banque";
import { GRAND_LIVRE_2025_2026, GRAND_LIVRE_2024_2025, FORFAITS_ANNUELS, etalerForfaits, ETES_PRECEDENTS, REFERENCE_MENSUELLE_2024_2025, PREVISIONS_2026_2027, BILAN_2025_2026, REFERENCE_MENSUELLE_2025_2026, estimerExercice, moisDeLExercice, type EntreesEstimation } from "../../src/lib/estimation-exercice";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}
const base = (patch: Partial<EntreesEstimation> = {}): EntreesEstimation => ({
  exercice: "2026-2027", dernierMoisClos: "2026-10", depensesDepuis: "2026-08", reference: BILAN_2025_2026, encaisseN1: [],
  donnees: [
    { mois: "2026-07", encaisseTTC: 50_000, tvaCollectee: 2_600, depensesTTC: 0, tvaDeductible: 0, masse: 7_000 },
    { mois: "2026-08", encaisseTTC: 45_000, tvaCollectee: 2_400, depensesTTC: 11_000, tvaDeductible: 900, masse: 7_000 },
    { mois: "2026-09", encaisseTTC: 40_000, tvaCollectee: 2_100, depensesTTC: 10_000, tvaDeductible: 800, masse: 6_000 },
    { mois: "2026-10", encaisseTTC: 20_000, tvaCollectee: 1_000, depensesTTC: 9_000, tvaDeductible: 700, masse: 6_000 },
  ],
  ...patch,
});

test("12 mois de juillet à juin", () => {
  assert.deepEqual(moisDeLExercice("2026-2027").slice(0, 2), ["2026-07", "2026-08"]);
  assert.equal(moisDeLExercice("2026-2027")[11], "2027-06");
});

test("mois écoulés réels (CA HT = encaissé − TVA collectée), juillet au rythme du bilan pour les dépenses", () => {
  const r = estimerExercice(base());
  assert.equal(r.mois[0].ca, 47_400); assert.equal(r.mois[0].statutCa, "realise");
  assert.equal(r.mois[0].statutDepenses, "estime"); assert.equal(r.mois[0].depenses, Math.round(BILAN_2025_2026.depenses / 12));
  assert.equal(r.mois[1].depenses, 10_100); assert.equal(r.mois[1].statutDepenses, "realise");
  assert.equal(r.caRealise, 47_400 + 42_600 + 37_900 + 19_000);
  assert.ok(r.avertissements.some(a => /cabinet/.test(a)));
});

test("sans historique de l'an dernier : CA de l'exercice = CA du bilan, avertissement", () => {
  const r = estimerExercice(base());
  assert.equal(r.tendance, null);
  assert.equal(r.caAnnuel, 298_084);
  assert.ok(Math.abs(r.mois.reduce((s, m) => s + m.ca, 0) - 298_084) <= 12);
});

test("avec l'an dernier : tendance des mois écoulés appliquée, mois à venir répartis comme l'an dernier", () => {
  const encaisseN1 = [["2025-07", 50_000], ["2025-08", 45_000], ["2025-09", 40_000], ["2025-10", 20_000],
    ["2025-11", 10_000], ["2025-12", 10_000], ["2026-01", 10_000], ["2026-02", 20_000], ["2026-03", 10_000], ["2026-04", 30_000], ["2026-05", 10_000], ["2026-06", 20_000]]
    .map(([mois, encaisseTTC]) => ({ mois: mois as string, encaisseTTC: encaisseTTC as number }));
  const r = estimerExercice(base({ encaisseN1, donnees: base().donnees.map(d => ({ ...d, encaisseTTC: d.encaisseTTC * 1.1 })) }));
  assert.equal(r.tendance, 1.1);
  assert.equal(r.caAnnuel, Math.round(298_084 * 1.1));
  const avril = r.mois.find(m => m.mois === "2027-04")!, mai = r.mois.find(m => m.mois === "2027-05")!;
  assert.ok(Math.abs(avril.ca - 3 * mai.ca) <= 2, "avril pèse 3 fois mai, comme l'an dernier");
});

test("mois à venir : charges et salaires au rythme des mois réels (≥ 3 mois)", () => {
  const r = estimerExercice(base());
  const dec = r.mois.find(m => m.mois === "2026-12")!;
  assert.equal(dec.depenses, Math.round((10_100 + 9_200 + 8_300) / 3));
  assert.equal(dec.personnel, Math.round((7_000 + 7_000 + 6_000 + 6_000) / 4));
});

test("trimestres : T1 réalisé, T2 partiel, T3-T4 estimés", () => {
  const r = estimerExercice(base());
  assert.deepEqual(r.trimestres.map(t => [t.realise, t.partiel]), [[true, false], [false, true], [false, false], [false, false]]);
  assert.equal(r.trimestres[0].solde, r.trimestres[0].ca - r.trimestres[0].depenses - r.trimestres[0].personnel);
});

test("résultat fiscal = comptable + rémunération réintégrée + autres réintégrations ; cotisations de la prévision MSA prises", () => {
  const r = estimerExercice(base({ cotisationsExploitant: 11_140 }));
  assert.equal(r.resultatFiscal, r.resultatComptable + 24_000 + 5_099);
  assert.equal(r.lignes.find(l => /Cotisations MSA/.test(l.libelle))!.montant, -11_140);
  // Sans aide à l'apprentissage par défaut (prudent).
  assert.equal(r.lignes.find(l => /Aides/.test(l.libelle))!.montant, 0);
});

test("le bilan 2025-2026 se retrouve : charges de personnel 91 615 € une fois l'aide déduite", () => {
  const b = BILAN_2025_2026;
  assert.ok(Math.abs(b.personnelSalaries + b.remunerationExploitant + b.cotisationsExploitant - b.aidesEmploi - 91_615) <= 3);
});

test("même date de début des dépenses que le FEC", () => {
  assert.equal(DEBUT_DEPENSES_APPLICATION, DEBUT_ACHATS_APPLICATION.slice(0, 7));
});

test("Grand-Livre 2025-2026 : ventes 274 855 € au journal des ventes, 12 mois", () => {
  assert.equal(GRAND_LIVRE_2025_2026.length, 12);
  assert.equal(GRAND_LIVRE_2025_2026.reduce((s, m) => s + m.ca, 0), 274_855);
});

test("avec le Grand-Livre : tendance = CA HT réalisé / mêmes mois de l'an dernier, mois à venir = même mois × tendance", () => {
  const ref = REFERENCE_MENSUELLE_2025_2026, ca = (i: number) => ref[i].ca, dep = (i: number) => ref[i].depenses;
  const r = estimerExercice(base({ referenceMensuelle: ref }));
  const realise = 47_400 + 42_600 + 37_900 + 19_000, refEcoules = ca(0) + ca(1) + ca(2) + ca(3);
  assert.equal(r.source, "grand-livre");
  assert.equal(r.tendance, Math.round((realise / refEcoules) * 1000) / 1000);
  assert.ok(Math.abs(r.mois.find(m => m.mois === "2027-04")!.ca - ca(9) * (realise / refEcoules)) <= 1);
  // Juillet (dépenses tenues par le cabinet) : celles de juillet 2025.
  assert.equal(r.mois[0].depenses, dep(0));
  const ratio = (10_100 + 9_200 + 8_300) / (dep(1) + dep(2) + dep(3));
  assert.ok(Math.abs(r.mois.find(m => m.mois === "2026-11")!.depenses - dep(4) * ratio) <= 1);
});

test("comparatif : chaque trimestre et chaque mois portent les chiffres de l'an dernier", () => {
  const ref = REFERENCE_MENSUELLE_2025_2026;
  const r = estimerExercice(base({ referenceMensuelle: ref }));
  const t = ref.slice(0, 3);
  assert.deepEqual(r.trimestres[0].n1, { ca: t.reduce((s, m) => s + m.ca, 0), depenses: t.reduce((s, m) => s + m.depenses, 0), personnel: t.reduce((s, m) => s + m.personnel, 0),
    solde: t.reduce((s, m) => s + m.ca - m.depenses - m.personnel, 0) });
  assert.equal(r.mois[3].n1?.ca, ref[3].ca);
  assert.equal(estimerExercice(base()).trimestres[0].n1, undefined, "sans Grand-Livre, pas de comparatif");
});

test("forfaits annuels facturés en septembre (Céleris) étalés de septembre à juin : septembre 2025 ne vaut plus 52 351 €", () => {
  const f = FORFAITS_ANNUELS["2025-2026"];
  const part = (f.septembre - f.niveauHabituel) + (f.octobre - f.niveauHabituel);
  const ref = etalerForfaits(GRAND_LIVRE_2025_2026, f);
  assert.equal(ref[2].ca, Math.round(52_351 - (f.septembre - f.niveauHabituel) + part / 10));
  assert.equal(ref[0].ca, 45_759, "juillet-août inchangés");
  assert.equal(ref[11].ca, Math.round(24_061 + part / 10));
  assert.ok(Math.abs(ref.reduce((s, m) => s + m.ca, 0) - 274_855) <= 3, "total de l'année inchangé");
});

test("amortissements et intérêts de l'exercice en cours : ceux des tableaux du bilan (23 375 €, 3 097 €), pas ceux de l'an dernier", () => {
  const r = estimerExercice(base({ previsions: PREVISIONS_2026_2027 }));
  assert.equal(r.lignes.find(l => l.libelle === "Amortissements")!.montant, -23_375);
  assert.equal(r.lignes.find(l => /Intérêts/.test(l.libelle))!.montant, -(3_097 + 278));
  assert.equal(estimerExercice(base()).lignes.find(l => l.libelle === "Amortissements")!.montant, -29_205);
});

test("deux ans : 2024-2025 retombe sur le bilan 2025 (ventes + payé d'avance repris), et s'affiche en N-2", () => {
  // Ventes + payé d'avance repris − payé d'avance constaté + 750 € passés au journal d'achats = 277 162 € du bilan.
  assert.ok(Math.abs(GRAND_LIVRE_2024_2025.reduce((s, m) => s + m.ca, 0) + ETES_PRECEDENTS[0].pcaReprisEnJuillet - ETES_PRECEDENTS[0].pcaConstateAuJuin + 750 - 277_162) <= 3, "arrondis mensuels");
  const r = estimerExercice(base({ referenceMensuelle: REFERENCE_MENSUELLE_2025_2026, referenceMensuelleN2: REFERENCE_MENSUELLE_2024_2025 }));
  assert.equal(r.mois[0].n2?.ca, 53_697);
  assert.equal(r.trimestres[0].n2?.ca, REFERENCE_MENSUELLE_2024_2025.slice(0, 3).reduce((s, m) => s + m.ca, 0));
});


test("avances de l'été (17/12/2026) : reprises en juillet − estimées au 30 juin, dans le résultat", () => {
  const sans = estimerExercice(base());
  const saisie = estimerExercice(base({ avancesEte: { reprisesEnJuillet: 40_442, estimeesFinExercice: 30_000 } }));
  const l = saisie.lignes.find(x => /Avances de l'été/.test(x.libelle))!;
  assert.equal(l.montant, 10_442);
  assert.equal(saisie.resultatComptable - sans.resultatComptable, 10_442);
  assert.equal(saisie.resultatFiscal - sans.resultatFiscal, 10_442);
  assert.deepEqual(saisie.avancesEte, { reprises: 40_442, finExercice: 30_000, saisie: true, net: 10_442 });
  assert.equal(sans.lignes.some(x => /Avances de l'été/.test(x.libelle)), false, "sans reprise connue : pas de ligne");
  // Sans estimation saisie : reprises × tendance des ventes.
  const auto = estimerExercice(base({ avancesEte: { reprisesEnJuillet: 40_442 } }));
  assert.equal(auto.avancesEte!.saisie, false);
  assert.equal(auto.avancesEte!.finExercice, Math.round(40_442 * (auto.tendance ?? 1)));
});

console.log(`\n✅ ${passes} tests passés`);

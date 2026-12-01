/**
 * tests/unit/prevision-msa.test.ts — prévision des cotisations MSA de l'exploitant (29/11/2026).
 *   npx tsx tests/unit/prevision-msa.test.ts
 */
import assert from "node:assert/strict";
import { lireParametresMsa, PARAMETRES_MSA_DEFAUT } from "../../src/lib/prevision-msa-donnees";
import { assietteMsa, assietteDeLAnnee, complementAPrevoir, cotisationsMsa, revenuProfessionnel, tauxInterpole, BAREME_MSA_2026 } from "../../src/lib/prevision-msa";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}
const montant = (c: ReturnType<typeof cotisationsMsa>, libelle: string) => c.lignes.find(l => l.libelle === libelle)!.montant;

test("bilan 2025 : 35 394 € de résultat fiscal → 26 192 € d'assiette (abattement 26 %)", () => {
  assert.equal(revenuProfessionnel({ resultatFiscal: 35_394 }), 35_394);
  assert.equal(assietteMsa(35_394), 26_192);
});

test("le bordereau du 03/11/2026 retrouvé ligne à ligne : 10 734 €", () => {
  const c = cotisationsMsa(26_192);
  assert.equal(montant(c, "Assurance maladie, maternité"), 867);
  assert.equal(montant(c, "Invalidité"), 288);
  assert.equal(montant(c, "Retraite de base plafonnée"), 4_492);
  assert.equal(montant(c, "Retraite de base déplafonnée"), 189);
  assert.equal(montant(c, "Retraite complémentaire obligatoire"), 1_048);
  assert.equal(montant(c, "Retraite complémentaire additionnelle"), 319);
  assert.equal(montant(c, "Allocations familiales et logement"), 0);
  assert.equal(c.sociales, 8_013); assert.equal(c.etat, 2_541); assert.equal(c.tiers, 180);
  assert.equal(c.total, 10_734);
  assert.equal(c.estime, false, "au point constaté, rien n'est estimé");
});

test("exercice 2025-2026 : 84 610 − 46 387 d'épargne de précaution = 38 223 → assiette 28 285, taux interpolés signalés", () => {
  const revenu = revenuProfessionnel({ resultatFiscal: 84_610, epargnePrecaution: 46_387 });
  assert.equal(revenu, 38_223);
  assert.equal(assietteMsa(revenu), 28_285);
  const c = cotisationsMsa(28_285);
  assert.ok(c.estime);
  assert.ok(c.total > 10_734 && c.total < 12_500, `total ${c.total}`);
});

test("sans épargne de précaution : environ le double", () => {
  const avec = cotisationsMsa(assietteMsa(38_223)).total;
  const sans = cotisationsMsa(assietteMsa(84_610)).total;
  assert.ok(sans > 1.8 * avec, `${sans} vs ${avec}`);
  // Retraite plafonnée bornée au plafond de la Sécurité sociale.
  assert.equal(montant(cotisationsMsa(assietteMsa(84_610)), "Retraite de base plafonnée"), Math.round(48_060 * 0.1715));
});

test("revenu nul ou négatif : assiettes minimales (retraite 600 SMIC, RCO 1 820 SMIC, invalidité 11,5 % PASS)", () => {
  assert.equal(assietteMsa(-5_000), 0);
  const c = cotisationsMsa(0);
  assert.equal(montant(c, "Retraite de base plafonnée"), Math.round(600 * 12.02 * 0.1715));
  assert.equal(montant(c, "Retraite complémentaire obligatoire"), Math.round(1_820 * 12.02 * 0.04));
  assert.equal(montant(c, "Invalidité"), Math.round(0.115 * 48_060 * 0.011));
  assert.equal(montant(c, "Assurance maladie, maternité"), 0);
  assert.equal(montant(c, "CSG déductible"), 0);
});

test("taux interpolé : exact au point constaté, borné aux extrêmes, zéro sous le premier seuil", () => {
  assert.deepEqual(tauxInterpole(BAREME_MSA_2026.maladie, 26_192 / 48_060), { taux: 3.312, estime: false });
  assert.equal(tauxInterpole(BAREME_MSA_2026.maladie, 0.1).taux, 0);
  assert.equal(tauxInterpole(BAREME_MSA_2026.maladie, 5).taux, 8.5);
  const mi = tauxInterpole(BAREME_MSA_2026.rcoAdditionnelle, 1);
  assert.ok(mi.estime && mi.taux > 1.217 && mi.taux < 3);
});

test("allocations familiales : nulles sous 110 % du PASS, 3,10 % au-delà de 140 %", () => {
  assert.equal(montant(cotisationsMsa(50_000), "Allocations familiales et logement"), 0);
  assert.equal(montant(cotisationsMsa(80_000), "Allocations familiales et logement"), Math.round(80_000 * 0.031));
});

test("assiette annuelle (année d'avant) ou triennale (moyenne des 3 années d'avant)", () => {
  const ex = [{ annee: 2024, resultatFiscal: 20_000 }, { annee: 2025, resultatFiscal: 35_394 }, { annee: 2026, resultatFiscal: 84_610, epargnePrecaution: 46_387 }];
  assert.deepEqual(assietteDeLAnnee(ex, 2027, "annuelle"), { assiette: 28_285, annees: [2026] });
  assert.deepEqual(assietteDeLAnnee(ex, 2027, "triennale"), { assiette: Math.round((28_285 + 26_192 + 14_800) / 3), annees: [2026, 2025, 2024] });
  assert.equal(assietteDeLAnnee(ex.slice(1), 2027, "triennale"), null);
});

test("complément de novembre et mise de côté mensuelle", () => {
  assert.deepEqual(complementAPrevoir(11_600, 10_734), { complement: 866, parMois: 73 });
  assert.deepEqual(complementAPrevoir(10_000, 10_734), { complement: -734, parMois: 0 });
});

test("paramètres saisis : nettoyés, triés, sans doublon ; défauts = les deux bilans", () => {
  const p = lireParametresMsa({ option: "x", exercices: [{ annee: 2026, resultatFiscal: "84610", epargnePrecaution: 46387 }, { annee: 2024, resultatFiscal: 1 }, { annee: 2026, resultatFiscal: 5 }, { annee: "abc", resultatFiscal: 2 }], prelevements: { "2027": 10734, x: 3 } });
  assert.equal(p.option, "annuelle");
  // 2025, bilan définitif connu, complète l'enregistrement ; 2024 saisi n'est pas remplacé.
  assert.deepEqual(p.exercices.map(e => [e.annee, e.resultatFiscal, e.epargnePrecaution]), [[2024, 1, 0], [2025, 35394, 0], [2026, 84610, 46387]]);
  assert.deepEqual(p.prelevements, { "2027": 10734 });
  assert.deepEqual(PARAMETRES_MSA_DEFAUT.exercices.map((e) => e.resultatFiscal), [34_989, 35_394, 84_610]);
  assert.equal(PARAMETRES_MSA_DEFAUT.option, "triennale");
  assert.deepEqual(lireParametresMsa({}).exercices, []);
});

test("MSA 2027 en triennale : moyenne 2024-2026, moins chère que l'annuelle", () => {
  const t = assietteDeLAnnee(PARAMETRES_MSA_DEFAUT.exercices, 2027, "triennale")!;
  const a = assietteDeLAnnee(PARAMETRES_MSA_DEFAUT.exercices, 2027, "annuelle")!;
  assert.deepEqual(t.annees, [2026, 2025, 2024]);
  assert.equal(a.assiette, 40_411);
  assert.ok(cotisationsMsa(t.assiette).total < cotisationsMsa(a.assiette).total);
});

console.log(`\n✅ ${passes} tests passés`);

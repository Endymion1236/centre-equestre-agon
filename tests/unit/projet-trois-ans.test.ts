/**
 * tests/unit/projet-trois-ans.test.ts — projet à trois ans (embauches, investissements, impôt) (30/11/2026).
 *   npx tsx tests/unit/projet-trois-ans.test.ts
 */
import assert from "node:assert/strict";
import { dureeParCompte, immobilisationsDesDepenses } from "../../src/lib/projet-immobilisations";
import {
  capitalExistantSurExercice, capitalRestantDebut, coefficientReductionGenerale, coutSalarie, EMPRUNTS_30_06_2026, HYPOTHESES_DEFAUT,
  impotSurLeRevenu, impotSurLesSocietes, lireHypotheses, POSTES_DEPENSES_2026, depensesDeLExercice, detailEmprunts, mensualite, moisDeLExercice, nouvelEmpruntSurExercice, projeter, SMIC_MENSUEL,
} from "../../src/lib/projet-trois-ans";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}
const proche = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b} (± ${tol})`);
// Le bilan 2026 tel quel : personnel en un bloc, aide à l'apprentissage, sans
// investissement courant ni retraits — pour vérifier le recalage du calcul.
const BILAN = lireHypotheses({ ...HYPOTHESES_DEFAUT, personnelActuel: 76_515, aideMontant: 16_580, aideJusquA: 2027, embauches: [], renouvellementCourant: 0, revenuPourVivre: 0, amortissementsExistants: [23_375, 23_375, 23_375] });

test("exercice clos au 30 juin : juillet → juin", () => {
  assert.deepEqual([moisDeLExercice(2027)[0], moisDeLExercice(2027)[11]], ["2026-07", "2027-06"]);
});

test("réduction générale : maximale au SMIC, nulle à 3 SMIC", () => {
  proche(coefficientReductionGenerale(SMIC_MENSUEL), 0.3981, 0.0001);
  assert.equal(coefficientReductionGenerale(3 * SMIC_MENSUEL), 0);
  assert.ok(coefficientReductionGenerale(1.5 * SMIC_MENSUEL) < coefficientReductionGenerale(1.2 * SMIC_MENSUEL));
});

test("coût d'un salarié : au SMIC ≈ 23 000 €/an, plus cher au-dessus", () => {
  const smic = coutSalarie(1_440);
  assert.ok(smic.auSmic);
  proche(smic.coutAnnuel, 23_300, 600);
  assert.ok(coutSalarie(2_000).tauxCharges > smic.tauxCharges);
  proche(coutSalarie(720, 0.5).coutAnnuel, smic.coutAnnuel / 2, 50); // mi-temps au SMIC : la moitié
});

test("emprunts existants : capital au 30/06/2026 et remboursements décroissants", () => {
  proche(capitalRestantDebut(EMPRUNTS_30_06_2026, 2027), 79_977, 1);
  const k = [2027, 2028, 2029].map((a) => capitalExistantSurExercice(EMPRUNTS_30_06_2026, a));
  proche(k[0], 19_447, 2_000); // tableau du cabinet : 19 447 € à moins d'un an
  assert.ok(k[0] > k[1] && k[1] > k[2]);
});

test("nouvel emprunt : mensualité constante, capital remboursé en entier", () => {
  proche(mensualite(10_000, 0, 1), 833.33, 0.01);
  proche(mensualite(30_000, 4, 7), 410, 1);
  const total = [2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034].reduce((s, a) => s + nouvelEmpruntSurExercice(30_000, 4, 7, "2027-01", a).capital, 0);
  proche(total, 30_000, 5);
});

test("impôt sur le revenu : barème, parts, décote", () => {
  assert.equal(impotSurLeRevenu(10_000, 1), 0);
  proche(impotSurLeRevenu(38_223, 1.5), 2_841, 5);
  assert.ok(impotSurLeRevenu(60_000, 2) < impotSurLeRevenu(60_000, 1.5));
});

test("impôt sur les sociétés : 15 % puis 25 %", () => {
  assert.equal(impotSurLesSocietes(-5), 0);
  assert.equal(impotSurLesSocietes(40_000), 6_000);
  assert.equal(impotSurLesSocietes(52_500), 6_375 + 2_500);
});

test("hypothèses relues : bornées, listes nettoyées", () => {
  const h = lireHypotheses({ caBase: "abc", croissanceCa: 500, embauches: [{ netMensuel: 1600, debut: "2027-13" }], investissements: [{ montant: 5000, financement: "credit" }] });
  assert.equal(h.caBase, HYPOTHESES_DEFAUT.caBase);
  assert.equal(h.croissanceCa, 100);
  assert.equal(h.embauches[0].debut, "2027-07");
  assert.equal(h.investissements[0].financement, "comptant");
  assert.equal(lireHypotheses(null).embauches.length, 2); // salariés en poste par défaut
  assert.deepEqual(lireHypotheses({ embauches: [] }).embauches, []);
});

test("projet de base : retrouve le résultat 2026 recalé (amortissements et intérêts du nouvel exercice)", () => {
  const p = projeter(BILAN);
  // 2026 : 60 428 € de résultat + 5 272 € de MSA − 4 917 € de cession + 2 410 € (rémunération 26 410 → 24 000)
  // + 5 830 € d'amortissements en moins + 696 € d'intérêts en moins.
  // + 2 231 € : la CSG de l'exploitant n'est plus dans les dépenses (elle est dans sa MSA).
  proche(p.exercices[0].resultatAvantExploitant, 69_719 + 2_231, 5);
  assert.ok(p.exercices[1].aides === 0 && p.exercices[0].aides === 16_580);
});

test("deux embauches : coût compté à partir du mois d'arrivée, occasionnels déduits", () => {
  const h = lireHypotheses({ ...BILAN, embauches: [{ poste: "Moniteur", netMensuel: 1_440, quotite: 1, debut: "2027-01", economieOccasionnels: 12_000 }] });
  const p = projeter(h);
  proche(p.exercices[0].nouveauxSalaries, coutSalarie(1_440).coutMensuel * 6, 1);
  proche(p.exercices[0].economieOccasionnels, 6_000, 1);
  assert.ok(p.exercices[0].ir.resultatComptable < projeter(BILAN).exercices[0].ir.resultatComptable);
});

test("investissement : amorti à partir du mois d'achat ; comptant = sortie de trésorerie, emprunt = mensualités", () => {
  const base = projeter(BILAN);
  const comptant = projeter(lireHypotheses({ ...BILAN, investissements: [{ libelle: "Tracteur", montant: 24_000, date: "2027-01", dureeAmortissement: 5, financement: "comptant" }] }));
  assert.equal(comptant.exercices[0].amortissements - base.exercices[0].amortissements, 2_400); // 6 mois sur 60
  assert.equal(comptant.exercices[0].investissementsComptant, 24_000);
  const credit = projeter(lireHypotheses({ ...BILAN, investissements: [{ libelle: "Tracteur", montant: 24_000, date: "2027-01", dureeAmortissement: 5, financement: "emprunt", tauxEmprunt: 4, dureeEmprunt: 5 }] }));
  assert.equal(credit.exercices[0].investissementsComptant, 0);
  assert.ok(credit.exercices[0].interets > base.exercices[0].interets);
  assert.ok(credit.exercices[0].ir.tresorerieFin > comptant.exercices[0].ir.tresorerieFin);
});

test("épargne de précaution : moins de MSA et d'impôt, même trésorerie hors MSA", () => {
  const sans = projeter(HYPOTHESES_DEFAUT), avec = projeter({ ...HYPOTHESES_DEFAUT, epargnePrecaution: [30_000, 0, 0] });
  assert.ok(avec.exercices[0].ir.msa < sans.exercices[0].ir.msa);
  assert.ok(avec.exercices[0].ir.impotFoyer < sans.exercices[0].ir.impotFoyer);
  assert.ok(avec.alertes.some((a) => a.includes("Épargne de précaution")));
});

test("alertes : trésorerie sous le minimum", () => {
  const p = projeter({ ...BILAN, tresorerieDebut: 0, tresorerieMinimum: 50_000, retraitsPersonnels: 60_000 });
  assert.ok(p.alertes.some((a) => a.includes("sous le minimum")));
  assert.equal(p.capaciteInvestissement, 0);
});

test("comparaison des régimes : totaux sur la période", () => {
  const p = projeter(HYPOTHESES_DEFAUT);
  assert.equal(p.comparaison.ir, p.exercices.reduce((s, e) => s + e.ir.totalPrelevements, 0));
  assert.equal(p.comparaison.ecart, p.comparaison.ir - p.comparaison.is);
});

test("revenu pour vivre : retraits = revenu + impôt du foyer − rémunération ; à l'IS, rémunération qui laisse ce revenu", () => {
  const p = projeter(HYPOTHESES_DEFAUT);
  const e = p.exercices[0];
  assert.equal(e.retraitsPersonnels, 36_000 + e.ir.impotFoyer - 24_000);
  proche(e.ir.resteExploitant, 36_000, 1);
  proche(e.is.resteExploitant, 36_000, 2);
  assert.ok(e.is.remuneration >= 36_000);
});

test("investissement courant : amorti sur sa durée, moitié la première année", () => {
  const sans = projeter({ ...BILAN, renouvellementCourant: 0 }), avec = projeter({ ...BILAN, renouvellementCourant: 10_000, dureeRenouvellement: 5, hausseCharges: 0 });
  assert.equal(avec.exercices[0].amortissements - sans.exercices[0].amortissements, 1_000);
  assert.equal(avec.exercices[1].amortissements - sans.exercices[1].amortissements, 3_000);
  assert.equal(avec.exercices[0].renouvellementCourant, 10_000);
});

test("salariés en poste (arrivés avant juillet 2026) : année pleine dès le premier exercice", () => {
  const p = projeter({ ...HYPOTHESES_DEFAUT, hausseCharges: 0 });
  assert.equal(p.exercices[0].nouveauxSalaries, (coutSalarie(1_800).coutMensuel + coutSalarie(1_030, 0.71).coutMensuel) * 12);
});

test("dépenses poste par poste : total du bilan 2026 hors CSG, hausse propre ou générale", () => {
  proche(POSTES_DEPENSES_2026.reduce((x, p) => x + p.montant, 0), 116_229.89, 0.01);
  const d = depensesDeLExercice([{ id: "a", libelle: "A", montant: 1_000, hausse: null }, { id: "b", libelle: "B", montant: 1_000, hausse: 10 }], 2, 2);
  assert.deepEqual(d.detail.map((x) => x.montant), [1_040, 1_210]);
  assert.equal(d.total, 2_250);
});

test("ancien enregistrement à un seul total : postes du bilan ramenés à ce total", () => {
  const h = lireHypotheses({ depensesBase: 58_114.95 });
  proche(h.postesDepenses.reduce((x, p) => x + p.montant, 0), 58_114.95, 0.2);
  assert.equal(h.postesDepenses.length, POSTES_DEPENSES_2026.length);
  const libres = lireHypotheses({ postesDepenses: [{ libelle: "Foin", montant: "5000", hausse: "" }, { montant: -3 }] }).postesDepenses;
  assert.deepEqual(libres.map((p) => [p.libelle, p.montant, p.hausse]), [["Foin", 5_000, null], ["Dépense", 0, null]]);
});

test("achats durables lus dans Dépenses : poney 3 ans, imprimante 5 ans, HT de la facture sinon montant payé", () => {
  const a = immobilisationsDesDepenses([
    { id: "p", fournisseur: "Vente poney Shetland", montant: 2_600, dateOperation: "2026-10-04", poste: "Immobilisation — à amortir" },
    { id: "i", fournisseur: "Amazon imprimante 3D", montant: 1_200, dateOperation: "2026-09-12", immobilisation: true, extraction: { ht: 1_000, devise: "EUR" } },
    { id: "x", fournisseur: "Amazon", montant: 50, poste: "Fournitures & petit équipement (dont sellerie)" },
    { id: "d", fournisseur: "Poney", montant: 900, poste: "Immobilisation — à amortir", doublonProbable: true },
  ]);
  assert.deepEqual(a.map((x) => [x.id, x.montant, x.date, x.dureeAmortissement, x.source]), [["dep-p", 2_600, "2026-10", 3, "depenses"], ["dep-i", 1_000, "2026-09", 5, "depenses"]]);
  assert.equal(dureeParCompte("21540000"), 4);
});

test("achats déjà faits : amortis, payés comptant, et ils entament l'investissement courant de l'année", () => {
  const achats = immobilisationsDesDepenses([
    { id: "p", fournisseur: "Poney", montant: 2_600, dateOperation: "2026-10-04", poste: "Immobilisation — à amortir" },
    { id: "i", fournisseur: "Imprimante 3D", montant: 1_000, dateOperation: "2026-09-12", poste: "Immobilisation — à amortir" },
  ]);
  const h = { ...HYPOTHESES_DEFAUT, hausseCharges: 0, renouvellementCourant: 7_000 };
  const sans = projeter(h), avec = projeter({ ...h, investissements: achats });
  assert.equal(avec.exercices[0].renouvellementCourant, 3_400);
  assert.equal(avec.exercices[0].investissementsComptant, 3_600);
  assert.equal(avec.exercices[1].renouvellementCourant, 7_000);
  // Poney : 9 mois sur 36 → 650 € ; imprimante : 10 mois sur 60 → 167 € ; budget courant réduit de 3 600 € → 360 € d'amortissement en moins.
  assert.equal(avec.exercices[0].amortissements - sans.exercices[0].amortissements, 650 + 167 - 360);
  assert.equal(lireHypotheses({ investissements: achats }).investissements.length, 0); // jamais enregistrés
});

test("emprunts prêt par prêt : totaux égaux à ceux du projet, nouvel emprunt ajouté", () => {
  const h = lireHypotheses({ ...HYPOTHESES_DEFAUT, investissements: [{ libelle: "Van", montant: 20_000, date: "2027-01", dureeAmortissement: 5, financement: "emprunt", tauxEmprunt: 4, dureeEmprunt: 5 }] });
  const d = detailEmprunts(h), p = projeter(h);
  d.totalParExercice.forEach((t, i) => proche(t, p.exercices[i].capitalRembourse, 3)); // arrondis prêt par prêt
  proche(d.capitalDebut, 79_977, 1);
  const van = d.lignes.find((l) => l.nom.startsWith("Van"))!;
  assert.equal(van.fin, "2031-12");
  assert.ok(van.capitalFin > 0 && van.capitalFin < 20_000);
  assert.equal(d.lignes.find((l) => l.nom.startsWith("2113548"))!.capitalFin, 0); // fini en octobre 2026
});

console.log(`\n✅ ${passes} tests passés`);

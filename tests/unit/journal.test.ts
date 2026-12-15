import assert from "node:assert/strict";
import {
  etatsCorrection, peutRetablir, modesEnVigueur, avertissementCorrectionSepa,
  libelleReglementGroupe,
  nouveauReglementGroupe,
  calculerTotauxJournal,
  creerLignesJournalFallback,
  filtrerJournal,
  journalTimestamp,
} from "../../src/app/admin/paiements/journal-utils";

let passes = 0;
function test(nom: string, fn: () => void) {
  try {
    fn();
    passes++;
    console.log(`  ✅ ${nom}`);
  } catch (e: any) {
    console.error(`  ❌ ${nom}\n     ${e.message}`);
    process.exitCode = 1;
  }
}

const ts = (seconds: number) => ({ seconds, nanoseconds: 0 });
const payments = [
  { id: "p1", familyId: "f1", familyName: "Martin", status: "paid", paidAmount: 50, totalTTC: 50, paymentMode: "cheque", paymentRef: "CH-1", date: ts(100), items: [{ activityTitle: "Stage" }] },
  { id: "p2", familyId: "f2", familyName: "Durand", status: "partial", paidAmount: 20, totalTTC: 40, paymentMode: "virement", paymentRef: "VIR-2", date: ts(200), items: [{ activityTitle: "Promenade" }] },
  { id: "p3", familyId: "f3", familyName: "Robert", status: "cancelled", paidAmount: 30, totalTTC: 30, paymentMode: "cb_terminal", date: ts(300), items: [] },
];
const encaissements = [
  { id: "e2", paymentId: "p2", familyName: "Durand", montant: 20, mode: "virement", ref: "VIR-2", activityTitle: "Promenade", date: ts(220), createdAt: ts(250) },
];

console.log("\n── Fallback journal ──");

test("un paiement encaissé sans ligne d'encaissement reçoit une ligne fallback", () => {
  const fallback = creerLignesJournalFallback(payments, encaissements);
  assert.deepEqual(fallback.map((line) => line.id), ["fallback_p1"]);
  assert.equal(fallback[0].montant, 50);
  assert.equal(fallback[0].modeLabel, "Chèque");
});

test("un paiement déjà représenté par un encaissement n'est pas dupliqué", () => {
  const fallback = creerLignesJournalFallback(payments, encaissements);
  assert.equal(fallback.some((line) => line.paymentId === "p2"), false);
});

console.log("\n── Tri et filtres ──");

test("createdAt prime sur date pour l'ordre du journal", () => {
  assert.equal(journalTimestamp(encaissements[0]), 250_000);
});

test("le journal filtre par mode, recherche et montant", () => {
  const lines = [
    ...encaissements,
    ...creerLignesJournalFallback(payments, encaissements),
  ];
  assert.deepEqual(filtrerJournal(lines, { mode: "cheque" }).map((line) => line.id), ["fallback_p1"]);
  assert.deepEqual(filtrerJournal(lines, { search: "promenade" }).map((line) => line.id), ["e2"]);
  assert.deepEqual(filtrerJournal(lines, { montantMin: "30" }).map((line) => line.id), ["fallback_p1"]);
});

test("les lignes sont triées de la plus récente à la plus ancienne", () => {
  const lines = [
    ...encaissements,
    ...creerLignesJournalFallback(payments, encaissements),
  ];
  assert.deepEqual(filtrerJournal(lines, {}).map((line) => line.id), ["e2", "fallback_p1"]);
});

console.log("\n── Totaux ──");

test("les totaux sont ventilés par mode", () => {
  const result = calculerTotauxJournal([
    { mode: "cheque", montant: 50 },
    { mode: "cheque", montant: -10 },
    { mode: "virement", montant: 20 },
  ]);
  assert.deepEqual(result.totalsByMode, { cheque: 40, virement: 20 });
  assert.equal(result.grandTotal, 60);
});

test("carte 247 € + adhésion 60 € passées en une fois au TPE : les deux lignes disent « 307 € pour 2 factures »", () => {
  const g = nouveauReglementGroupe([247, 60], "rg_1")!;
  assert.deepEqual(g, { id: "rg_1", total: 307, nbFactures: 2 });
  assert.equal(libelleReglementGroupe({ reglementGroupe: g }), "Réglé en une fois : 307,00 € pour 2 factures");
  assert.equal(nouveauReglementGroupe([247], "x"), null, "une seule facture : pas de groupe");
  assert.equal(nouveauReglementGroupe([247, 0], "x"), null);
  assert.equal(libelleReglementGroupe({}), "");
});

test("corrections : écriture annulée, contre-passation rattrapable une seule fois (GAGNARD, 11/2026)", () => {
  const vrai = { id: "v", montant: 69.9, mode: "virement" };
  const cp = { id: "cp", montant: -69.9, correctionDe: "v" };
  const { annulees, retablies } = etatsCorrection([vrai, cp]);
  assert.ok(annulees.has("v"));
  assert.equal(retablies.size, 0);
  const ok = peutRetablir(cp, [vrai, cp], { totalTTC: 69.9, paidAmount: 0 });
  assert.equal(ok.ok, true);
  assert.equal(peutRetablir(cp, [vrai, cp, { id: "r", montant: 69.9, retablitDe: "cp" }], { totalTTC: 69.9, paidAmount: 69.9 }).ok, false);
  assert.equal(peutRetablir(cp, [vrai, cp], { totalTTC: 69.9, paidAmount: 69.9 }).ok, false, "déjà remplacée : la commande serait payée deux fois");
  assert.equal(peutRetablir(vrai, [vrai, cp], null).ok, false);
  // Écriture née d'une ligne du relevé que une autre écriture encaisse déjà : pas de rétablissement.
  const a = { id: "a", montant: 69.9, bankLineKey: "L" }, b = { id: "b", montant: 69.9, bankLineKey: "L" };
  const cpa = { id: "cpa", montant: -69.9, correctionDe: "a" };
  assert.equal(peutRetablir(cpa, [a, b, cpa], { totalTTC: 69.9, paidAmount: 0 }).ok, false);
  const cpb = { id: "cpb", montant: -69.9, correctionDe: "b" };
  assert.equal(peutRetablir(cpa, [a, b, cpa, cpb], { totalTTC: 69.9, paidAmount: 0 }).ok, true, "les deux annulées : on peut en rétablir une");
});


test("modes en vigueur : CB contre-passée puis remplacée (DUHEM 12/2026)", () => {
  const cb = { id: "cb", montant: 225, mode: "cb_terminal" };
  const cp = { id: "cp", montant: -225, mode: "cb_terminal", correctionDe: "cb" };
  const sepa = { id: "s", montant: 225, mode: "prelevement_sepa" };
  assert.deepEqual(modesEnVigueur([cb, cp, sepa]), { paymentMode: "prelevement_sepa", paymentModes: ["prelevement_sepa"] });
  assert.deepEqual(modesEnVigueur([cb, cp]), { paymentMode: "", paymentModes: [] });
  assert.equal(modesEnVigueur([cb, { id: "c", montant: 10, mode: "especes" }]).paymentMode, "mixte");
});

test("correction vers SEPA : avertissement sauf montant 0 ou prélèvement d'origine", () => {
  assert.ok(avertissementCorrectionSepa("prelevement_sepa", "cb_terminal", 225));
  assert.equal(avertissementCorrectionSepa("prelevement_sepa", "cb_terminal", 0), null);
  assert.equal(avertissementCorrectionSepa("prelevement_sepa", "prelevement_sepa", 225), null);
  assert.equal(avertissementCorrectionSepa("virement", "cb_terminal", 225), null);
});

console.log(`\n✅ ${passes} tests passés\n`);

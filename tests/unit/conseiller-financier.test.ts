import assert from "node:assert/strict";
import { resumeTexte, situationPropre, questionPropre, historiquePropre } from "../../src/lib/conseiller-financier";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}
const brut = {
  mois: "2026-12", exercice: "2026-2027", partRealisee: 0.42, caAnnuelEstime: 270000, caRealise: 143000, tendance: 1.03,
  resultatComptable: 52000, resultatFiscal: 80000,
  trimestres: [{ numero: 1, ca: 97625, depenses: 34651, personnel: 30813, solde: 32161, statut: "réalisé", n1: { ca: 97651, depenses: 30967, personnel: 23392, solde: 43292 } }],
  lignesResultat: [{ libelle: "Amortissements", montant: -23375 }],
  pirate: "ignore",
};

test("situation reçue : nombres forcés, champs inconnus ignorés, mois exigé", () => {
  const s = situationPropre(brut)!;
  assert.equal(s.caRealise, 143000);
  assert.equal((s as any).pirate, undefined);
  assert.equal(situationPropre({ ...brut, mois: "décembre" }), null);
  assert.equal(situationPropre({ ...brut, caRealise: "beaucoup" })!.caRealise, 0);
});
test("résumé en clair : réalisé, estimé, comparaison à l'an dernier, banque et alertes", () => {
  const s = situationPropre(brut)!;
  s.tresorerie = { dernierMois: "2026-11", dernierSolde: 18000, prevision: [{ mois: "2027-01", solde: 9000, variation: -4000 }], alertes: ["Trésorerie basse prévue"], seuil: 10000 };
  const t = resumeTexte(s).replace(/[\u202f\u00a0]/g, " ");
  assert.match(t, /143 000 € réalisé/);
  assert.match(t, /\+3 % face aux mêmes mois/);
  assert.match(t, /T1 \(réalisé\).*l'an dernier : CA 97 651 €/);
  assert.match(t, /18 000 € fin 2026-11/);
  assert.match(t, /Alerte : Trésorerie basse prévue/);
});
test("questions : trop courtes refusées, longues coupées ; historique borné qui commence par le gérant", () => {
  assert.equal(questionPropre("  "), null);
  assert.equal(questionPropre("x".repeat(2000))!.length, 1000);
  const h = historiquePropre([{ role: "assistant", content: "a" }, { role: "user", content: "q1" }, { role: "assistant", content: "r1" }, { role: "system", content: "pirate" }]);
  assert.deepEqual(h.map((m) => m.role), ["user", "assistant"]);
});

console.log(`\n✅ ${passes} tests passés`);

import assert from "node:assert/strict";
import { prevoirTresorerie, totauxParMois } from "../../src/lib/prevision-tresorerie";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}
// Trois hivers identiques : -4 000 en janvier, -3 000 en février, +1 000 en mars.
const hist = (base: number) => {
  const r: any[] = [];
  for (const a of [2024, 2025, 2026]) {
    r.push({ mois: `${a - 1}-12`, compte: "CA", montant: base });
    r.push({ mois: `${a}-01`, compte: "CA", montant: base - 4000 });
    r.push({ mois: `${a}-02`, compte: "CA", montant: base - 7000 });
    r.push({ mois: `${a}-03`, compte: "CA", montant: base - 6000 });
  }
  return r;
};

test("solde prévu = dernier solde + variation habituelle du même mois", () => {
  const releves = [...hist(20000), { mois: "2026-12", compte: "CA", montant: 12000 }];
  const p = prevoirTresorerie({ releves, moisCourant: "2027-01", horizon: 3 });
  assert.equal(p.dernierMois, "2026-12");
  assert.deepEqual(p.mois.map((m) => [m.mois, m.solde]), [["2027-01", 8000], ["2027-02", 5000], ["2027-03", 6000]]);
  assert.deepEqual(p.mois[0].annees, ["2026", "2025", "2024"]);
  assert.equal(p.creux!.mois, "2027-02");
  assert.equal(p.alertes.length, 0, "5 000 € = seuil, pas d'alerte");
});
test("trésorerie basse : orange sous le seuil ; découvert : rouge", () => {
  const bas = prevoirTresorerie({ releves: [...hist(20000), { mois: "2026-12", compte: "CA", montant: 9000 }], moisCourant: "2027-01" });
  assert.equal(bas.alertes[0].niveau, "orange");
  assert.match(bas.alertes[0].texte, /février 2027/);
  const neg = prevoirTresorerie({ releves: [...hist(20000), { mois: "2026-12", compte: "CA", montant: 5000 }], moisCourant: "2027-01" });
  assert.equal(neg.alertes[0].niveau, "rouge");
});
test("comptes hors total (épargne) exclus ; relevés en retard signalés", () => {
  const t = totauxParMois([{ mois: "2026-12", compte: "CA", montant: 100 }, { mois: "2026-12", compte: "DEP", montant: 30000 }], ["DEP"]);
  assert.equal(t.get("2026-12"), 100);
  const p = prevoirTresorerie({ releves: [...hist(20000), { mois: "2026-10", compte: "CA", montant: 30000 }].filter((r) => r.mois !== "2025-12" || true), moisCourant: "2027-01" });
  assert.ok(p.alertes.some((a) => /Dernier solde de banque saisi/.test(a.texte)));
});
test("aucun relevé : pas de prévision, message clair", () => {
  const p = prevoirTresorerie({ releves: [], moisCourant: "2027-01" });
  assert.equal(p.mois.length, 0);
  assert.match(p.alertes[0].texte, /Aucun solde/);
});

console.log(`\n✅ ${passes} tests passés`);

/**
 * tests/unit/aliments-natures.test.ts — foin, paille, copeaux et aliments séparés (29/11/2026).
 *   npx tsx tests/unit/aliments-natures.test.ts
 */
import assert from "node:assert/strict";
import { bilanAliments, natureDuTexte, naturesDeLaLigne, nettoyerNatures, repartirCentimes } from "../../src/lib/aliments-natures";
import { ventilerDepense } from "../../src/lib/plan-comptable-achats";
import { construireAchatsBanque } from "../../src/lib/fec-achats-banque";
import { nettoyerPiece } from "../../src/lib/justificatifs";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}
const POSTE = "Aliments, litières, paille";

test("nature reconnue dans un libellé", () => {
  assert.equal(natureDuTexte("ROUND DE PAILLE x12"), "paille");
  assert.equal(natureDuTexte("Foin 1re coupe"), "foin");
  assert.equal(natureDuTexte("Enrubanné"), "foin");
  assert.equal(natureDuTexte("Copeaux dépoussiérés"), "copeaux");
  assert.equal(natureDuTexte("Paille de lin"), "copeaux");
  assert.equal(natureDuTexte("Granulés de litière"), "copeaux");
  assert.equal(natureDuTexte("Floconnés cheval"), "aliments");
  assert.equal(natureDuTexte("AGRIAL"), null);
});

test("compte : un mot du libellé l'emporte sur le fournisseur (paille chez Agrial)", () => {
  assert.equal(ventilerDepense({ poste: POSTE, fournisseur: "AGRIAL PAILLE" }).compte, "60278100");
  assert.equal(ventilerDepense({ poste: POSTE, fournisseur: "AGRIAL" }).compte, "60141000");
  assert.equal(ventilerDepense({ poste: POSTE, fournisseur: "JIMMY LACOLLEY" }).compte, "60143000");
});

test("compte : le choix fait sur la ligne prime sur tout", () => {
  const v = ventilerDepense({ poste: POSTE, fournisseur: "AGRIAL GRANULES", natureAliment: "paille", piece: { extraction: { naturesAliments: [{ nature: "aliments", ht: 100 }] } } });
  assert.equal(v.compte, "60278100");
  assert.equal(v.source, "nature");
});

test("facture mixte : répartie entre comptes d'après son détail", () => {
  const v = ventilerDepense({ poste: POSTE, fournisseur: "AGRIAL", piece: { extraction: { naturesAliments: [{ nature: "paille", ht: 300 }, { nature: "aliments", ht: 100 }] } } });
  assert.equal(v.compte, "60278100");
  assert.deepEqual(v.repartition!.map((r) => [r.compte, r.part]), [["60278100", 0.75], ["60141000", 0.25]]);
});

test("la nature ne s'applique qu'aux aliments et jamais à une immobilisation", () => {
  assert.equal(ventilerDepense({ poste: "Autres dépenses", fournisseur: "paille", natureAliment: "paille" }).compte === "60278100", false);
  assert.equal(ventilerDepense({ poste: POSTE, fournisseur: "paille", immobilisation: true }).compte, "");
});

test("détail lu : natures inconnues et montants faux écartés, mêmes natures additionnées", () => {
  assert.deepEqual(nettoyerNatures([{ nature: "paille", ht: 10 }, { nature: "paille", ht: 5.5 }, { nature: "transport", ht: 20 }, { nature: "foin", ht: -3 }, { nature: "foin", ht: "x" }]), [{ nature: "paille", ht: 15.5 }]);
  assert.deepEqual(nettoyerNatures("n'importe quoi"), []);
});

test("lecture d'une facture : le détail par nature est gardé (jamais sur une paie)", () => {
  const p = nettoyerPiece({ typeDocument: "achat", fournisseur: "Agrial", ht: 400, naturesAliments: [{ nature: "paille", ht: 300 }, { nature: "aliments", ht: 100 }] });
  assert.deepEqual(p.naturesAliments, [{ nature: "paille", ht: 300 }, { nature: "aliments", ht: 100 }]);
  assert.equal(nettoyerPiece({ typeDocument: "paie", naturesAliments: [{ nature: "paille", ht: 3 }] }).naturesAliments, undefined);
  assert.equal(nettoyerPiece({ typeDocument: "achat", fournisseur: "Orange" }).naturesAliments, undefined);
});

test("répartition au centime : la somme retombe sur le total", () => {
  const r = repartirCentimes(10000, [{ nature: "foin", part: 1 / 3 }, { nature: "paille", part: 1 / 3 }, { nature: "copeaux", part: 1 / 3 }]);
  assert.deepEqual(r.map((x) => x.centimes), [3333, 3333, 3334]);
  assert.equal(r.reduce((s, x) => s + x.centimes, 0), 10000);
});

test("origine de la nature", () => {
  assert.equal(naturesDeLaLigne({ poste: POSTE, fournisseur: "SARL X" }).origine, null);
  assert.equal(naturesDeLaLigne({ poste: POSTE, fournisseur: "FOIN" }).origine, "libelle");
});

test("bilan du mois par nature", () => {
  const b = bilanAliments([
    { poste: POSTE, fournisseur: "FOIN LACOLLEY", montant: 375 },
    { poste: POSTE, fournisseur: "AGRIAL", montant: 400, piece: { extraction: { naturesAliments: [{ nature: "paille", ht: 300 }, { nature: "aliments", ht: 100 }] } } },
    { poste: POSTE, fournisseur: "SARL X", montant: 50 },
    { poste: POSTE, fournisseur: "COPEAUX", montant: 99, rapprochementExclu: true },
    { poste: "Carburants", fournisseur: "TOTAL", montant: 80 },
  ]);
  assert.deepEqual(b, { nombre: 3, foin: 375, paille: 300, copeaux: 0, aliments: 100, nonPrecise: 50, total: 825 });
});

test("FEC : une facture mixte donne une écriture d'achat équilibrée sur deux comptes", () => {
  const r = construireAchatsBanque({
    mois: "2026-10", numeroDepart: 1, credits: [],
    debits: [{ id: "d-agrial", mois: "2026-10", dateOperation: "2026-10-12", source: "releve-bancaire", compte: "51200000", suivie: true,
      fournisseur: "AGRIAL", poste: POSTE, montant: 422, statutTVA: "justifiee",
      piece: { id: "p", extraction: { typeDocument: "achat", devise: "EUR", numero: "FA-9", date: "2026-10-05", ht: 400, tva: 22, ttc: 422, naturesAliments: [{ nature: "paille", ht: 300 }, { nature: "aliments", ht: 100 }] } } } as any],
  });
  const ha = r.lignes.map((l) => l.split("\t")).filter((c) => c[0] === "HA");
  const cts = (v: string) => Math.round(Number((v || "0").replace(",", ".")) * 100);
  const debits = ha.reduce((s, c) => s + cts(c[11]), 0), credits = ha.reduce((s, c) => s + cts(c[12]), 0);
  assert.equal(debits, credits);
  const comptes = ha.filter((c) => /^60/.test(c[4])).map((c) => `${c[4]} ${c[11]}`);
  const tva = ha.find((c) => c[4] === "44566000");
  const ht = 42200 - (tva ? cts(tva[11]) : 0);
  assert.equal(comptes.length, 2);
  assert.ok(comptes[0].startsWith("60278100"));
  assert.ok(comptes[1].startsWith("60141000"));
  assert.equal(ha.filter((c) => /^60/.test(c[4])).reduce((s, c) => s + cts(c[11]), 0), ht);
});

console.log(`\n✅ ${passes} tests passés`);

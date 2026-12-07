import assert from "node:assert/strict";
import { test } from "node:test";
import { mesurerCouvertureReglements as mesurer, PLAFOND_COUVERTURE } from "../../src/lib/diagnostic-couverture-reglements";

test("refuse les instantanés tronqués, ambigus ou trop volumineux", () => {
  const etat = "controle_indisponible";
  const c = { id: "x", status: "paid", paidAmount: 12.35, date: new Date("2031-02-01T10:00:00Z") };
  assert.equal(mesurer("2031-02", [c], [], false).etat, etat);
  assert.equal(mesurer("2031-02", [c, c], [], true).etat, etat);
  assert.equal(mesurer("2031-02", [], Array.from({ length: PLAFOND_COUVERTURE + 1 }, () => ({})), true).etat, etat);
  assert.equal(mesurer("2031-13", [], [], true).etat, etat);
});

test("une écriture de correction ou d’avoir seule n’est pas un règlement initial", () => {
  const date = new Date("2031-02-01T10:00:00Z");
  const cas = [
    { mode: "cb_terminal", montant: -25, correctionDe: "r1" },
    { mode: "cb_terminal", montant: 25, retablitDe: "r2" },
    { mode: "avoir", montant: 10 },
    { mode: "remboursement_cb", montant: -10 },
    { mode: "especes", montant: 20, isApportCaisse: true },
  ];
  const commandes = cas.map((_, i) => ({ id: String(i), date, status: "paid", paidAmount: 25 }));
  const r = mesurer("2031-02", commandes, cas.map((l, i) => ({ ...l, paymentId: String(i) })), true);
  assert.equal(r.etat, "controle_disponible");
  if (r.etat !== "controle_disponible") return;
  assert.equal(r.sansLien, 0);
  assert.equal(r.liees, 0);
  assert.equal(r.avecLienSansLignePositiveInitiale, cas.length);
});

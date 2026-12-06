/**
 * tests/unit/arret-forfait.test.ts — arrêt d'un forfait annuel en cours d'année.
 *   npx tsx tests/unit/arret-forfait.test.ts
 */
import assert from "node:assert/strict";
import { avoirArretForfait, commandeAGarder, commandeDeLaSaison, debutSaison, seancePasseeDuForfait } from "../../src/lib/arret-forfait";

let n = 0;
const test = (nom: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error(`❌ ${nom}`); throw e; } };

test("prélèvement mensuel (06/12/2026) : rien à rendre, le reste dû est affiché", () => {
  // 650 € en 10 × 65 €, 3 prélevés ; 12 séances passées sur 30.
  const r = avoirArretForfait({ prix: 650, paye: 195, faites: 12, restantes: 18 });
  assert.equal(r.avoir, 0, "l'ancien calcul donnait 117 €");
  assert.equal(r.consomme, 260);
  assert.equal(r.resteDu, 65);
});

test("payé d'avance : même avoir que l'ancien calcul", () => {
  const r = avoirArretForfait({ prix: 650, paye: 650, faites: 12, restantes: 18 });
  assert.equal(r.avoir, 390);
  assert.equal(r.resteDu, 0);
});

test("prélèvements en avance sur les séances : la différence revient", () => {
  // 4 mensualités payées (260 €) pour 10 séances passées sur 30 (216,67 €).
  assert.equal(avoirArretForfait({ prix: 650, paye: 260, faites: 10, restantes: 20 }).avoir, 43.33);
});

test("payé plafonné au prix (doublons en base), rien sans prix ni séances", () => {
  assert.equal(avoirArretForfait({ prix: 650, paye: 1300, faites: 0, restantes: 30 }).avoir, 650);
  assert.equal(avoirArretForfait({ prix: 0, paye: 300, faites: 5, restantes: 5 }).avoir, 0);
  assert.equal(avoirArretForfait({ prix: 650, paye: 300, faites: 0, restantes: 0 }).avoir, 0);
});

test("séances passées : saison en cours, cours clôturés, présent ou absent", () => {
  assert.equal(debutSaison("2026-12-06"), "2026-09-01");
  assert.equal(debutSaison("2027-03-15"), "2026-09-01");
  assert.equal(debutSaison("2026-09-01"), "2026-09-01");
  const c = (date: string, extra: any = {}) => ({ date, status: "closed", activityType: "cours", enrolled: [{ childId: "e1", presence: "absent" }], ...extra });
  const debut = "2026-09-01", jour = "2026-12-06";
  assert.ok(seancePasseeDuForfait(c("2026-10-07"), "e1", debut, jour), "absent : la séance est due");
  assert.ok(!seancePasseeDuForfait(c("2026-06-10"), "e1", debut, jour), "saison précédente");
  assert.ok(!seancePasseeDuForfait(c("2026-12-06"), "e1", debut, jour), "aujourd'hui pas encore passé");
  assert.ok(!seancePasseeDuForfait(c("2026-10-07", { status: "planned" }), "e1", debut, jour));
  assert.ok(!seancePasseeDuForfait(c("2026-10-21", { activityType: "stage" }), "e1", debut, jour));
  assert.ok(!seancePasseeDuForfait(c("2026-10-07"), "e2", debut, jour));
});

test("commande à garder : réglée en partie ou facture numérotée", () => {
  assert.equal(commandeAGarder({ paidAmount: 0 }), null);
  assert.match(commandeAGarder({ paidAmount: 65 })!, /réglée/);
  assert.match(commandeAGarder({ invoiceNumber: "F-2026-0142" })!, /numérotée/);
});

test("payé de la saison seulement : le forfait de l'an dernier ne compte pas", () => {
  const s = (iso: string) => Date.parse(iso) / 1000;
  assert.ok(commandeDeLaSaison(s("2026-06-20T10:00:00Z"), "2026-09-01"), "inscription de juin pour septembre");
  assert.ok(!commandeDeLaSaison(s("2025-09-03T10:00:00Z"), "2026-09-01"), "saison précédente");
  assert.ok(commandeDeLaSaison(undefined, "2026-09-01"));
});

console.log(`✅ ${n} tests passés`);

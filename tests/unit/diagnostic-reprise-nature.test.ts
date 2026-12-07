import assert from "node:assert/strict";
import { test } from "node:test";
import { COMPTES_REGLEMENT } from "../../src/lib/fec-complet";
import { natureDiagnosticReprise as nature } from "../../src/lib/diagnostic-reprise-nature";

test("le diagnostic reconnaît chaque code du FEC et conserve ses catégories de lecture", () => {
  for (const mode of Object.keys(COMPTES_REGLEMENT)) assert.notEqual(nature({ mode }), "a_classer", mode);
  for (const [mode, attendu] of [
    ["sepa", "argent"], ["prelevement_sepa", "argent"], ["cb_cawl", "argent"],
    ["cheque_differe", "cheque_differe"], ["ancv", "ancv_a_encaisser"],
    ["cheque_vacances_connect", "ancv_a_encaisser"], ["pass_sport", "pass_sport_a_recevoir"],
    ["remboursement_cb", "remboursement"], ["avoir", "avoir_ou_bon"],
    ["inconnu", "a_classer"], ["__proto__", "a_classer"],
  ]) assert.equal(nature({ mode }), attendu);
});

test("les drapeaux historiques ambigus restent à classer", () => {
  assert.equal(nature({ mode: "especes", isApportCaisse: true }), "apport_caisse");
  assert.equal(nature({ mode: "especes", isVersementBanque: true }), "versement_banque");
  assert.equal(nature({ mode: "virement", isVersementBanque: true }), "a_classer");
  assert.equal(nature({ mode: "especes", isApportCaisse: true, isVersementBanque: true }), "a_classer");
  assert.equal(nature({ mode: "cheque", isAvoir: "non" }), "a_classer");
});

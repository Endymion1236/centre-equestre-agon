import { test } from "node:test";
import assert from "node:assert/strict";
import { statutChequeAssistant } from "../../src/lib/assistant-paiement-en-ligne";

test("suivi du chèque, frontière d’échéance et dossier à arbitrer", () => {
  const assistantRetenueJusquAu = "2031-02-03T09:00:00.000Z";
  const limite = Date.parse(assistantRetenueJusquAu);
  const pending = { status: "pending", assistantRetenueJusquAu };
  assert.equal(statutChequeAssistant(pending, limite - 1), "attendu");
  assert.equal(statutChequeAssistant(pending, limite), "expire");
  assert.equal(statutChequeAssistant({ status: "pending" }, limite), "bureau");
  assert.equal(statutChequeAssistant({ ...pending, status: "paid", needsReview: true }, limite), "bureau");
  assert.equal(statutChequeAssistant({ ...pending, status: "paid",
    assistantReceptionCheque: { decision: "confirme" }, assistantPlacesConfirmeesLe: {} }, limite), "confirme");
  assert.equal(statutChequeAssistant({ ...pending, status: "paid",
    assistantReceptionCheque: { decision: "confirme" } }, limite), "bureau");
});

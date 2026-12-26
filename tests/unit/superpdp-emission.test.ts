import assert from "node:assert/strict";
import { refusEnvoi, lireValidation, suiviEnvoi, referenceExterne, messageEnvoiRefuse } from "../../src/lib/superpdp-emission";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}
const pro = { accountType: "asso", siren: "123 456 789" };
const fac = { invoiceNumber: "F-2026-0042", status: "paid" };

test("facture définitive d'un client pro avec SIREN : peut partir", () => {
  assert.equal(refusEnvoi(fac, pro), null);
  assert.equal(refusEnvoi(fac, { accountType: "entreprise", siret: "12345678900012" }), null);
});
test("refus : sans numéro, annulée, déjà déposée, particulier, sans SIREN", () => {
  assert.match(refusEnvoi({ status: "paid" }, pro)!, /numéro de facture/);
  assert.match(refusEnvoi({ ...fac, status: "cancelled" }, pro)!, /annulée/);
  assert.match(refusEnvoi({ ...fac, facturxDeposeLe: new Date() }, pro)!, /déjà déposée/);
  assert.match(refusEnvoi(fac, { accountType: "particulier" })!, /particulier/);
  assert.match(refusEnvoi(fac, { accountType: "asso" })!, /SIREN/);
});
test("double clic : un envoi en cours depuis moins de 2 min bloque, au-delà non", () => {
  const t = 1_000_000_000_000;
  assert.match(refusEnvoi({ ...fac, superpdpEnvoiEnCours: new Date(t - 30_000) }, pro, t)!, /en cours/);
  assert.equal(refusEnvoi({ ...fac, superpdpEnvoiEnCours: new Date(t - 5 * 60_000) }, pro, t), null);
});
test("validation : valide → null, refus → règles citées", () => {
  assert.equal(lireValidation({ data: [{ is_valid: true }] }), null);
  const m = lireValidation({ data: [{ is_valid: false, errors: [{ id: "BR-FR-12", text: "SIREN acheteur absent" }] }] })!;
  assert.match(m, /BR-FR-12 : SIREN acheteur absent/);
});
test("validation : forme réelle de la réponse (subreports / failures)", () => {
  const m = lireValidation({ data: [{ is_valid: false, subreports: [
    { failures: [] },
    { failures: [{ rule: "BR-25", message: "[BR-25]-Each Invoice line (BG-25) shall contain the Item name (BT-153)." }] },
    { failures: [{ rule: "BR-FR-08_BT-23", message: "BR-FR-08/BT-23 : La valeur du mode de facturation\n  est absente" }] },
  ] }] })!;
  assert.match(m, /\[BR-25\]-Each Invoice line/);
  assert.match(m, /BR-FR-08_BT-23 : BR-FR-08\/BT-23 : La valeur du mode de facturation est absente|BR-FR-08\/BT-23 : La valeur du mode de facturation est absente/);
});
test("validation : erreur générale du fichier citée telle quelle (26/12/2026)", () => {
  const m = lireValidation({ data: [{ is_valid: false, error: "Erreur lors de l’extraction du fichier factur-x.xml", subreports: [] }] })!;
  assert.match(m, /extraction du fichier factur-x\.xml/);
});
test("client absent de l'annuaire : message clair (26/12/2026)", () => {
  const m = messageEnvoiRefuse('Super PDP /v1.beta/invoices?external_id=F-2026-0468 : 400 {"http_status_code":400,"message":"pre-check: receiver address <0225:780901559> does not exist in peppol directory"}');
  assert.match(m, /n'est pas inscrit dans l'annuaire/);
  assert.match(m, /0225:780901559/);
  assert.equal(messageEnvoiRefuse("autre erreur"), "autre erreur");
});
test("réponse d'envoi : id et dernier statut", () => {
  assert.deepEqual(suiviEnvoi({ id: 77, events: [{ id: 2, status_text: "Déposée" }, { id: 1, status_text: "Reçue" }] }), { superpdpId: 77, superpdpStatut: "Déposée" });
  assert.deepEqual(suiviEnvoi({}), { superpdpId: null, superpdpStatut: "reçue par la plateforme" });
  assert.equal(referenceExterne(" F-2026-0042 "), "F-2026-0042");
});

console.log(`\n✅ ${passes} tests passés`);

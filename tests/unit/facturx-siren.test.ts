import assert from "node:assert/strict";
import { sirenDepuisFiche, buildFacturXXml } from "../../src/lib/facturx";
import { CLUB_DEFAUTS } from "../../src/lib/club-info-defauts";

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

console.log("sirenDepuisFiche — SIREN de routage Factur-X depuis une fiche famille");

test("fiche modifiée : siren 9 chiffres", () => {
  assert.equal(sirenDepuisFiche({ siren: "507569184" }), "507569184");
});

test("siren saisi avec des espaces", () => {
  assert.equal(sirenDepuisFiche({ siren: "507 569 184" }), "507569184");
});

test("fiche créée via « Nouvelle famille » : seul le SIRET (14 chiffres) est présent", () => {
  assert.equal(sirenDepuisFiche({ siret: "507 569 184 00017" }), "507569184");
});

test("le siren prime sur le siret quand les deux existent", () => {
  assert.equal(sirenDepuisFiche({ siren: "111111111", siret: "50756918400017" }), "111111111");
});

test("SIRET incomplet → pas de routage plutôt qu'un identifiant faux", () => {
  assert.equal(sirenDepuisFiche({ siret: "5075691840" }), undefined);
});

test("particulier (aucun numéro) → undefined", () => {
  assert.equal(sirenDepuisFiche({}), undefined);
  assert.equal(sirenDepuisFiche(null), undefined);
  assert.equal(sirenDepuisFiche({ siren: null, siret: "" }), undefined);
});


test("adresse de l'acheteur toujours présente, au moins le pays (BR-10/BR-11, refus Super PDP du 26/12/2026)", () => {
  const xml = (address?: string) => buildFacturXXml({ invoiceNumber: "F-2026-0001", invoiceDate: new Date("2026-12-20"),
    buyer: { name: "Asso", siren: "853322915", address }, items: [{ label: "Séance", priceHT: 100, tva: 5.5, priceTTC: 105.5 }],
    totalTTC: 105.5, paidAmount: 0, businessProcess: "S1", dueDate: "2027-01-20" } as any, CLUB_DEFAUTS);
  const acheteur = (x: string) => x.slice(x.indexOf("<ram:BuyerTradeParty>"), x.indexOf("</ram:BuyerTradeParty>"));
  assert.match(acheteur(xml()), /<ram:PostalTradeAddress><ram:CountryID>FR<\/ram:CountryID><\/ram:PostalTradeAddress>/);
  const complet = acheteur(xml("12 rue de la Mer, 50230 Agon-Coutainville"));
  assert.match(complet, /<ram:PostcodeCode>50230<\/ram:PostcodeCode><ram:LineOne>12 rue de la Mer<\/ram:LineOne><ram:CityName>Agon-Coutainville<\/ram:CityName><ram:CountryID>FR/);
  assert.ok(!acheteur(xml("Lieu-dit Le Pont")).includes("<ram:PostcodeCode></ram:PostcodeCode>"), "pas de code postal vide");
  // Adresse de facturation électronique : annuaire français 0225 + SIREN (0002 introuvable, 26/12/2026).
  assert.match(acheteur(xml()), /<ram:URIID schemeID="0225">853322915<\/ram:URIID>/);
  assert.match(xml(), /<ram:SellerTradeParty>[\s\S]*<ram:URIID schemeID="0225">\d{9}<\/ram:URIID>/);
});

console.log(`\n${passes} test(s) OK`);

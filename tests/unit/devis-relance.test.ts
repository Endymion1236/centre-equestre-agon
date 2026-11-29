/**
 * tests/unit/devis-relance.test.ts — relance d'un devis rédigée par l'IA (29/11/2026).
 *   npx tsx tests/unit/devis-relance.test.ts
 */
import assert from "node:assert/strict";
import { contexteRelance, lireRedaction, paragraphesRelance, peutRelancer, promptRelance } from "../../src/lib/devis-relance";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}

const devis = {
  numero: "DEV-2026-012", familyName: "Mairie de Coutances", serviceFacture: "Accueil de loisirs",
  items: [{ label: "Séance poney", qty: 10, priceTTC: 15, remisePct: 10 }, { label: "", qty: 1, priceTTC: 0 }],
  totalTTC: 135, envoyeLe: "2026-11-10", validUntil: "2026-12-10", lienReponse: true,
  relances: [{ le: "2026-11-20T09:00:00.000Z" }],
};

test("seul un devis envoyé se relance", () => {
  assert.equal(peutRelancer("sent"), true);
  for (const s of ["draft", "accepted", "refused", "converted", undefined]) assert.equal(peutRelancer(s), false);
});

test("contexte : délais, prestations, relances", () => {
  const c = contexteRelance(devis, "2026-11-29");
  assert.equal(c.joursDepuisEnvoi, 19);
  assert.equal(c.joursAvantExpiration, 11);
  assert.equal(c.expire, false);
  assert.deepEqual(c.prestations, ["10 × Séance poney — 135,00 €"]);
  assert.equal(c.totalTTC, "135,00 €");
  assert.equal(c.envoyeLe, "10/11/2026");
  assert.equal(c.relancesDejaEnvoyees, 1);
  assert.equal(c.derniereRelanceLe, "20/11/2026");
  assert.match(c.commentRepondre, /bouton/);
});

test("devis expiré, client avec espace famille", () => {
  const c = contexteRelance({ ...devis, validUntil: "2026-11-28", lienReponse: false, relances: [] }, "2026-11-29");
  assert.equal(c.expire, true);
  assert.equal(c.joursAvantExpiration, -1);
  assert.match(c.commentRepondre, /espace famille/);
  assert.equal(c.relancesDejaEnvoyees, 0);
});

test("dates absentes : pas de calcul inventé", () => {
  const c = contexteRelance({ numero: "D1" }, "2026-11-29");
  assert.equal(c.joursDepuisEnvoi, null);
  assert.equal(c.joursAvantExpiration, null);
  assert.equal(c.expire, false);
  assert.equal(c.envoyeLe, "");
});

test("prompt : consigne du gérant et devis présents", () => {
  const p = promptRelance(contexteRelance(devis, "2026-11-29"), "Proposer un appel");
  assert.match(p, /Proposer un appel/);
  assert.match(p, /DEV-2026-012/);
  assert.match(p, /N'invente rien/);
  assert.match(promptRelance(contexteRelance(devis, "2026-11-29"), "  "), /relance courte et aimable/);
});

test("lecture de la réponse : JSON, JSON entouré, texte brut", () => {
  assert.deepEqual(lireRedaction('{"objet":"Votre devis D1","message":"Bonjour,\\n\\nSuite…"}', "D1"), { objet: "Votre devis D1", message: "Bonjour,\n\nSuite…" });
  assert.equal(lireRedaction('Voici :\n```json\n{"objet":"","message":"Bonjour"}\n```', "D1").objet, "Votre devis D1 — Centre Équestre d'Agon-Coutainville");
  const brut = lireRedaction("Objet : Relance\n\nBonjour Madame,", "D1");
  assert.equal(brut.message, "Bonjour Madame,");
});

test("paragraphes : échappés, lignes simples gardées", () => {
  assert.deepEqual(paragraphesRelance("Bonjour <b>X</b>,\r\n\r\nLigne 1\nLigne 2\n\n\n"), ["Bonjour &lt;b&gt;X&lt;/b&gt;,", "Ligne 1<br/>Ligne 2"]);
  assert.deepEqual(paragraphesRelance(""), []);
});

console.log(`\n✅ ${passes} tests passés`);

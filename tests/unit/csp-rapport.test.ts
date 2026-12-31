import assert from "node:assert/strict";
import { resumeViolationCsp } from "../../src/lib/csp-rapport";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}
test("format csp-report : domaine seul, page sans paramètres", () => {
  const r = resumeViolationCsp(JSON.stringify({ "csp-report": { "document-uri": "https://site.fr/contact?x=famille123", "violated-directive": "frame-src", "effective-directive": "frame-src", "blocked-uri": "https://www.google.com/maps?q=secret" } }));
  assert.deepEqual(r, { directive: "frame-src", bloque: "https://www.google.com", page: "/contact" });
});
test("format reports+json et script en ligne", () => {
  const r = resumeViolationCsp(JSON.stringify([{ type: "csp-violation", body: { documentURL: "https://site.fr/borne", effectiveDirective: "script-src-elem", blockedURL: "inline" } }]));
  assert.deepEqual(r, { directive: "script-src-elem", bloque: "inline", page: "/borne" });
});
test("contenu illisible ou sans directive : ignoré", () => {
  assert.equal(resumeViolationCsp("pas du json"), null);
  assert.equal(resumeViolationCsp("{}"), null);
});
test("les rapports de paiement ne conservent jamais le jeton du chemin", () => {
  const r = resumeViolationCsp(JSON.stringify({ "csp-report": { "document-uri": "https://site.fr/payer/JETON_FICTIF?x=PRIVE#FRAGMENT", "effective-directive": "frame-src", "blocked-uri": "https://exemple.fr/path?secret=PRIVE" } }));
  assert.deepEqual(r, { directive: "frame-src", bloque: "https://exemple.fr", page: "/payer" });
});
test("reports+json : chemin de paiement encodé normalisé", () => {
  const r = resumeViolationCsp(JSON.stringify([{ type: "csp-violation", body: { documentURL: "https://site.fr/payer/%4AETON_FICTIF", effectiveDirective: "script-src-elem", blockedURL: "inline" } }]));
  assert.deepEqual(r, { directive: "script-src-elem", bloque: "inline", page: "/payer" });
});
test("route dynamique inconnue : aucun chemin conservé", () => {
  const r = resumeViolationCsp(JSON.stringify({ "csp-report": { "document-uri": "https://site.fr/autre/IDENTIFIANT_FICTIF", "effective-directive": "frame-src", "blocked-uri": "inline" } }));
  assert.deepEqual(r, { directive: "frame-src", bloque: "inline", page: "" });
});
console.log(`\n✅ ${passes} tests passés`);

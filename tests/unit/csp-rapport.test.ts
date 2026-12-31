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
console.log(`\n✅ ${passes} tests passés`);

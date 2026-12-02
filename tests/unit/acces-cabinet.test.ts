/**
 * tests/unit/acces-cabinet.test.ts — l'espace du cabinet comptable.
 *   npx tsx tests/unit/acces-cabinet.test.ts
 */
import assert from "node:assert/strict";
import { ajouterAcces, etatMoisCabinet, jetonBienForme, jetonDuLien, lienCabinet, moisDuCabinet, moisOuvertAuCabinet } from "../../src/lib/acces-cabinet";

let n = 0;
const test = (nom: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error(`❌ ${nom}`); throw e; } };

const J = "a".repeat(20) + "_-" + "B".repeat(21);

test("jeton : 43 caractères base64url, rien d'autre", () => {
  assert.equal(J.length, 43);
  assert.ok(jetonBienForme(J));
  assert.ok(!jetonBienForme(J + "x"));
  assert.ok(!jetonBienForme(J.slice(1) + "="));
  assert.ok(!jetonBienForme(undefined));
});

test("lien : le jeton après le #, jamais dans l'adresse envoyée au serveur", () => {
  const l = lienCabinet("https://club.fr/", J);
  assert.equal(l, `https://club.fr/cabinet#${J}`);
  assert.equal(jetonDuLien(l), J);
  assert.equal(jetonDuLien(J), J);
  assert.equal(jetonDuLien("https://club.fr/cabinet#abc"), null);
});

test("mois : de juillet 2026 au mois courant, le plus récent d'abord", () => {
  assert.deepEqual(moisDuCabinet("2026-12"), ["2026-12", "2026-11", "2026-10", "2026-09", "2026-08", "2026-07"]);
  assert.deepEqual(moisDuCabinet("2027-01").slice(0, 2), ["2027-01", "2026-12"]);
  assert.deepEqual(moisDuCabinet("2026-06"), []);
  assert.ok(moisOuvertAuCabinet("2026-11", "2026-12"));
  assert.ok(!moisOuvertAuCabinet("2027-01", "2026-12"), "mois futur refusé");
  assert.ok(!moisOuvertAuCabinet("2026-06", "2026-12"), "avant l'application");
  assert.ok(!moisOuvertAuCabinet("../x", "2026-12"));
});

test("état d'un mois", () => {
  assert.match(etatMoisCabinet("2026-12", "2026-12", null), /en cours/);
  assert.match(etatMoisCabinet("2026-10", "2026-12", "2026-11-05T08:00:00Z"), /05\/11\/2026/);
  assert.match(etatMoisCabinet("2026-11", "2026-12", null), /Pas encore envoyé/);
});

test("journal des accès : le plus récent d'abord, borné", () => {
  let l = ajouterAcces(undefined, { at: "1", action: "liste" });
  for (let i = 2; i <= 60; i++) l = ajouterAcces(l, { at: String(i), action: "colis", mois: "2026-11" });
  assert.equal(l.length, 50);
  assert.equal(l[0].at, "60");
});

console.log(`✅ ${n} tests passés`);

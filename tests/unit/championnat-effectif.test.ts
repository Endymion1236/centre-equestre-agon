/**
 * tests/unit/championnat-effectif.test.ts — mémoire d'un club d'un concours à
 * l'autre (championnat-manche/src/moteur/effectif.ts).
 *   npx tsx tests/unit/championnat-effectif.test.ts
 */
import assert from "node:assert/strict";
import { effectifVide, equipesAReprendre, fusionnerEffectif, naissanceConnue, reprendreEquipe } from "../../championnat-manche/src/moteur/effectif";
import type { Engagement } from "../../championnat-manche/src/moteur/preparation";

let n = 0;
const test = (nom: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error(`❌ ${nom}`); throw e; } };

const concours1: Engagement = { clubId: "agon", equipes: [
  { id: "a", epreuveId: "benjamins", nom: "Agon Benj", cavaliers: [{ nom: "Léa", naissance: 2015 }, { nom: "Tom", naissance: 2014 }, { nom: "", naissance: null }], poneys: ["Caramel", "Bambou", ""] },
  { id: "b", epreuveId: "paire-bm2", nom: "Agon Paire", cavaliers: [{ nom: "lea", naissance: null }, { nom: "Inès", naissance: 2015 }], poneys: ["caramel", "Cookie"] },
] };

test("la mémoire se remplit : cavaliers et années, poneys, équipes", () => {
  const e = fusionnerEffectif(effectifVide("agon"), concours1, "2027-01-17");
  assert.deepEqual(e.cavaliers.map((c) => c.nom), ["Inès", "Léa", "Tom"], "Léa et lea : une seule");
  assert.equal(naissanceConnue(e, "LEA"), 2015, "une case vide n'efface pas l'année");
  assert.deepEqual(e.poneys, ["Bambou", "Caramel", "Cookie"]);
  assert.deepEqual(e.equipes.map((q) => q.nom).sort(), ["Agon Benj", "Agon Paire"]);
});

test("concours suivant : l'équipe mise à jour remplace l'ancienne, l'année corrigée remplace", () => {
  let e = fusionnerEffectif(effectifVide("agon"), concours1, "2027-01-17");
  e = fusionnerEffectif(e, { clubId: "agon", equipes: [
    { id: "x", epreuveId: "benjamins", nom: "agon benj", cavaliers: [{ nom: "Léa", naissance: 2016 }, { nom: "Jules", naissance: 2014 }], poneys: ["Caramel", "Filou"] },
  ] }, "2027-02-14");
  assert.equal(naissanceConnue(e, "Léa"), 2016);
  const benj = e.equipes.filter((q) => q.epreuveId === "benjamins");
  assert.equal(benj.length, 1, "même nom et même épreuve : une seule équipe");
  assert.deepEqual(benj[0].cavaliers.map((c) => c.nom), ["Léa", "Jules"]);
  assert.equal(e.equipes[0].vueLe, "2027-02-14", "la plus récente en tête");
});

test("reprendre une équipe pour un nouveau concours", () => {
  const e = fusionnerEffectif(effectifVide("agon"), concours1, "2027-01-17");
  const dispo = equipesAReprendre(e, ["benjamins", "minimes"], []);
  assert.deepEqual(dispo.map((q) => q.nom), ["Agon Benj"], "épreuve non ouverte (paire BM2) : pas proposée");
  assert.deepEqual(equipesAReprendre(e, ["benjamins"], [{ id: "z", epreuveId: "benjamins", nom: "AGON BENJ", cavaliers: [], poneys: [] }]), [], "déjà engagée");
  const q = reprendreEquipe(dispo[0], "nouvel-id", e);
  assert.equal(q.id, "nouvel-id");
  assert.deepEqual(q.cavaliers.map((c) => c.naissance), [2015, 2014, null]);
  assert.deepEqual(q.poneys, ["Caramel", "Bambou", ""]);
});

console.log(`✅ ${n} tests passés`);

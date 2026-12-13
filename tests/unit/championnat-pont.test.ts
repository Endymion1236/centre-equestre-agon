/**
 * tests/unit/championnat-pont.test.ts — copier-coller avec le logiciel du club
 * (championnat-manche/src/moteur/pont.ts).
 *   npx tsx tests/unit/championnat-pont.test.ts
 */
import assert from "node:assert/strict";
import { epreuveDepuisCategorie, exporterHorairesClub, FORMAT_EQUIPES, importerEquipesClub } from "../../championnat-manche/src/moteur/pont";
import { lignesJournee } from "../../championnat-manche/src/moteur/journee";

let n = 0;
const test = (nom: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error(`❌ ${nom}`); throw e; } };

test("catégories du logiciel du club → épreuves du règlement", () => {
  assert.equal(epreuveDepuisCategorie("Benjamin", "Club 2"), "benjamins");
  assert.equal(epreuveDepuisCategorie("Paire minime", "Club 2"), "paire-bm2");
  assert.equal(epreuveDepuisCategorie("Paire poussin"), "paire-p2");
  assert.equal(epreuveDepuisCategorie("Paire junior", "Club 1"), "paire-i1");
  assert.equal(epreuveDepuisCategorie("Open", "Club 1"), "indice1");
  assert.equal(epreuveDepuisCategorie("Paire open", "Club Élite"), "paire-elite");
  assert.equal(epreuveDepuisCategorie("Découverte"), "serie4");
  assert.equal(epreuveDepuisCategorie("Cadet"), "cadets");
  assert.equal(epreuveDepuisCategorie("Bizarre"), null);
});

test("coller les équipes : épreuve ouverte reprise, les autres signalées", () => {
  let k = 0;
  const texte = JSON.stringify({ format: FORMAT_EQUIPES, equipes: [
    { nom: "Agon Benj", categorie: "Benjamin", indice: "Club 2", cavaliers: ["Léa Martin", "Tom Petit"], poneys: ["Caramel"] },
    { nom: "Agon Cadets", categorie: "Cadet", indice: "Club 2", cavaliers: ["X Y"], poneys: [] },
    { nom: "Mystère", categorie: "Bizarre", cavaliers: [], poneys: [] },
  ] });
  const r = importerEquipesClub(texte, ["benjamins"], () => `id${++k}`);
  assert.equal(r.equipes.length, 1);
  assert.deepEqual(r.equipes[0], { id: "id1", epreuveId: "benjamins", nom: "Agon Benj", cavaliers: [{ nom: "Léa Martin", naissance: null }, { nom: "Tom Petit", naissance: null }], poneys: ["Caramel", ""] });
  assert.deepEqual(r.ignorees, ["Agon Cadets (Cadet, Club 2 : épreuve non ouverte)", "Mystère (Bizarre : épreuve à choisir)"]);
  assert.match(importerEquipesClub("bonjour", [], () => "x").erreur!, /non reconnu/);
});

test("copier les horaires du club pour son logiciel", () => {
  const sessions = lignesJournee([{ id: "m1", categorieId: "benjamins", categorieIds: ["benjamins"], tour: 1, numero: 1, piste: 2, debut: "10:30", fin: "11:15", equipeIds: ["agon/b"] }],
    { clubId: "agon", equipes: [{ id: "b", epreuveId: "benjamins", nom: "Agon Benj", cavaliers: [{ nom: "Léa Martin" }], poneys: ["Caramel"] }] }, 30, 30);
  const j = JSON.parse(exporterHorairesClub(sessions, { nom: "Circuit", date: "2027-01-17" }));
  assert.equal(j.format, "championnat-manche/horaires@1");
  assert.deepEqual(j.passages[0], { equipe: "Agon Benj", epreuves: ["benjamins"], tour: 1, piste: 2, debut: "10:30", fin: "11:15", echauffement: "10:00", preparation: "09:30" });
});

console.log(`✅ ${n} tests passés`);

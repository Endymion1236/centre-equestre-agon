/**
 * tests/unit/pont-championnat.test.ts — copier-coller entre les saisons de Pony
 * Games du club et le championnat de la Manche (src/lib/concours/pont-championnat.ts).
 *   npx tsx tests/unit/pont-championnat.test.ts
 */
import assert from "node:assert/strict";
import { appliquerHorairesChampionnat, exporterPourChampionnat, FORMAT_HORAIRES } from "../../src/lib/concours/pont-championnat";
import { importerEquipesClub } from "../../championnat-manche/src/moteur/pont";
import type { SaisonPonyGames } from "../../src/lib/concours/saisons";

let n = 0;
const test = (nom: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error(`❌ ${nom}`); throw e; } };

const saison: SaisonPonyGames = {
  id: "s", nom: "2026/2027",
  cavaliers: [{ id: "c1", prenom: "Léa", nom: "Martin" }, { id: "c2", prenom: "Tom" }],
  equipes: [
    { id: "e1", nom: "Agon Benj", categorie: "Benjamin", indice: "Club 2", cavalierIds: ["c1", "c2"] },
    { id: "e2", nom: "Agon Paire", categorie: "Paire minime", indice: "Club 2", cavalierIds: ["c1"] },
  ],
  resultats: [{ id: "r1", nom: "Circuit", date: "2027-01-17", classements: [], engagements: [{ equipeId: "e1", poneys: { c1: "Caramel", c2: "Bambou" } }] }],
};

test("copier pour le championnat : équipes engagées, prénom nom, poneys ; reprises par le championnat", () => {
  const texte = exporterPourChampionnat(saison, saison.resultats[0]);
  const j = JSON.parse(texte);
  assert.deepEqual(j.equipes, [{ nom: "Agon Benj", categorie: "Benjamin", indice: "Club 2", cavaliers: ["Léa Martin", "Tom"], poneys: ["Caramel", "Bambou"] }]);
  const r = importerEquipesClub(texte, ["benjamins"], () => "x");
  assert.equal(r.equipes[0].epreuveId, "benjamins");
  assert.deepEqual(r.equipes[0].poneys, ["Caramel", "Bambou"]);
  assert.equal(JSON.parse(exporterPourChampionnat(saison, { ...saison.resultats[0], engagements: [] })).equipes.length, 2, "rien d'engagé : toute la saison");
});

test("coller les horaires du championnat : heure et durée posées, équipe engagée au besoin", () => {
  const texte = JSON.stringify({ format: FORMAT_HORAIRES, passages: [
    { equipe: "agon paire", debut: "09:00", fin: "09:30", tour: 1 },
    { equipe: "Agon Benj", debut: "10:30", fin: "11:15", tour: 1 },
    { equipe: "Agon Benj", debut: "14:00", fin: "14:45", tour: 2 },
    { equipe: "Inconnue", debut: "11:00", fin: "11:45" },
  ] });
  const r = appliquerHorairesChampionnat(saison, saison.resultats[0], texte);
  const g = (id: string) => r.concours.engagements!.find((x) => x.equipeId === id)!;
  assert.equal(g("e1").heure, "10:30");
  assert.equal(g("e2").heure, "09:00", "la paire, pas encore engagée, l'est maintenant");
  assert.equal(g("e1").duree, undefined, "45 min = durée habituelle d'une équipe");
  assert.deepEqual(r.concours.engagements!.map((x) => x.equipeId), ["e2", "e1"], "rangées par horaire");
  assert.deepEqual(r.inconnues, ["Inconnue"]);
  assert.deepEqual(r.autresTours, ["Agon Benj à 14:00"]);
  assert.match(appliquerHorairesChampionnat(saison, saison.resultats[0], "{}").erreur!, /ne vient pas/);
});

console.log(`✅ ${n} tests passés`);

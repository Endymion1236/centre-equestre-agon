/**
 * tests/unit/championnat-suivi.test.ts — suivi des engagements et liste des jeux
 * (championnat-manche/src/moteur/suivi.ts).
 *   npx tsx tests/unit/championnat-suivi.test.ts
 */
import assert from "node:assert/strict";
import { listeJeux, suiviEngagements } from "../../championnat-manche/src/moteur/suivi";
import type { Club, Engagement } from "../../championnat-manche/src/moteur/preparation";

let n = 0;
const test = (nom: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error(`❌ ${nom}`); throw e; } };
const clubs: Club[] = [{ id: "agon", nom: "Agon", responsables: [] }, { id: "stlo", nom: "Saint-Lô", responsables: [] }, { id: "pieux", nom: "Les Pieux", responsables: [] }];
const q = (id: string, epreuveId: string) => ({ id, epreuveId, nom: id, cavaliers: [], poneys: [] });
const engs: Engagement[] = [
  { clubId: "agon", equipes: [q("a", "benjamins"), q("b", "paire-bm2")] },
  { clubId: "stlo", equipes: [q("c", "minimes"), q("d", "minimes")] },
  { clubId: "pieux", equipes: [] },
];

test("montants, réglé, reste et reversement ; clubs sans engagement", () => {
  const s = suiviEngagements(clubs, engs, { clubs: { agon: { paye: true } } });
  assert.deepEqual(s.lignes.map((l) => [l.nom, l.total, l.paye]), [["Agon", 85, true], ["Saint-Lô", 110, false]]);
  assert.deepEqual(s.totaux, { equipes: 3, paires: 1, du: 195, regle: 85, reversement: 18 });
  assert.deepEqual(s.sansEngagement, ["Les Pieux"], "engagement vide = pas engagé");
});

test("liste des jeux : un par ligne, numéros retirés", () => {
  assert.deepEqual(listeJeux("1. Slalom\n2) Drapeaux\n\n  Bouteilles  "), ["Slalom", "Drapeaux", "Bouteilles"]);
  assert.deepEqual(listeJeux(undefined), []);
});

console.log(`✅ ${n} tests passés`);

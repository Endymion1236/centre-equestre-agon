/**
 * tests/unit/championnat-classement.test.ts — résultats et classement du championnat
 * (championnat-manche/src/moteur/classement.ts).
 *   npx tsx tests/unit/championnat-classement.test.ts
 */
import assert from "node:assert/strict";
import { classementSaison, lignesTriees, pointsDeLigne, verifierPlaces, type LigneResultat, type ResultatsConcours } from "../../championnat-manche/src/moteur/classement";

let n = 0;
const test = (nom: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error(`❌ ${nom}`); throw e; } };
const l = (clubId: string, equipe: string, place: number | null, epreuveId = "benjamins"): LigneResultat => ({ equipeId: `${clubId}/${equipe}`, epreuveId, clubId, equipe, place });

test("points du règlement : 10, 8, 7… ; non classée = 0", () => {
  assert.deepEqual([1, 2, 3, 9, 10].map((p) => pointsDeLigne(l("a", "x", p))), [10, 8, 7, 1, 0]);
  assert.equal(pointsDeLigne(l("a", "x", null)), 0);
});

test("saisie : ex aequo permis, trou et place trop grande signalés", () => {
  assert.deepEqual(verifierPlaces([l("a", "A", 1), l("b", "B", 2), l("c", "C", 2), l("d", "D", 4)]), [], "deux 2es puis 4e : normal");
  assert.ok(verifierPlaces([l("a", "A", 1), l("b", "B", 3)]).some((m) => /place 2 absente/.test(m)));
  assert.ok(verifierPlaces([l("a", "A", 1), l("b", "B", 5)]).some((m) => /dépasse/.test(m)));
  assert.ok(verifierPlaces([l("a", "A", 1), l("b", "B", null)]).some((m) => /sans place/.test(m)));
  assert.deepEqual(lignesTriees([l("b", "B", null), l("a", "A", 2), l("c", "C", 1)], "benjamins").map((x) => x.equipe), ["C", "A", "B"]);
});

test("classement de la saison : points additionnés, même équipe malgré la casse, ex aequo au même rang", () => {
  const r: ResultatsConcours[] = [
    { concoursId: "c1", nom: "C1", date: "2027-01-17", publie: true, lignes: [l("agon", "Agon Benj", 1), l("stlo", "Saint-Lô Benj", 2), l("cher", "Cherbourg Benj", 3)] },
    { concoursId: "c2", nom: "C2", date: "2027-02-14", publie: true, lignes: [l("agon", "agon benj", 3), l("stlo", "Saint-Lô Benj", 1), l("cher", "Cherbourg Benj", 2)] },
    { concoursId: "c3", nom: "C3", date: "2027-03-14", publie: false, lignes: [l("cher", "Cherbourg Benj", 1)] },
  ];
  const c = classementSaison(r).benjamins;
  assert.deepEqual(c.map((x) => [x.equipe, x.total, x.rang]), [["Saint-Lô Benj", 18, 1], ["Agon Benj", 17, 2], ["Cherbourg Benj", 15, 3]], "c3 non publié : ignoré");
  assert.deepEqual(c[1].parConcours, { c1: 10, c2: 7 });
  const ex = classementSaison([{ concoursId: "c1", nom: "", date: "", publie: true, lignes: [l("a", "A", 1), l("b", "B", 1), l("c", "C", 3)] }]).benjamins;
  assert.deepEqual(ex.map((x) => x.rang), [1, 1, 3]);
});

console.log(`✅ ${n} tests passés`);

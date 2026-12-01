/**
 * tests/unit/modeles-planning.test.ts — modifier une tâche d'un modèle de planning (01/12/2026).
 *   npx tsx tests/unit/modeles-planning.test.ts
 */
import assert from "node:assert/strict";
import { remplacerTache, saisieDepuisTache, tacheDepuisSaisie } from "../../src/app/admin/management/modeles-utils";
import type { TacheModele } from "../../src/app/admin/management/types";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}

const soins: TacheModele = { tacheTypeId: "soins", tacheLabel: "Soins", categorie: "soins" as any, salarieId: "s1", salarieName: "Léa", jour: "lundi" as any, heureDebut: "08:00", dureeMinutes: 60, notes: "box du fond" };
const cours: TacheModele = { ...soins, tacheTypeId: "cours", tacheLabel: "Cours", heureDebut: "10:00", notes: undefined };

test("modifier l'heure, la durée et le jour : la tâche garde sa place et ses notes", () => {
  const s = { ...saisieDepuisTache(soins), heureDebut: "07:30", dureeMinutes: 90, jour: "mardi" as any };
  const t = tacheDepuisSaisie(s, { id: "soins", label: "Soins", categorie: "soins" as any }, { id: "s1", nom: "Léa" }, soins)!;
  const r = remplacerTache([soins, cours], 0, t);
  assert.equal(r.length, 2);
  assert.deepEqual([r[0].heureDebut, r[0].dureeMinutes, r[0].jour, r[0].notes], ["07:30", 90, "mardi", "box du fond"]);
  assert.equal(r[1], cours);
});

test("changer de salarié et de tâche : libellés repris des listes", () => {
  const t = tacheDepuisSaisie({ ...saisieDepuisTache(soins), salarieId: "s2", tacheTypeId: "cours" }, { id: "cours", label: "Cours", categorie: "enseignement" as any }, { id: "s2", nom: "Tom" }, soins)!;
  assert.deepEqual([t.salarieName, t.tacheLabel, t.categorie], ["Tom", "Cours", "enseignement"]);
});

test("salarié parti, non changé : la tâche reste modifiable avec son nom", () => {
  const t = tacheDepuisSaisie({ ...saisieDepuisTache(soins), heureDebut: "09:00" }, { id: "soins", label: "Soins", categorie: "soins" as any }, undefined, soins)!;
  assert.equal(t.salarieName, "Léa");
  assert.equal(tacheDepuisSaisie({ ...saisieDepuisTache(soins), salarieId: "inconnu" }, undefined, undefined, soins), null);
});

test("indice hors liste : rien ne change", () => {
  const l = [soins];
  assert.equal(remplacerTache(l, 3, cours), l);
});

console.log(`\n✅ ${passes} tests passés`);

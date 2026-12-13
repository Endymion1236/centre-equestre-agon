/**
 * tests/unit/championnat-direct.test.ts — retards du jour J
 * (championnat-manche/src/moteur/direct.ts).
 *   npx tsx tests/unit/championnat-direct.test.ts
 */
import assert from "node:assert/strict";
import type { MancheHoraire } from "../../championnat-manche/src/moteur/horaires";
import { decalerManches, heureCourante, phraseRetard, retardTotal } from "../../championnat-manche/src/moteur/direct";

let n = 0;
const test = (nom: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error(`❌ ${nom}`); throw e; } };
const m = (id: string, debut: string, fin: string): MancheHoraire => ({ id, categorieId: "b", categorieIds: ["b"], tour: 1, numero: 1, piste: 1, debut, fin, equipeIds: [] });
const jour = [m("a", "09:00", "09:45"), m("b", "10:30", "11:15"), m("c", "11:15", "12:00")];

test("+10 min à partir de 10:30 : seules les manches pas encore commencées bougent", () => {
  const d = decalerManches(jour, "10:30", 10);
  assert.deepEqual(d.map((x) => `${x.debut}-${x.fin}`), ["09:00-09:45", "10:40-11:25", "11:25-12:10"]);
});

test("rattraper du temps : jamais avant l'heure annoncée", () => {
  const d = decalerManches(jour, "10:20", -20);
  assert.equal(d[1].debut, "10:20", "10:30 − 20 = 10:10, ramené à 10:20");
  assert.equal(d[2].debut, "11:05", "même décalage pour toutes : l'ordre et les écarts restent");
  assert.equal(decalerManches(jour, "10:30", 0), jour);
});

test("retard cumulé et phrase", () => {
  const r = [{ aPartirDe: "10:30", minutes: 10, le: "" }, { aPartirDe: "11:00", minutes: 5, le: "" }];
  assert.equal(retardTotal(r), 15);
  assert.match(phraseRetard(r)!, /Retard de 15 min .* annonce à 11:00/);
  assert.equal(phraseRetard([]), null);
  assert.equal(heureCourante(new Date(2027, 0, 17, 10, 37)), "10:35");
});

console.log(`✅ ${n} tests passés`);

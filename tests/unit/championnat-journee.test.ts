/**
 * tests/unit/championnat-journee.test.ts — « Ma journée » d'un club et feuille de
 * table (championnat-manche/src/moteur/journee.ts).
 *   npx tsx tests/unit/championnat-journee.test.ts
 */
import assert from "node:assert/strict";
import type { MancheHoraire } from "../../championnat-manche/src/moteur/horaires";
import type { Engagement } from "../../championnat-manche/src/moteur/preparation";
import { feuilleTable, journeeVide, lignesJournee, occupations as occupationsDe, parPersonne, verifierJournee, type Journee } from "../../championnat-manche/src/moteur/journee";

let n = 0;
const test = (nom: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error(`❌ ${nom}`); throw e; } };

const manches: MancheHoraire[] = [
  { id: "m2", categorieId: "benjamins", categorieIds: ["benjamins"], tour: 1, numero: 1, piste: 1, debut: "10:30", fin: "11:15", equipeIds: ["agon/b", "cherbourg/b"] },
  { id: "m1", categorieId: "paire-bm2", categorieIds: ["paire-bm2"], tour: 1, numero: 1, piste: 1, debut: "09:00", fin: "09:30", equipeIds: ["agon/p", "saint-lo/p"] },
  { id: "m3", categorieId: "poussins", categorieIds: ["poussins"], tour: 1, numero: 1, piste: 1, debut: "11:15", fin: "12:00", equipeIds: ["saint-lo/x"] },
];
const agon: Engagement = { clubId: "agon", equipes: [
  { id: "b", epreuveId: "benjamins", nom: "Agon Benj", cavaliers: ["Léa", "Jules", "Inès", "Nino", "Lili"].map((nom) => ({ nom })), poneys: ["Caramel", "Bambou", "Cookie", "Filou", "Gribouille"] },
  { id: "p", epreuveId: "paire-bm2", nom: "Agon Paire", cavaliers: [{ nom: "Léa" }, { nom: "Tom" }], poneys: ["Caramel", "Vanille"] },
] };

test("sessions du club dans l'ordre, préparation et échauffement avant chaque passage", () => {
  const s = lignesJournee(manches, agon, 30, 30);
  assert.deepEqual(s.map((x) => x.debut), ["09:00", "10:30"], "seulement les sessions d'Agon, triées");
  const p = s[1].passages[0];
  assert.equal(p.equipe, "Agon Benj");
  assert.equal(p.prepa, "09:30"); assert.equal(p.echauffement, "10:00");
  assert.equal(p.cle, "b|t1");
  assert.equal(s[0].passages.length, 1, "l'équipe de Saint-Lô n'est pas une ligne d'Agon");
});

test("juge et placeur à nommer pour chaque session ; une personne jamais à deux endroits", () => {
  const s = lignesJournee(manches, agon, 30, 30);
  const j: Journee = { ...journeeVide("agon"), sessions: { "s:p|t1": { juge: "Marc", placeur: "Sophie" } }, passages: {} };
  let al = verifierJournee(s, j);
  assert.ok(al.some((a) => /10:30 : juge et placeur à nommer/.test(a.message)));
  assert.ok(!al.some((a) => a.niveau === "bloquant"));
  // Marc juge à 10:30 et responsable de l'échauffement des benjamins (10:00-10:30) : pas de chevauchement.
  j.sessions["s:b|t1"] = { juge: "Marc", placeur: "Sophie" };
  j.passages["b|t1"] = { echauffement: "Marc", coach: "Nicolas", facteur: "Lili" };
  al = verifierJournee(s, j);
  assert.deepEqual(al, [], "échauffement puis jugement s'enchaînent ; Lili facteur de sa propre équipe");
  // Sophie placeuse à 10:30 et coach de la même session : deux endroits.
  j.passages["b|t1"].coach = "sophie";
  al = verifierJournee(s, j);
  assert.ok(al.some((a) => a.niveau === "bloquant" && /Sophie est attendu\(e\) à deux endroits/.test(a.message)));
  // Léa, cavalière des benjamins, nommée juge de leur session.
  j.passages["b|t1"].coach = "Nicolas"; j.sessions["s:b|t1"].juge = "Léa";
  al = verifierJournee(s, j);
  assert.ok(al.some((a) => /Léa est attendu\(e\) à deux endroits : cavalier « Agon Benj »/.test(a.message) || /Léa est attendu\(e\) à deux endroits : juge à 10:30/.test(a.message)));
});

test("qui fait quoi à quelle heure : une ligne par personne, tâches dans l'ordre", () => {
  const s = lignesJournee(manches, agon, 30, 30);
  const j: Journee = { ...journeeVide("agon"), sessions: { "s:p|t1": { juge: "Marc" }, "s:b|t1": { placeur: "Marc" } }, passages: {} };
  const marc = parPersonne(occupationsDe(s, j)).find((p) => p.personne === "Marc")!;
  assert.deepEqual(marc.taches.map((t) => t.role), ["juge", "placeur"]);
  const lea = parPersonne(occupationsDe(s, j)).find((p) => p.personne === "Léa")!;
  assert.equal(lea.taches.length, 2, "Léa court la paire puis les benjamins");
});

test("horaires recalculés : les noms suivent l'équipe, pas la manche", () => {
  const j: Journee = { ...journeeVide("agon"), sessions: { "s:b|t1": { juge: "Marc", placeur: "Sophie" } }, passages: { "b|t1": { coach: "Nicolas" } } };
  // Nouveau calcul : les benjamins d'Agon passent dans une autre manche, à une autre heure.
  const recalcul: MancheHoraire[] = [{ id: "benjamins-t1-m2", categorieId: "benjamins", categorieIds: ["benjamins"], tour: 1, numero: 2, piste: 1, debut: "14:00", fin: "14:45", equipeIds: ["agon/b"] }];
  const s = lignesJournee(recalcul, agon, 30, 30);
  assert.equal(s[0].passages[0].echauffement, "13:30", "les heures suivent les horaires publiés");
  assert.deepEqual(verifierJournee(s, j), [], "juge et placeur toujours nommés");
  assert.equal(j.passages[s[0].passages[0].cle].coach, "Nicolas");
  assert.equal(feuilleTable(recalcul, [j])[0].clubs[0].juge, "Marc");
});

test("feuille de table : chaque club qui court nomme son juge et son placeur", () => {
  const j: Journee = { ...journeeVide("agon"), sessions: { "s:p|t1": { juge: "Marc", placeur: "Sophie" } }, passages: {} };
  const t = feuilleTable(manches, [j]);
  assert.deepEqual(t.map((l) => l.debut), ["09:00", "10:30", "11:15"]);
  assert.deepEqual(t[0].clubs, [{ clubId: "agon", juge: "Marc", placeur: "Sophie" }, { clubId: "saint-lo", juge: "", placeur: "" }]);
  assert.deepEqual(t[2].clubs.map((c) => c.clubId), ["saint-lo"]);
});


console.log(`✅ ${n} tests passés`);

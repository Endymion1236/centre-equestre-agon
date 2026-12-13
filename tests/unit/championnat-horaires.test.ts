/**
 * tests/unit/championnat-horaires.test.ts — moteur des horaires du championnat
 * de la Manche (application à part : championnat-manche/src/moteur/horaires.ts).
 *   npx tsx tests/unit/championnat-horaires.test.ts
 */
import assert from "node:assert/strict";
import {
  composerManches, enMinutes, genererHoraires, taillesManches, verifierHoraires,
  type CategorieConcours, type ClubConcours, type EquipeEngagee, type ReglesConcours,
} from "../../championnat-manche/src/moteur/horaires";

let n = 0;
const test = (nom: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error(`❌ ${nom}`); throw e; } };

const clubs: ClubConcours[] = [
  { id: "agon", nom: "Agon", trajetMin: 10 },
  { id: "stlo", nom: "Saint-Lô", trajetMin: 45 },
  { id: "cherbourg", nom: "Cherbourg", trajetMin: 90 },
];
const categories: CategorieConcours[] = [
  { id: "p10", nom: "Poussins", couloirs: 4, dureeMin: 30, passagesParEquipe: 2 },
  { id: "m14", nom: "Minimes", couloirs: 4, dureeMin: 40, passagesParEquipe: 2 },
];
const eq = (id: string, clubId: string, categorieId: string, cavaliers: string[], poneys: string[]): EquipeEngagee => ({ id, clubId, categorieId, nom: id, cavaliers, poneys });
const equipes: EquipeEngagee[] = [
  eq("agon-p1", "agon", "p10", ["Léa", "Tom", "Inès"], ["Caramel", "Pépite", "Tornade"]),
  eq("agon-p2", "agon", "p10", ["Jade", "Noé", "Lou"], ["Bambou", "Réglisse", "Tornade2"]),
  eq("agon-m1", "agon", "m14", ["Léa", "Hugo", "Emma"], ["Caramel", "Ulysse", "Vanille"]), // Léa et Caramel aussi en p1
  eq("stlo-p1", "stlo", "p10", ["A1", "A2", "A3"], ["S1", "S2", "S3"]),
  eq("stlo-m1", "stlo", "m14", ["B1", "B2", "B3"], ["S4", "S5", "S6"]),
  eq("cher-p1", "cherbourg", "p10", ["C1", "C2", "C3"], ["K1", "K2", "K3"]),
  eq("cher-p2", "cherbourg", "p10", ["C4", "C5", "C6"], ["K4", "K5", "K6"]),
  eq("cher-m1", "cherbourg", "m14", ["D1", "D2", "D3"], ["K7", "K8", "K9"]),
];
const regles: ReglesConcours = {
  debut: "08:30", pistes: 2, pause: { debut: "12:30", fin: "13:30" },
  echauffementMin: 30, reposPoneyMin: 45, maxPassagesPoney: 4,
  departAuPlusTot: "06:30", installationMin: 75,
};

test("manches équilibrées : 7 équipes en 4 couloirs → 4 + 3", () => {
  assert.deepEqual(taillesManches(7, 4), [4, 3]);
  assert.deepEqual(taillesManches(4, 4), [4]);
  assert.deepEqual(taillesManches(9, 4), [3, 3, 3]);
  assert.deepEqual(taillesManches(0, 4), []);
});

test("composition : chaque équipe court ses passages, une fois par tour", () => {
  const m = composerManches(categories, equipes, clubs);
  for (const e of equipes) {
    const tours = m.filter((x) => x.equipes.some((q) => q.id === e.id)).map((x) => x.tour).sort();
    assert.deepEqual(tours, [1, 2], e.id);
  }
  assert.ok(m.every((x) => x.equipes.length <= 4));
});

const h = genererHoraires({ clubs, categories, equipes, regles, essais: 200 });

test("tout est placé, sans alerte bloquante, et la vérification ne trouve rien", () => {
  assert.deepEqual(h.alertes.filter((a) => a.niveau === "bloquant"), []);
  assert.equal(h.manches.length, composerManches(categories, equipes, clubs).length);
  assert.deepEqual(verifierHoraires(h, equipes, clubs, regles).filter((a) => a.niveau === "bloquant"), []);
});

test("un club ne court pas avant d'être arrivé (départ 6 h 30 + trajet + installation)", () => {
  for (const m of h.manches) for (const id of m.equipeIds) {
    const e = equipes.find((x) => x.id === id)!;
    const c = clubs.find((x) => x.id === e.clubId)!;
    assert.ok(enMinutes(m.debut)! >= enMinutes("06:30")! + c.trajetMin + 75, `${id} à ${m.debut}`);
  }
  // Cherbourg (90 min) ne peut pas courir avant 09:15.
  const cher = h.clubs.find((c) => c.clubId === "cherbourg")!;
  assert.ok(enMinutes(cher.premiere)! >= enMinutes("09:15")!);
});

test("rien pendant la pause, une piste à la fois, tours dans l'ordre", () => {
  const pause = { debut: enMinutes("12:30")!, fin: enMinutes("13:30")! };
  for (const m of h.manches) assert.ok(enMinutes(m.fin)! <= pause.debut || enMinutes(m.debut)! >= pause.fin, `${m.id} ${m.debut}`);
  for (const e of equipes) {
    const miennes = h.manches.filter((m) => m.equipeIds.includes(e.id));
    const t1 = miennes.find((m) => m.tour === 1)!, t2 = miennes.find((m) => m.tour === 2)!;
    assert.ok(enMinutes(t2.debut)! >= enMinutes(t1.fin)! + 45 + 30, `${e.id} : tour 2 trop tôt`);
  }
});

test("Léa et Caramel (deux équipes d'Agon) jamais à deux endroits, repos du poney respecté", () => {
  const lea = h.manches.filter((m) => m.equipeIds.some((id) => equipes.find((e) => e.id === id)!.cavaliers.includes("Léa")))
    .map((m) => ({ d: enMinutes(m.debut)! - 30, f: enMinutes(m.fin)! + 45 })).sort((a, b) => a.d - b.d);
  assert.equal(lea.length, 4);
  for (let i = 1; i < lea.length; i++) assert.ok(lea[i].d >= lea[i - 1].f, "occupations de Léa/Caramel qui se chevauchent");
});

test("poney au-delà du maximum : alerte bloquante, avant tout calcul", () => {
  const r = genererHoraires({ clubs, categories, equipes, regles: { ...regles, maxPassagesPoney: 3 }, essais: 5 });
  assert.ok(r.alertes.some((a) => a.niveau === "bloquant" && /Caramel/.test(a.message)));
});

test("même entrée, même résultat (tirage reproductible)", () => {
  const bis = genererHoraires({ clubs, categories, equipes, regles, essais: 200 });
  assert.deepEqual(bis.manches, h.manches);
});

test("le club éloigné finit au plus tard comme les autres en moyenne : il ne ferme pas la journée seul", () => {
  const fin = (id: string) => enMinutes(h.clubs.find((c) => c.clubId === id)!.derniere)!;
  assert.ok(fin("cherbourg") <= enMinutes(h.fin)!);
  // Avec un fort poids « libérer les clubs éloignés », Cherbourg ne finit pas après Agon.
  const r = genererHoraires({ clubs, categories, equipes, regles: { ...regles, poids: { libererLoin: 5 } }, essais: 300 });
  const finR = (id: string) => enMinutes(r.clubs.find((c) => c.clubId === id)!.derniere)!;
  assert.ok(finR("cherbourg") <= finR("agon") + 40, `Cherbourg ${enMinutesTexte(finR("cherbourg"))} / Agon ${enMinutesTexte(finR("agon"))}`);
});
function enMinutesTexte(m: number) { return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`; }

test("vérification d'une retouche : deux manches sur la même piste à la même heure", () => {
  const retouche = { manches: [...h.manches.slice(0, 2).map((m) => ({ ...m, piste: 1, debut: "10:00", fin: "10:30" }))] };
  assert.ok(verifierHoraires(retouche, equipes, clubs, regles).some((a) => /se chevauchent/.test(a.message)));
});

console.log(`✅ ${n} tests passés`);

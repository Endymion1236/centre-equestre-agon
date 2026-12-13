/**
 * tests/unit/championnat-horaires.test.ts — moteur des horaires du championnat
 * de la Manche (application à part : championnat-manche/src/moteur/horaires.ts).
 *   npx tsx tests/unit/championnat-horaires.test.ts
 */
import assert from "node:assert/strict";
import {
  composerManches, enMinutes, genererHoraires, rangsPistes, taillesManches, taillesSelonMotif, verifierHoraires,
  type CategorieConcours, type ClubConcours, type EquipeEngagee, type ReglesConcours,
} from "../../championnat-manche/src/moteur/horaires";
import {
  EPREUVES_2026_2027, LIGNES_PAR_DEFAUT, pointsChampionnat, trancheAdmise, trancheDeNaissance, verifierEngagements,
} from "../../championnat-manche/src/moteur/reglement";
import {
  alertesHomonymes, calculerHoraires, concoursParDefaut, entreeMoteur, lignesDesPistes, taillesDesPistes, ficheClub, identite, lundiPrecedent, montantsClub, nomsDuClub, trajetEstime, trajetsDuConcours, verifierClub,
  type Club, type Engagement,
} from "../../championnat-manche/src/moteur/preparation";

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

test("session partagée (règlement) : deux catégories dans les mêmes manches, chacune garde la sienne", () => {
  const cats: CategorieConcours[] = [
    { id: "benjamins", nom: "Benjamins", couloirs: 5, dureeMin: 45, passagesParEquipe: 1, groupe: "BM" },
    { id: "minimes", nom: "Minimes", couloirs: 5, dureeMin: 45, passagesParEquipe: 1, groupe: "BM" },
  ];
  const eqs = [
    eq("b1", "agon", "benjamins", ["x1"], ["y1"]), eq("b2", "stlo", "benjamins", ["x2"], ["y2"]), eq("b3", "cherbourg", "benjamins", ["x3"], ["y3"]),
    eq("m1", "agon", "minimes", ["x4"], ["y4"]), eq("m2", "cherbourg", "minimes", ["x5"], ["y5"]),
  ];
  const m = composerManches(cats, eqs, clubs);
  assert.equal(m.length, 1, "5 équipes, 5 lignes : une seule session");
  assert.deepEqual(m[0].categorieIds.sort(), ["benjamins", "minimes"]);
  const r = genererHoraires({ clubs, categories: cats, equipes: eqs, regles: { ...regles, pistes: 1 }, essais: 20 });
  assert.equal(r.manches.length, 1);
  assert.equal(r.clubs.find((c) => c.clubId === "agon")!.manches, 1, "Agon : un seul juge et un seul placeur à fournir");
});

test("règlement 2026-2027 : tranches d'âge (âge compté en 2027) et surclassement de 2 catégories", () => {
  assert.equal(trancheDeNaissance(2017), "poussins");
  assert.equal(trancheDeNaissance(2015), "benjamins");
  assert.equal(trancheDeNaissance(2010), "juniors");
  assert.equal(trancheDeNaissance(1990), "club");
  assert.equal(trancheDeNaissance(2021), "s5");
  assert.equal(trancheDeNaissance(2019), "u9");
  const ep = (id: string) => EPREUVES_2026_2027.find((e) => e.id === id)!;
  assert.ok(trancheAdmise("poussins", ep("minimes")), "poussin surclassé de 2");
  assert.ok(!trancheAdmise("poussins", ep("cadets")), "3 catégories : non");
  assert.ok(!trancheAdmise("minimes", ep("benjamins")), "jamais vers le bas");
  assert.ok(!trancheAdmise("poussins", ep("serie5")), "Série 5 réservée aux 4-7 ans");
  assert.ok(trancheAdmise("juniors", ep("indice1")), "indice 1 tous âges");
  assert.ok(trancheAdmise("cadets", ep("club")), "club dès 15 ans");
  assert.equal(LIGNES_PAR_DEFAUT, 5);
});

test("règlement : 3 participations au plus (2 si réglé ainsi), pas deux fois la même épreuve, indices consécutifs, effectif", () => {
  const naiss = { Léa: 2016, Tom: 2016, Inès: 2015, Noé: 2016, Lou: 2015, Hugo: 2013 };
  const a = verifierEngagements([
    { id: "1", nom: "Agon benjamins", categorieId: "benjamins", cavaliers: ["Léa", "Tom", "Inès", "Noé"] },
    { id: "2", nom: "Agon paire élite", categorieId: "paire-elite", cavaliers: ["Léa", "Lou"] },
    { id: "3", nom: "Agon paire BM2", categorieId: "paire-bm2", cavaliers: ["Léa", "Hugo"] },
    { id: "4", nom: "Agon minimes", categorieId: "minimes", cavaliers: ["Hugo", "Tom"] },
  ], EPREUVES_2026_2027, naiss);
  const textes = a.filter((x) => x.niveau === "bloquant").map((x) => x.message).join(" | ");
  assert.doesNotMatch(textes, /Léa est engagé 3 fois/, "3 participations : permis par défaut");
  const deux = verifierEngagements([
    { id: "1", nom: "Agon benjamins", categorieId: "benjamins", cavaliers: ["Léa", "Tom", "Inès", "Noé"] },
    { id: "3", nom: "Agon paire BM2", categorieId: "paire-bm2", cavaliers: ["Léa", "Hugo"] },
    { id: "5", nom: "Agon indice 1", categorieId: "indice1", cavaliers: ["Léa", "Lou", "Hugo", "Tom"] },
  ], EPREUVES_2026_2027, naiss, 2);
  assert.ok(deux.some((x) => /Léa est engagé 3 fois : 2 participations/.test(x.message)), "réglé à 2 : refusé");
  assert.match(textes, /Léa : indices non consécutifs/, "benjamins (2), élite, BM2 (2) : écart de deux niveaux");
  assert.match(textes, /Agon minimes.*2 cavalier/);
  const b = verifierEngagements([
    { id: "1", nom: "Agon benjamins", categorieId: "benjamins", cavaliers: ["Léa", "Tom", "Inès", "Noé"] },
    { id: "2", nom: "Agon paire élite", categorieId: "paire-elite", cavaliers: ["Léa", "Lou"] },
  ], EPREUVES_2026_2027, naiss);
  assert.ok(b.some((x) => /indices non consécutifs/.test(x.message)), "indice 2 + élite : non consécutifs");
  const c = verifierEngagements([
    { id: "1", nom: "Agon benjamins", categorieId: "benjamins", cavaliers: ["Léa", "Tom", "Inès", "Noé"] },
    { id: "2", nom: "Agon indice 1", categorieId: "indice1", cavaliers: ["Léa", "Lou", "Hugo", "Tom"] },
  ], EPREUVES_2026_2027, naiss);
  assert.deepEqual(c.filter((x) => x.niveau === "bloquant"), [], "indice 2 + indice 1 : permis");
});

test("points du championnat : 10, 8, 7, 6, 5, 4…", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 9, 10, 11].map(pointsChampionnat), [10, 8, 7, 6, 5, 4, 1, 0, 0]);
});

// ── De la saisie des clubs au moteur ──
const clubsBase: Club[] = [
  { id: "agon", nom: "Agon-Coutainville", lat: 49.047, lon: -1.597, responsables: [] },
  { id: "picotin", nom: "Le Picotin", lat: 49.116, lon: -1.091, responsables: [] },
  { id: "cherbourg", nom: "Étrier Cherbourgeois", lat: 49.633, lon: -1.616, responsables: [] },
];
const concoursAgon = { ...concoursParDefaut({ id: "c1", nom: "Agon 22/11", date: "2026-11-22", clubHoteId: "agon" }), pistes: 2 };
const engagementsBase: Engagement[] = [
  { clubId: "agon", equipes: [
    { id: "e1", epreuveId: "benjamins", nom: "Agon Galopins", cavaliers: [{ nom: "Léa", naissance: 2016 }, { nom: "Tom", naissance: 2015 }, { nom: "Inès", naissance: 2016 }, { nom: "Noé", naissance: 2015 }], poneys: ["Caramel", "Pépite", "Tornade", "Bambou"] },
    { id: "e2", epreuveId: "paire-bm2", nom: "Agon Duo", cavaliers: [{ nom: "léa", naissance: 2016 }, { nom: "Hugo", naissance: 2013 }], poneys: ["caramel", "Ulysse"] },
  ] },
  { clubId: "picotin", equipes: [
    { id: "e1", epreuveId: "benjamins", nom: "Picotin 1", cavaliers: [{ nom: "Léa", naissance: 2015 }, { nom: "A", naissance: 2015 }, { nom: "B", naissance: 2016 }, { nom: "C", naissance: 2016 }], poneys: ["Caramel", "P2", "P3", "P4"] },
  ] },
  { clubId: "cherbourg", equipes: [] },
];

test("trajets : vol d'oiseau × 1,3 à 65 km/h, le club hôte à 0, correction manuelle prioritaire", () => {
  const t = trajetsDuConcours(concoursAgon, clubsBase);
  assert.equal(t.agon, 0);
  assert.ok(t.picotin >= 35 && t.picotin <= 55, `Picotin ${t.picotin} min`);
  assert.ok(t.cherbourg >= 70 && t.cherbourg <= 90, `Cherbourg ${t.cherbourg} min`);
  assert.equal(trajetsDuConcours({ ...concoursAgon, trajetsManuels: { cherbourg: 95 } }, clubsBase).cherbourg, 95);
  assert.equal(trajetEstime({ lat: null, lon: 1 }, { lat: 1, lon: 1 }), null);
});

test("identités : même nom dans deux clubs = deux personnes ; casse et accents ignorés dans un club", () => {
  const e = entreeMoteur(concoursAgon, clubsBase, engagementsBase);
  const galopins = e.equipes.find((q) => q.id === "agon/e1")!, duo = e.equipes.find((q) => q.id === "agon/e2")!, pic = e.equipes.find((q) => q.id === "picotin/e1")!;
  assert.ok(duo.cavaliers.includes(galopins.cavaliers[0]), "Léa / léa à Agon : la même cavalière");
  assert.ok(duo.poneys.includes(galopins.poneys[0]), "Caramel / caramel à Agon : le même poney");
  assert.ok(!pic.cavaliers.includes(galopins.cavaliers[0]), "la Léa du Picotin est une autre personne");
  assert.equal(identite("agon", "Léa "), identite("agon", "lea"));
  assert.deepEqual(e.clubs.map((c) => c.id).sort(), ["agon", "picotin"], "un club sans équipe n'entre pas dans le calcul");
});

test("horaires calculés depuis la saisie : Léa et Caramel d'Agon jamais à deux endroits, alertes lisibles", () => {
  const h = calculerHoraires(concoursAgon, clubsBase, engagementsBase, 50);
  assert.deepEqual(h.alertes.filter((a) => a.niveau === "bloquant"), []);
  const fiche = ficheClub(h, "agon", [{ id: "agon/e1", nom: "Agon Galopins", clubId: "agon", epreuveId: "benjamins" }, { id: "agon/e2", nom: "Agon Duo", clubId: "agon", epreuveId: "paire-bm2" }, { id: "picotin/e1", nom: "Picotin 1", clubId: "picotin", epreuveId: "benjamins" }]);
  assert.equal(fiche.manches.length, 2);
  const [a, b] = fiche.manches.map((m) => ({ d: enMinutes(m.debut)!, f: enMinutes(m.fin)! })).sort((x, y) => x.d - y.d);
  assert.ok(b.d - 30 >= a.f + 30, "échauffement + repos de Caramel entre les deux manches");
  const trop = calculerHoraires({ ...concoursAgon, maxPassagesPoney: 1 }, clubsBase, engagementsBase, 5);
  const msg = trop.alertes.map((x) => x.message).join(" ");
  assert.match(msg, /Caramel \(Agon-Coutainville\)/, msg);
  assert.doesNotMatch(msg, /agon:/);
});

test("règlement d'un club, montants, noms déjà saisis, date limite", () => {
  const al = verifierClub({ ...concoursAgon, epreuves: concoursAgon.epreuves.filter((e) => e.id !== "paire-bm2") }, engagementsBase[0]);
  assert.ok(al.some((a) => /pas ouverte/.test(a.message)));
  assert.ok(verifierClub(concoursAgon, { clubId: "x", equipes: [{ id: "q", epreuveId: "paire-bm2", nom: "Doublon", cavaliers: [{ nom: "A", naissance: 2015 }, { nom: "B", naissance: 2015 }], poneys: ["Rio", "rio"] }] })
    .some((a) => /noté 2 fois/.test(a.message)));
  assert.deepEqual(montantsClub(engagementsBase[0]), { equipes: 1, paires: 1, total: 85, reversementFinale: 8 });
  const noms = nomsDuClub(engagementsBase[0]);
  assert.deepEqual(noms.poneys, ["Bambou", "Caramel", "Pépite", "Tornade", "Ulysse"], "Caramel / caramel : une seule proposition");
  assert.equal(noms.cavaliers.filter((c) => /^l[ée]a$/i.test(c.nom)).length, 1);
  assert.equal(lundiPrecedent("2026-11-22"), "2026-11-16", "concours le dimanche 22 → lundi 16");
  assert.equal(lundiPrecedent("2026-11-23"), "2026-11-16", "concours un lundi → le lundi d'avant");
});

// ── Pistes de tailles différentes (demande du 13/12/2026) ─────────────────
const seul: ClubConcours[] = [{ id: "x", nom: "X", trajetMin: 0 }];
const equipesDe = (cat: string, n: number): EquipeEngagee[] =>
  Array.from({ length: n }, (_, i) => eq(`${cat}-${i}`, "x", cat, [`${cat}c${i}a`, `${cat}c${i}b`], [`${cat}p${i}a`, `${cat}p${i}b`]));
const regles2: ReglesConcours = { debut: "09:00", pistes: 2, pause: null, echauffementMin: 30, reposPoneyMin: 30, maxPassagesPoney: 3, departAuPlusTot: "06:00", installationMin: 60 };

test("découpage au rythme des pistes : 5 puis 3 lignes", () => {
  assert.deepEqual(taillesSelonMotif(13, [5, 3]), [5, 3, 5]);
  assert.deepEqual(taillesSelonMotif(9, [5, 3]), [4, 3, 2], "la dernière manche ne reste pas seule");
  assert.deepEqual(taillesSelonMotif(4, [5, 3]), [4]);
});

test("lignes par piste : une manche ne va que sur une piste assez large", () => {
  const cats: CategorieConcours[] = [{ id: "b", nom: "Benjamins", couloirs: 5, dureeMin: 45, passagesParEquipe: 1 }];
  const eqs = equipesDe("b", 13);
  const h = genererHoraires({ clubs: seul, categories: cats, equipes: eqs, regles: { ...regles2, lignesParPiste: [5, 3] }, essais: 60 });
  assert.equal(h.alertes.filter((a) => a.niveau === "bloquant").length, 0);
  for (const m of h.manches) if (m.piste === 2) assert.ok(m.equipeIds.length <= 3, `piste 2 : ${m.equipeIds.length} équipes`);
  assert.ok(h.manches.some((m) => m.piste === 2), "la petite piste sert (manches de 3)");
  assert.equal(h.manches.reduce((n, m) => n + m.equipeIds.length, 0), 13);
  // Retouche : une manche de 4 posée sur la piste à 3 lignes est refusée.
  const grosse = h.manches.find((m) => m.equipeIds.length > 3)!;
  const al = verifierHoraires({ manches: h.manches.map((m) => (m === grosse ? { ...m, piste: 2, debut: "20:00", fin: "20:45" } : m)) }, eqs, seul, { ...regles2, lignesParPiste: [5, 3] });
  assert.ok(al.some((a) => /Piste 2 : manche de 20:00 à \d équipes pour 3 lignes/.test(a.message)));
});

test("tailles des pistes : les plus jeunes sur la petite, les grands sur la grande", () => {
  assert.deepEqual(rangsPistes([2400, 1200], 2), [1, 0]);
  assert.equal(rangsPistes([1000, 1000], 2), null, "pistes égales : pas de préférence");
  const cats: CategorieConcours[] = [
    { id: "poussins", nom: "Poussins", couloirs: 4, dureeMin: 45, passagesParEquipe: 1, maturite: 0.15 },
    { id: "juniors", nom: "Juniors", couloirs: 4, dureeMin: 45, passagesParEquipe: 1, maturite: 0.8 },
  ];
  const eqs = [...equipesDe("poussins", 8), ...equipesDe("juniors", 8)];
  const h = genererHoraires({ clubs: seul, categories: cats, equipes: eqs, regles: { ...regles2, taillesPistes: [2400, 1200] }, essais: 60 });
  const piste = (cat: string) => h.manches.filter((m) => m.categorieId === cat).map((m) => m.piste);
  assert.deepEqual(piste("poussins"), [2, 2], "poussins sur la petite piste (2)");
  assert.deepEqual(piste("juniors"), [1, 1], "juniors sur la grande piste (1)");
  // Sans tailles : la journée est la même, sans préférence de piste.
  const sans = genererHoraires({ clubs: seul, categories: cats, equipes: eqs, regles: regles2, essais: 60 });
  assert.equal(sans.fin, h.fin, "la préférence n'allonge pas la journée ici");
});

test("pistes du concours : lignes et tailles (surface, sinon lignes)", () => {
  const c = { pistes: 2, lignes: 5, lignesParPiste: [5, 3] };
  assert.deepEqual(lignesDesPistes(c), [5, 3]);
  assert.deepEqual(lignesDesPistes({ pistes: 3, lignes: 4 }), [4, 4, 4]);
  assert.deepEqual(taillesDesPistes(c), [5, 3], "sans dimensions : les lignes");
  assert.deepEqual(taillesDesPistes({ ...c, dimensionsPistes: [{ longueur: 60, largeur: 40 }, { longueur: 40, largeur: 30 }] }), [2400, 1200]);
  assert.deepEqual(taillesDesPistes({ ...c, dimensionsPistes: [{ longueur: 60, largeur: 40 }, {}] }), [5, 3], "dimensions incomplètes : les lignes");
  const e = entreeMoteur({ ...concoursParDefaut({ id: "x", nom: "X", date: "2027-01-17", clubHoteId: "agon" }), pistes: 2, lignesParPiste: [5, 3] }, [], []);
  assert.deepEqual(e.regles.lignesParPiste, [5, 3]);
  assert.equal(e.categories.find((k) => k.id === "poussins")!.couloirs, 5, "manches à la taille de la plus large");
  assert.ok(e.categories.find((k) => k.id === "poussins")!.maturite! < e.categories.find((k) => k.id === "juniors")!.maturite!);
});

test("homonymes : même prénom avec deux années, prénoms seuls", () => {
  const eng = (cav: { nom: string; naissance?: number | null }[][]): Engagement => ({ clubId: "agon", equipes: cav.map((c, i) => ({ id: `q${i}`, epreuveId: "benjamins", nom: `E${i}`, cavaliers: c, poneys: [] })) });
  const deux = alertesHomonymes(eng([[{ nom: "Léa", naissance: 2014 }], [{ nom: "lea", naissance: 2016 }]]));
  assert.ok(deux.some((a) => a.niveau === "bloquant" && /né\(e\) en 2014 et en 2016/.test(a.message)));
  assert.ok(deux.some((a) => a.niveau === "attention" && /Prénom seul pour Léa/.test(a.message)));
  assert.deepEqual(alertesHomonymes(eng([[{ nom: "Léa Martin", naissance: 2014 }], [{ nom: "Léa Durand", naissance: 2016 }]])), [], "noms complets : rien à dire");
  assert.deepEqual(alertesHomonymes(eng([[{ nom: "Léa Martin", naissance: 2014 }], [{ nom: "Léa Martin", naissance: null }]])), [], "même personne, année manquante une fois : rien");
  const beaucoup = alertesHomonymes(eng([[{ nom: "A" }, { nom: "B" }, { nom: "C" }, { nom: "D" }, { nom: "E" }]]));
  assert.ok(/A, B, C, D…/.test(beaucoup[0].message));
});

console.log(`✅ ${n} tests passés`);

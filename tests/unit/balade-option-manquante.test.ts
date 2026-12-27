/**
 * tests/unit/balade-option-manquante.test.ts — balade trop peu remplie sans option « petit comité ».
 *   npx tsx tests/unit/balade-option-manquante.test.ts
 */
import assert from "node:assert/strict";
import { baladesSansOption } from "../../src/lib/balade-option-manquante";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}

const J = "2026-12-27"; // dimanche
const inscrit = (nom: string, extra: any = {}) => ({ childId: nom, childName: nom, familyId: `f-${nom}`, familyName: nom, ...extra });
const balade = (date: string, enrolled: any[], extra: any = {}) =>
  ({ id: `b-${date}`, activityType: "balade", activityId: "sur-demande", activityTitle: "Promenade niveau sur demande — Confirmés", date, startTime: "14:00", endTime: "16:00", enrolled, ...extra });
const sansMinimum = [{ id: "sur-demande", title: "Promenade niveau sur demande" }];
const avecMinimum = [{ id: "sur-demande", title: "Promenade niveau sur demande", minParticipants: 3, supplementPetitGroupe: 15 }];
const analyse = (creneaux: any[], activites: any[], actif = true) => baladesSansOption({ aujourdhui: J, creneaux, activites, actif });

test("le cas du 28/12 : une cavalière, activité sans minimum → signalée, avec la raison", () => {
  const [cas, ...reste] = analyse([balade("2026-12-28", [inscrit("BLONDEAU")])], sansMinimum);
  assert.equal(reste.length, 0);
  assert.equal(cas.raison, "sans-minimum");
  assert.equal(cas.ligne, "Promenade niveau sur demande — Confirmés — 28/12 14:00 : 1 cavalier (BLONDEAU), et aucun « Participants minimum » réglé sur l'activité « Promenade niveau sur demande » : l'option petit comité ne partira pas");
});

test("sans minimum : vu dès trois jours avant, plus au-delà ; trois cavaliers ne sont plus « peu »", () => {
  assert.equal(analyse([balade("2026-12-30", [inscrit("A")])], sansMinimum).length, 1);
  assert.equal(analyse([balade("2026-12-31", [inscrit("A")])], sansMinimum).length, 0, "dans quatre jours");
  assert.equal(analyse([balade("2026-12-26", [inscrit("A")])], sansMinimum).length, 0, "hier");
  assert.equal(analyse([balade("2026-12-28", [inscrit("A"), inscrit("B")])], sansMinimum).length, 1, "deux cavaliers");
  assert.equal(analyse([balade("2026-12-28", [inscrit("A"), inscrit("B"), inscrit("C")])], sansMinimum).length, 0);
});

test("activité introuvable au catalogue : signalée comme sans minimum", () => {
  const [cas] = analyse([balade("2026-12-28", [inscrit("A")], { activityId: "disparue" })], sansMinimum);
  assert.match(cas.ligne, /son activité \(introuvable au catalogue\)/);
});

test("minimum réglé, sous le seuil : rien tant que l'envoi du soir n'a pas eu son tour", () => {
  assert.equal(analyse([balade("2026-12-29", [inscrit("A"), inscrit("B")])], avecMinimum).length, 0, "après-demain : l'envoi part ce soir");
  assert.equal(analyse([balade("2026-12-30", [inscrit("A")])], avecMinimum).length, 0);
});

test("minimum réglé, balade de demain ou d'aujourd'hui sans envoi : « jamais envoyée », avec la date où il devait partir", () => {
  const [cas] = analyse([balade("2026-12-28", [inscrit("A"), inscrit("B")])], avecMinimum);
  assert.equal(cas.raison, "non-envoyee");
  assert.equal(cas.ligne, "Promenade niveau sur demande — Confirmés — 28/12 14:00 : 2/3 inscrits (A, B), option petit comité jamais envoyée (elle devait partir le 26/12 au soir) : appeler la famille");
  assert.equal(analyse([balade("2026-12-27", [inscrit("A")])], avecMinimum)[0].raison, "non-envoyee", "aujourd'hui");
});

test("option déjà proposée, minimum atteint, privatisation, balade close ou vide : rien", () => {
  assert.equal(analyse([balade("2026-12-28", [inscrit("A")], { petitGroupePropose: { at: "2026-12-26T20:00:00Z" } })], avecMinimum).length, 0);
  assert.equal(analyse([balade("2026-12-28", [inscrit("A"), inscrit("B"), inscrit("C")])], avecMinimum).length, 0);
  assert.equal(analyse([balade("2026-12-28", [inscrit("A")], { tarifForfaitaire: true })], sansMinimum).length, 0);
  assert.equal(analyse([balade("2026-12-28", [inscrit("A")], { status: "closed" })], sansMinimum).length, 0);
  assert.equal(analyse([balade("2026-12-28", [])], sansMinimum).length, 0);
  assert.equal(analyse([balade("2026-12-28", [inscrit("A", { pending: true })])], sansMinimum).length, 0, "place seulement tenue");
  assert.equal(analyse([{ ...balade("2026-12-28", [inscrit("A")]), activityType: "cours" }], sansMinimum).length, 0);
});

test("option éteinte dans Paramètres : dit pour chaque balade sous le seuil des trois jours", () => {
  const cas = analyse([balade("2026-12-29", [inscrit("A")]), balade("2026-12-28", [inscrit("B")])], avecMinimum, false);
  assert.deepEqual(cas.map((c) => `${c.date} ${c.raison}`), ["2026-12-28 option-eteinte", "2026-12-29 option-eteinte"]);
});

test("plein été (11 juillet → 31 août) : l'option ne s'applique pas, rien n'est signalé", () => {
  const cas = baladesSansOption({ aujourdhui: "2026-07-20", creneaux: [balade("2026-07-21", [inscrit("A")])], activites: sansMinimum, actif: true });
  assert.equal(cas.length, 0);
});

if (process.exitCode) { console.error("❌ échec"); } else console.log(`✅ ${passes} tests passés`);

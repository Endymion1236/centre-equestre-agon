/**
 * tests/unit/forfaits-semaine-manquante.test.ts — remettre les forfaits sur une semaine ajoutée après coup.
 *   npx tsx tests/unit/forfaits-semaine-manquante.test.ts
 */
import assert from "node:assert/strict";
import { lundiDe, memeCours, planRemiseForfaits, resumePlan, semainesEntre, type CreneauSemaine, type ForfaitSemaine } from "../../src/lib/forfaits-semaine-manquante";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}

const forfait = (childId: string, extra: any = {}) =>
  ({ childId, childName: childId.toUpperCase(), familyId: `fam-${childId}`, familyName: `Famille ${childId}`, paymentSource: "forfait", ...extra });
const cours = (id: string, date: string, enrolled: any[] = [], extra: any = {}): CreneauSemaine =>
  ({ id, date, startTime: "17:00", endTime: "18:00", activityId: "galop2", activityTitle: "Galop 2", activityType: "cours", maxPlaces: 8, enrolled, ...extra });

// Mercredi 6 janvier 2027 = semaine ISO 1 (impaire) ; 13/01 = S2 ; 20/01 = S3.
const cible = cours("c-0106", "2027-01-06");
const s2 = (inscrits: any[]) => cours("c-0113", "2027-01-13", inscrits);
const s3 = (inscrits: any[]) => cours("c-0120", "2027-01-20", inscrits);

test("lundi de la semaine : mercredi, lundi et dimanche", () => {
  assert.equal(lundiDe("2027-01-06"), "2027-01-04");
  assert.equal(lundiDe("2027-01-04"), "2027-01-04");
  assert.equal(lundiDe("2027-01-10"), "2027-01-04");
});

test("écart en semaines : du 14 décembre à la rentrée du 4 janvier, par-dessus les vacances et l'année", () => {
  assert.equal(semainesEntre("2026-12-14", "2027-01-04"), 3);
  assert.equal(semainesEntre("2026-12-16", "2027-01-09"), 3, "n'importe quel jour des deux semaines");
  assert.equal(semainesEntre("2027-01-11", "2027-01-04"), -1, "vers la semaine d'avant");
  assert.equal(semainesEntre("2027-01-04", "2027-01-10"), 0, "même semaine");
  assert.equal(semainesEntre("2027-03-22", "2027-03-29"), 1, "changement d'heure");
});

test("même cours : même jour, heure et activité ; titre aux accents près si l'identifiant manque", () => {
  assert.equal(memeCours(cible, s2([])), true);
  assert.equal(memeCours(cible, cours("x", "2027-01-14")), false, "le jeudi");
  assert.equal(memeCours(cible, cours("x", "2027-01-13", [], { startTime: "18:00" })), false, "autre heure");
  assert.equal(memeCours({ ...cible, activityId: undefined, activityTitle: "Débutants  ados" }, cours("x", "2027-01-13", [], { activityId: undefined, activityTitle: "debutants ados" })), true);
});

test("les cavaliers au forfait des semaines suivantes sont remis, sans rien d'autre que la place", () => {
  const [plan] = planRemiseForfaits({ cible: [cible], reference: [s2([forfait("lea"), forfait("tom")]), s3([forfait("lea"), forfait("tom")])], forfaits: [] });
  assert.deepEqual(plan.aInscrire.map((e) => e.childId), ["lea", "tom"]);
  assert.deepEqual(plan.aInscrire[0], { childId: "lea", childName: "LEA", familyId: "fam-lea", familyName: "Famille lea", paymentSource: "forfait" });
  assert.deepEqual(plan.referenceDates, ["2027-01-13", "2027-01-20"]);
});

test("une séance à l'unité ou sur carte n'est pas recopiée, une pré-inscription non plus", () => {
  const [plan] = planRemiseForfaits({
    cible: [cible],
    reference: [s2([forfait("lea"), forfait("zoe", { paymentSource: "card" }), { childId: "max", childName: "MAX" }, forfait("ana", { preinscription: true })])],
    forfaits: [],
  });
  assert.deepEqual(plan.aInscrire.map((e) => e.childId), ["lea"]);
});

test("ancienne inscription sans marqueur : reconnue par sa fiche forfait active", () => {
  const fiches: ForfaitSemaine[] = [{ id: "f-max", childId: "max", status: "active", activityTitle: "Galop 2", startTime: "17:00" }];
  const [plan] = planRemiseForfaits({ cible: [cible], reference: [s2([{ childId: "max", childName: "MAX", familyId: "fam-max", familyName: "F" }])], forfaits: fiches });
  assert.deepEqual(plan.aInscrire.map((e) => `${e.childId}:${e.forfaitId}`), ["max:f-max"]);
});

test("déjà inscrit sur le cours visé : pas de doublon", () => {
  const [plan] = planRemiseForfaits({ cible: [cours("c-0106", "2027-01-06", [forfait("lea")])], reference: [s2([forfait("lea"), forfait("tom")])], forfaits: [] });
  assert.deepEqual(plan.aInscrire.map((e) => e.childId), ["tom"]);
  assert.equal(plan.dejaInscrits, 1);
});

test("quinzaine marquée sur l'inscription : remis seulement sur sa parité", () => {
  const paires = forfait("lea", { rythme: "quinzaine", semainePaire: true });
  const impaires = forfait("tom", { rythme: "quinzaine", semainePaire: false });
  const [plan] = planRemiseForfaits({ cible: [cible], reference: [s2([paires]), s3([impaires])], forfaits: [] });
  assert.deepEqual(plan.aInscrire.map((e) => e.childId), ["tom"], "S1 est impaire");
  assert.deepEqual({ rythme: plan.aInscrire[0].rythme, semainePaire: plan.aInscrire[0].semainePaire }, { rythme: "quinzaine", semainePaire: false });
  assert.match(plan.ecartes[0].raison, /une semaine sur deux/);
});

test("quinzaine connue de la seule fiche forfait (inscription sans rythme)", () => {
  const fiches: ForfaitSemaine[] = [{ id: "f-lea", childId: "lea", status: "actif", activityTitle: "Galop 2", startTime: "17:00", rythme: "quinzaine", semainePaire: true }];
  const [plan] = planRemiseForfaits({ cible: [cible], reference: [s2([forfait("lea")]), s3([])], forfaits: fiches });
  assert.deepEqual(plan.aInscrire, []);
  assert.equal(plan.ecartes.length, 1);
});

test("quinzaine sans aucune trace : déduite de la présence une semaine sur deux", () => {
  const [plan] = planRemiseForfaits({ cible: [cible], reference: [s2([forfait("lea"), forfait("tom")]), s3([forfait("tom")])], forfaits: [] });
  assert.deepEqual(plan.aInscrire.map((e) => e.childId), ["tom"], "Léa n'est là que les semaines paires");
});

test("une seule semaine de référence : on ne déduit pas de quinzaine, le cavalier est attendu", () => {
  const [plan] = planRemiseForfaits({ cible: [cible], reference: [s2([forfait("lea")])], forfaits: [] });
  assert.deepEqual(plan.aInscrire.map((e) => e.childId), ["lea"]);
});

test("forfait arrêté et arrêt médical : écartés, avec la raison", () => {
  const fiches: ForfaitSemaine[] = [
    { id: "f-lea", childId: "lea", status: "cancelled", activityTitle: "Galop 2", startTime: "17:00" },
    { id: "f-tom", childId: "tom", status: "actif", activityTitle: "Galop 2", startTime: "17:00", arretMedical: { debut: "2026-12-15", fin: "2027-01-08" } },
  ];
  const [plan] = planRemiseForfaits({ cible: [cible], reference: [s2([forfait("lea", { forfaitId: "f-lea" }), forfait("tom")])], forfaits: fiches });
  assert.deepEqual(plan.aInscrire, []);
  assert.deepEqual(plan.ecartes.map((e) => e.raison), ["forfait arrêté", "arrêt médical du 2026-12-15 au 2027-01-08"]);
});

test("cavalier déjà pris à la même heure cette semaine-là (stage) : écarté", () => {
  const stage = cours("st", "2027-01-06", [{ childId: "lea", childName: "LEA" }], { activityType: "stage", activityId: "stage", activityTitle: "Stage galop", startTime: "16:00", endTime: "18:00" });
  const plans = planRemiseForfaits({ cible: [cible, stage], semaine: [cible, stage], reference: [s2([forfait("lea"), forfait("tom")])], forfaits: [] });
  assert.equal(plans.length, 1, "le stage n'est pas un cours à remplir");
  assert.deepEqual(plans[0].aInscrire.map((e) => e.childId), ["tom"]);
  assert.match(plans[0].ecartes[0].raison, /même heure : « Stage galop »/);
});

test("deux cours à la même heure : un cavalier n'est posé que sur le premier", () => {
  const autre = cours("autre", "2027-01-06", [], { activityId: "voltige", activityTitle: "Voltige" });
  const refAutre = cours("autre-13", "2027-01-13", [forfait("lea")], { activityId: "voltige", activityTitle: "Voltige" });
  const plans = planRemiseForfaits({ cible: [cible, autre], reference: [s2([forfait("lea")]), refAutre], forfaits: [] });
  assert.deepEqual(plans.map((p) => p.aInscrire.length), [1, 0]);
});

test("cours complet : les cavaliers au-delà de la capacité sont écartés", () => {
  const petit = cours("c-0106", "2027-01-06", [], { maxPlaces: 1 });
  const [plan] = planRemiseForfaits({ cible: [petit], reference: [s2([forfait("lea"), forfait("tom")])], forfaits: [] });
  assert.deepEqual(plan.aInscrire.map((e) => e.childId), ["lea"]);
  assert.match(plan.ecartes[0].raison, /complet \(1 places\)/);
});

test("pas de cours identique ensuite, cours clôturé ou annulé : rien n'est posé", () => {
  const plans = planRemiseForfaits({
    cible: [cible, cours("clos", "2027-01-07", [], { status: "closed" }), cours("annule", "2027-01-08", [], { annule: true })],
    reference: [cours("trop-tard", "2027-03-03", [forfait("lea")]), cours("avant", "2026-12-16", [forfait("tom")])],
    forfaits: [],
  });
  assert.equal(plans.length, 1);
  assert.equal(plans[0].sansReference, true);
  assert.deepEqual(plans[0].aInscrire, []);
});

test("résumé : cours, inscriptions, cavaliers distincts", () => {
  const jeudi = cours("j-0107", "2027-01-07", [], { activityId: "galop4", activityTitle: "Galop 4" });
  const refJeudi = cours("j-0114", "2027-01-14", [forfait("lea")], { activityId: "galop4", activityTitle: "Galop 4" });
  const plans = planRemiseForfaits({ cible: [cible, jeudi], reference: [s2([forfait("lea"), forfait("tom")]), refJeudi], forfaits: [] });
  assert.deepEqual(resumePlan(plans), { cours: 2, inscriptions: 3, cavaliers: 2, ecartes: 0, sansReference: 0 });
});

if (process.exitCode) { console.error("❌ échec"); } else console.log(`✅ ${passes} tests passés`);

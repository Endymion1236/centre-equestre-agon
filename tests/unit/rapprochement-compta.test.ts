import assert from "node:assert/strict";
import {
  analyserPeriodeCsv,
  apparierRemiseCarte,
  candidatsRemiseCarte,
  cleLigneBancaire,
  estEncaissementCarte,
  encaissementEnDetail,
  estDansFenetreBancaire,
  fusionnerLignesBancaires,
  memeOperationBancaire,
  marqueRapprocheOrpheline,
  parserCsvBancaire,
  parserDateBancaire,
  parserDetailCa,
  periodePrecedente,
  trouverSousEnsembleMontant,
} from "../../src/app/admin/comptabilite/rapprochement-utils";

let passes = 0;
function test(nom: string, fn: () => void) {
  try {
    fn();
    passes++;
    console.log(`  ✅ ${nom}`);
  } catch (e: any) {
    console.error(`  ❌ ${nom}\n     ${e.message}`);
    process.exitCode = 1;
  }
}

console.log("\n── Période du relevé ──");

test("une période normale ne déclenche aucune alerte", () => {
  const resultat = analyserPeriodeCsv(
    "Liste des operations du compte entre le 01/08/2026 et le 31/08/2026",
    new Date("2026-09-01T12:00:00"),
  );
  assert.equal(resultat?.nbJours, 31);
  assert.deepEqual(resultat?.alertes, []);
});

test("une période courte, ancienne ou inversée est signalée", () => {
  const courte = analyserPeriodeCsv(
    "entre le 01/06/2026 et le 02/06/2026",
    new Date("2026-09-01T12:00:00"),
  );
  assert.ok(courte?.alertes.some((alerte) => alerte.includes("tres courte")));
  assert.ok(courte?.alertes.some((alerte) => alerte.includes("Derniere operation")));

  const inversee = analyserPeriodeCsv(
    "entre le 03/08/2026 et le 01/08/2026",
    new Date("2026-08-04T12:00:00"),
  );
  assert.ok(inversee?.alertes.some((alerte) => alerte.includes("invalide")));
});

console.log("\n── CSV bancaire ──");

test("un export Crédit Agricole garde les crédits et ignore les débits", () => {
  const csv = [
    "Liste des operations du compte",
    "Date;Libellé;Débit euros;Crédit euros",
    '01/08/2026;"REMISE CARTE\nTPE AGON";;1 234,56',
    '02/08/2026;"FRAIS BANCAIRES";12,50;',
  ].join("\n");

  assert.deepEqual(parserCsvBancaire(csv), [{
    date: "01/08/2026",
    label: "REMISE CARTE TPE AGON",
    amount: 1234.56,
    matched: false,
    matchType: "",
    matchDetail: "",
  }]);
});

test("le format simple accepte montant positif et dernière ligne sans saut final", () => {
  const csv = [
    "Date;Label;Montant",
    "2026-08-03;Virement famille;57,00",
    "04-08-2026;Débit test;-20,00",
  ].join("\n");
  const lignes = parserCsvBancaire(csv);
  assert.equal(lignes.length, 1);
  assert.equal(lignes[0].amount, 57);
});

console.log("\n── Dates et conservation des pointages ──");

test("les trois formats de date bancaire sont acceptés", () => {
  assert.equal(parserDateBancaire("3/8/2026")?.toISOString().slice(0, 10), "2026-08-03");
  assert.equal(parserDateBancaire("2026-08-03")?.toISOString().slice(0, 10), "2026-08-03");
  assert.equal(parserDateBancaire("03-08-2026")?.toISOString().slice(0, 10), "2026-08-03");
  assert.equal(parserDateBancaire("03.08.2026"), null);
});

test("la clé bancaire stabilise le montant aux centimes", () => {
  assert.equal(
    cleLigneBancaire({ date: "01/08/2026", label: "REMISE", amount: 57 }),
    "01/08/2026|REMISE|57.00",
  );
});

console.log("\n── Détail des remises CB ──");

test("les heures ancrent les montants sans avaler les secondes", () => {
  assert.deepEqual(
    parserDetailCa("13:59:09 175,00 EUR\n10:00145,50 EUR"),
    [175, 145.5],
  );
});

test("le fallback ignore le total récapitulatif", () => {
  assert.deepEqual(
    parserDetailCa("Transaction 95,00 EUR\nTOTAL 190,00 EUR\nTransaction 1 250,25 €"),
    [95, 1250.25],
  );
});

console.log("\n── Helpers de rapprochement ──");

test("janvier remonte correctement à décembre de l'année précédente", () => {
  assert.equal(periodePrecedente("2026-01"), "2025-12");
  assert.equal(periodePrecedente("2026-08"), "2026-07");
});

test("la fenêtre bancaire accepte les trois jours de bord et refuse le quatrième", () => {
  const banque = new Date("2026-08-10T12:00:00Z");
  const encaissement = (jour: number) => ({ date: { seconds: Date.UTC(2026, 7, jour, 12) / 1000 } });
  assert.equal(estDansFenetreBancaire(encaissement(7), banque), true);
  assert.equal(estDansFenetreBancaire(encaissement(6), banque), false);
  assert.equal(estDansFenetreBancaire({}, banque), false);
  assert.equal(estDansFenetreBancaire({}, null), true);
});

test("le détail d'encaissement normalise les champs affichés", () => {
  assert.deepEqual(
    encaissementEnDetail({
      familyName: "Martin",
      montant: 57,
      date: { seconds: Date.UTC(2026, 7, 3, 12) / 1000 },
      activityTitle: "Balade",
      mode: "cheque",
    }),
    {
      familyName: "Martin",
      montant: 57,
      date: "03/08/2026",
      activityTitle: "Balade",
      mode: "cheque",
    },
  );
});

test("la recherche de sous-ensemble retrouve une combinaison exacte", () => {
  const encaissements = [
    { id: "a", montant: 57 },
    { id: "b", montant: 35 },
    { id: "c", montant: 20 },
  ];
  assert.deepEqual(
    trouverSousEnsembleMontant(encaissements, 5500)?.map((ligne) => ligne.id),
    ["b", "c"],
  );
});

test("la recherche tolère deux centimes mais refuse les cibles impossibles", () => {
  assert.equal(trouverSousEnsembleMontant([{ montant: 10 }], 1002)?.length, 1);
  assert.equal(trouverSousEnsembleMontant([{ montant: 10 }], 1003), null);
  assert.equal(trouverSousEnsembleMontant([{ montant: 10 }], 0), null);
});

test("les lots supérieurs à vingt-cinq lignes ne lancent pas la recherche", () => {
  const lot = Array.from({ length: 26 }, () => ({ montant: 1 }));
  assert.equal(trouverSousEnsembleMontant(lot, 100), null);
});

console.log("\n── Encaissements candidats à une remise carte ──");

test("le paiement en ligne compte, pas seulement le terminal", () => {
  // CAWL, c'est Crédit Agricole Worldline : ses transactions arrivent sur le
  // compte du club dans une « Remise carte » ordinaire (remise du 20/09/2026,
  // 150 € = 60 € + 90 €, tous deux encaissés en CB en ligne).
  assert.equal(estEncaissementCarte("cb_terminal"), true);
  assert.equal(estEncaissementCarte("cb_online"), true);
  assert.equal(estEncaissementCarte("cb_cawl"), true);
});

test("l'ancien code « cb » des bons cadeaux en ligne compte aussi", () => {
  // Les ventes de bons cadeaux écrivaient « cb » tout court. Ces écritures
  // sont au journal, donc inaltérables : elles doivent se rapprocher telles
  // quelles, sinon la vente reste éternellement « à remettre »
  // (125 € du 06/09/2026).
  assert.equal(estEncaissementCarte("cb"), true);
  const resultat = apparierRemiseCarte([125], [{ id: "bon", montant: 125, mode: "cb" }]);
  assert.equal(resultat.canal, "en-ligne");
  assert.equal(resultat.trouves.length, 1);
});

test("les autres moyens de paiement restent hors remise carte", () => {
  for (const mode of ["cheque", "especes", "virement", "avoir", "prelevement_sepa", "", null, undefined]) {
    assert.equal(estEncaissementCarte(mode), false, String(mode));
  }
});

test("le vivier garde les cartes dans leur ordre et écarte les autres modes", () => {
  const pool = candidatsRemiseCarte([
    { id: "enLigne", mode: "cb_online" },
    { id: "cheque", mode: "cheque" },
    { id: "terminal", mode: "cb_terminal" },
  ]);
  assert.deepEqual(pool.map((e) => e.id), ["enLigne", "terminal"], "le chèque est écarté");
});

console.log("\n── Appariement d'une remise carte ──");

test("une remise d'e-commerce se lit dans les paiements en ligne", () => {
  // Remise du 20/09/2026 : 150 € = 60 € (VASAK) + 90 € (HEKIMIAN), tous deux
  // encaissés en ligne. Les tickets du terminal du même jour ne doivent pas
  // être consommés à leur place.
  const resultat = apparierRemiseCarte([60, 90], [
    { id: "t1", montant: 60, mode: "cb_terminal" },
    { id: "e1", montant: 60, mode: "cb_online" },
    { id: "e2", montant: 90, mode: "cb_cawl" },
  ]);
  assert.equal(resultat.canal, "en-ligne");
  assert.deepEqual(resultat.trouves.map((t) => t.encaissement.id), ["e1", "e2"]);
  assert.deepEqual(resultat.manquants, []);
});

test("une remise du terminal reste servie par le terminal", () => {
  const resultat = apparierRemiseCarte([60], [
    { id: "e1", montant: 60, mode: "cb_online" },
    { id: "t1", montant: 60, mode: "cb_terminal" },
  ]);
  assert.equal(resultat.canal, "terminal");
  assert.deepEqual(resultat.trouves.map((t) => t.encaissement.id), ["t1"]);
});

test("un même montant n'est jamais servi deux fois", () => {
  const resultat = apparierRemiseCarte([50, 50], [
    { id: "a", montant: 50, mode: "cb_terminal" },
  ]);
  assert.equal(resultat.trouves.length, 1);
  assert.deepEqual(resultat.manquants, [50]);
});

test("quand aucun canal n'explique tout, on mélange plutôt que de rendre zéro", () => {
  const resultat = apparierRemiseCarte([40, 70], [
    { id: "t", montant: 40, mode: "cb_terminal" },
    { id: "e", montant: 70, mode: "cb_online" },
  ]);
  assert.equal(resultat.canal, null, "aucun canal seul ne suffit");
  assert.deepEqual(resultat.trouves.map((t) => t.encaissement.id), ["t", "e"]);
  assert.deepEqual(resultat.manquants, []);
});

test("les chèques et espèces ne servent jamais une remise carte", () => {
  const resultat = apparierRemiseCarte([30], [
    { id: "c", montant: 30, mode: "cheque" },
    { id: "x", montant: 30, mode: "especes" },
  ]);
  assert.deepEqual(resultat.trouves, []);
  assert.deepEqual(resultat.manquants, [30]);
});

console.log("\n── Fusion des lignes bancaires ──");

const ligne = (date: string, label: string, amount: number, extra: any = {}) =>
  ({ date, label, amount, matched: false, matchType: "", matchDetail: "", ...extra });

test("un CSV de deux jours s'ajoute au mois, il ne le remplace pas", () => {
  // Cas vécu : vingt lignes déjà pointées, un CSV tiré sur les deux derniers
  // jours, et tout le mois qui disparaît de l'écran.
  const deja = [
    ligne("01/09/2026", "REMISE CHQ", 70, { matched: true, matchType: "Chèques" }),
    ligne("02/09/2026", "VIR DUPONT", 120, { matched: true, matchType: "Virement" }),
  ];
  const nouvelles = [ligne("22/09/2026", "REMISE CARTE", 150)];
  const fusion = fusionnerLignesBancaires(deja, nouvelles, "csv-import");
  assert.equal(fusion.length, 3);
  assert.equal(fusion.filter((l) => l.matched).length, 2, "les pointages d'avant sont intacts");
});

test("une ligne réimportée ne défait pas un pointage manuel", () => {
  const deja = [ligne("20/09/2026", "REMISE CARTE", 150, { matched: true, matchType: "Manuel", matchDetail: "Détail CA" })];
  const fusion = fusionnerLignesBancaires(deja, [ligne("20/09/2026", "REMISE CARTE", 150)], "csv-import");
  assert.equal(fusion.length, 1);
  assert.equal(fusion[0].matched, true);
  assert.equal(fusion[0].matchType, "Manuel");
});

test("un geste de Nicolas fait autorité, lui", () => {
  const deja = [ligne("20/09/2026", "REMISE CARTE", 150, { matched: true, matchType: "CB Terminal" })];
  const depointee = ligne("20/09/2026", "REMISE CARTE", 150);
  const fusion = fusionnerLignesBancaires(deja, [depointee], "user-update");
  assert.equal(fusion[0].matched, false, "le dé-pointage passe");
});

test("deux opérations du même jour et du même montant restent distinctes", () => {
  const fusion = fusionnerLignesBancaires(
    [ligne("20/09/2026", "REMISE CARTE 8067954", 57)],
    [ligne("20/09/2026", "REMISE CARTE 1535124", 57)],
    "csv-import",
  );
  assert.equal(fusion.length, 2, "le libellé les sépare");
});

test("un centime d'écart fait deux lignes, pas une", () => {
  const fusion = fusionnerLignesBancaires(
    [ligne("20/09/2026", "REMISE", 57)],
    [ligne("20/09/2026", "REMISE", 57.01)],
    "csv-import",
  );
  assert.equal(fusion.length, 2);
});

test("fusionner avec rien ne perd rien", () => {
  const deja = [ligne("01/09/2026", "REMISE CHQ", 70, { matched: true })];
  assert.equal(fusionnerLignesBancaires(deja, [], "csv-import").length, 1);
  assert.equal(fusionnerLignesBancaires([], deja, "csv-import").length, 1);
  assert.equal(fusionnerLignesBancaires([], [], "csv-import").length, 0);
});

test("remise carte : 307 € payés en une fois = carte 247 € + adhésion 60 € de la même famille, plus un « manquant »", () => {
  const jour = (h: number) => ({ seconds: Math.floor(Date.UTC(2026, 9, 3, h) / 1000) });
  const encs = [
    { id: "carte", familyId: "golliot", familyName: "GOLLIOT", montant: 247, mode: "cb_terminal", date: jour(9) },
    { id: "adh", familyId: "golliot", familyName: "GOLLIOT", montant: 60, mode: "cb_terminal", date: jour(9) },
    { id: "balade", familyId: "passage", familyName: "DE PASSAGE", montant: 15, mode: "cb_terminal", date: jour(10) },
  ];
  const r = apparierRemiseCarte([307, 15], encs);
  assert.deepEqual(r.manquants, []);
  assert.deepEqual(r.trouves.map(t => [t.encaissement.id, t.montant]), [["balade", 15], ["carte", 307], ["adh", 307]]);
  assert.equal(r.canal, "terminal");
});

test("règlement groupé marqué à l'encaissement : retrouvé même si la famille a d'autres écritures ce jour-là", () => {
  const d = { seconds: Math.floor(Date.UTC(2026, 9, 3, 9) / 1000) };
  const g = { id: "rg_1", total: 307, nbFactures: 2 };
  const encs = [
    { id: "a", familyId: "f", montant: 247, mode: "cb_terminal", date: d, reglementGroupe: g },
    { id: "b", familyId: "f", montant: 60, mode: "cb_terminal", date: d, reglementGroupe: g },
    { id: "c", familyId: "f", montant: 247, mode: "cb_terminal", date: d },
  ];
  const r = apparierRemiseCarte([307], encs);
  assert.deepEqual(r.trouves.map(t => t.encaissement.id).sort(), ["a", "b"]);
});

test("deux familles possibles pour la même somme : on ne devine pas, le montant reste à pointer", () => {
  const d = { seconds: Math.floor(Date.UTC(2026, 9, 3, 9) / 1000) };
  const encs = [
    { id: "a1", familyId: "a", montant: 100, mode: "cb_terminal", date: d }, { id: "a2", familyId: "a", montant: 50, mode: "cb_terminal", date: d },
    { id: "b1", familyId: "b", montant: 75, mode: "cb_terminal", date: d }, { id: "b2", familyId: "b", montant: 75, mode: "cb_terminal", date: d },
  ];
  assert.deepEqual(apparierRemiseCarte([150], encs).manquants, [150]);
});

test("relevé d'un mois passé importé plus tard : pas d'alerte s'il couvre le mois affiché (août importé en novembre 2026)", () => {
  const raw = "Liste des opérations du compte entre le 01/08/2026 et le 31/08/2026\n";
  const nov = new Date("2026-11-05T12:00:00");
  assert.deepEqual(analyserPeriodeCsv(raw, nov, "2026-08")?.alertes, []);
  assert.match(analyserPeriodeCsv(raw, nov, "2026-10")!.alertes.join(" "), /il y a 66 jours/);
  assert.match(analyserPeriodeCsv(raw, nov)!.alertes.join(" "), /il y a/);
});

test("CSV réimporté (12/2026) : une ligne écrite autrement ne dé-pointe plus l'ancienne", () => {
  const deja = [
    ligne("10/11/2026", "VIR INST DE MR LE VAN GEORGES HENDRICKS", 420, { matched: true, matchType: "Virement" }),
    ligne("08/11/2026", "Remise carte CARTE 1535134 001 738440 08/11", 21, { matched: true, matchType: "Manuel" }),
  ];
  const nouvelles = [
    ligne("10/11/2026", "Virement en votre faveur DE MR LE VAN GEORGES HENDRICKS", 420),
    ligne("09/11/2026", "Remise carte CARTE 1535134 001 738440 08/11", 21),
    ligne("12/11/2026", "Remise carte CARTE 1535134 001 999999 12/11", 21),
  ];
  const fusion = fusionnerLignesBancaires(deja, nouvelles, "csv-import");
  assert.equal(fusion.length, 3, "les deux réécritures sont absorbées, la vraie nouvelle remise reste");
  assert.equal(fusion.filter((l) => !l.matched).length, 1);
  assert.equal(fusion.find((l) => !l.matched)!.label.includes("999999"), true);
  // Un 2e import avait déjà laissé les doublons « à traiter » en base : réimporter les retire.
  const sale = [...deja, ...nouvelles.slice(0, 2)];
  assert.equal(fusionnerLignesBancaires(sale, nouvelles, "csv-import").length, 3);
});

test("deux vrais virements de la même famille, même montant, à deux jours : jamais fusionnés", () => {
  const deja = [ligne("03/11/2026", "VIREMENT GAGNARD EMILIE", 69.9, { matched: true })];
  const nouvelles = [ligne("03/11/2026", "VIREMENT GAGNARD EMILIE", 69.9), ligne("05/11/2026", "VIREMENT GAGNARD EMILIE", 69.9)];
  const fusion = fusionnerLignesBancaires(deja, nouvelles, "csv-import");
  assert.equal(fusion.length, 2);
  assert.equal(fusion.filter((l) => !l.matched).length, 1);
  assert.equal(memeOperationBancaire(ligne("01/11/2026", "REMISE CARTE CARTE 1535134 001 111111", 50), ligne("02/11/2026", "REMISE CARTE CARTE 1535134 001 222222", 50)), false, "deux remises du même terminal");
});

test("chèques-vacances d'octobre restés « rapprochés » après dé-pointage : reproposés en novembre", () => {
  const oct = Math.floor(new Date("2026-10-20T12:00:00").getTime() / 1000);
  const nov = Math.floor(new Date("2026-11-03T12:00:00").getTime() / 1000);
  const enc = { familyName: "DUPONT", montant: 150, date: { seconds: oct }, reconciledByBank: true };
  const detail = { familyName: "DUPONT", montant: 150, date: new Date(oct * 1000).toLocaleDateString("fr-FR") };
  assert.equal(marqueRapprocheOrpheline(enc, [], "2026-11"), true, "aucune ligne pointée ne la cite");
  assert.equal(marqueRapprocheOrpheline(enc, [{ matched: true, matchType: "Manuel", matchedEncs: [detail] }], "2026-11"), false, "toujours pointée");
  assert.equal(marqueRapprocheOrpheline({ ...enc, date: { seconds: nov } }, [], "2026-11"), false, "le mois affiché se resynchronise seul");
  assert.equal(marqueRapprocheOrpheline({ ...enc, reconciledByBank: false }, [], "2026-11"), false);
});

console.log(`\n✅ ${passes} tests passés\n`);

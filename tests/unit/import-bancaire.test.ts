import assert from "node:assert/strict";
import { test } from "node:test";
import { lireCsvDepenses, memoirePostes, rapprocherImportBancaire, verifierDecisionsImport, type SourceImport, type ExistanteImport, type LienImport, type DecisionsImport } from "../../src/lib/import-bancaire";
import { preparerSourceImport, apercuImport, ecrituresImport, idMouvementImport, idLienImport } from "../../src/lib/import-bancaire-ecritures";
import { doublonPossible } from "../../src/lib/doublons-depenses";
import { justifierCommissionsBancaires } from "../../src/lib/justification-paie";
import { posteCommissionCarte, POSTE_HORS_DEPENSES } from "../../src/lib/postes-depenses";
import { decisionCategorie } from "../../src/lib/tableau-depenses";

const csv = (rows = "01/09/2026;PRLV AGRIAL;125,34;\n02/09/2026;Com Carte;1,19;\n03/09/2026;CLIENT;;65,00") => preparerSourceImport({ format: "csv", compte: "51200000", nom: "mouvements-fictifs.csv", texte: "Date;Libellé;Débit;Crédit\n" + rows });
const pdf = (s: SourceImport): SourceImport => preparerSourceImport({ ...s, format: "pdf", nom: "releve-fictif.pdf", empreinte: "f".repeat(64), debut: "2026-09-01", fin: "2026-09-30", operations: s.operations.map((o, i) => ({ ...o, ref: `${"f".repeat(64)}:0:${i}` })) });
const existante = (s = csv(), index = 0): ExistanteImport => ({ id: "depense-preservee", collection: "depenses", source: "releve-bancaire", sourceOperation: s.operations[index].ref,
  origineBancaire: "csv", mois: "2026-09", dateOperation: s.operations[index].date, fournisseur: s.operations[index].libelle, montant: s.operations[index].centimes / 100, poste: "Aliments, litières, paille", compte: s.compte });
const unique = () => csv("01/09/2026;PRLV AGRIAL;125,34;");

test("CSV CA : préambule, accents, espaces de milliers ; seuls les débits, crédits comptés séparément", () => {
  const lu = lireCsvDepenses('\uFEFFListe des opérations du compte\r\n\r\nDate opération;Libellé;Débit euros;Crédit euros\r\n01/09/2026;"PRLV AGRIAL";"1\u202f234,50";\r\n02/09/2026;Encaissement;;25,50\r\n03/09/2026;Vide;0;0\r\nSolde final;;;');
  assert.equal(lu.operations.length, 1); assert.equal(lu.operations[0].centimes, 123450); assert.equal(lu.credits, 1); assert.equal(lu.creditsCentimes, 2550); assert.equal(lu.zeros, 1);
});
test("CSV montant signé, virgule séparatrice et libellé multilignes entre guillemets", () => {
  const lu = lireCsvDepenses('Date,Description,Montant\n2026-09-01,"CB FOURNISSEUR, matériel\nFACTURE ""12""",-30.15\n2026-09-02,CLIENT,48.00');
  assert.equal(lu.operations[0].libelle, 'CB FOURNISSEUR, matériel FACTURE "12"'); assert.equal(lu.operations[0].centimes, 3015); assert.equal(lu.creditsCentimes, 4800);
});
test("Date d’opération prioritaire sur date de valeur ; TSV pris en charge", () => {
  const lu = lireCsvDepenses("Date valeur\tDate d'opération\tLibellé\tMontant\n03/09/2026\t01/09/2026\tFOURNISSEUR\t-12,00");
  assert.equal(lu.operations[0].date, "2026-09-01");
});
test("Lignes illisibles : jamais d’import partiel silencieux", () => {
  for (const row of ["31/09/2026;A;1;", "01/09/2026;A;1,2x;", "01/09/2026;A;1;2", "01/09/2026;A;-10;", "01/09/2026;;10;", "01/09/2026;A;10", '01/09/2026;"A;10;']) {
    assert.throws(() => csv("01/09/2026;BON;10;\n" + row));
  }
  assert.throws(() => lireCsvDepenses("Date;Libellé;Montant;Devise\n01/09/2026;A;-10;USD"), /euros/);
  assert.throws(() => lireCsvDepenses("Date valeur;Libellé;Montant\n01/09/2026;A;-10"), /incomplètes/);
  assert.throws(() => csv("01/09/2026;CLIENT;;125"), /aucun débit/);
});
test("Un an et 2000 débits maximum ; aucun mois omis", () => {
  assert.throws(() => csv("01/01/2024;A;10;\n01/09/2026;B;10;"), /un an/);
  assert.throws(() => csv(Array.from({ length: 2001 }, (_, i) => `01/09/2026;Fournisseur ${i};10;`).join("\n")), /2 000/);
});
test("Compte explicitement choisi et PDF entier validé, dates et références vérifiées", () => {
  assert.throws(() => preparerSourceImport({ format: "csv", compte: "62710000", nom: "x", texte: "" }), /compte bancaire/);
  const p = pdf(unique());
  for (const patch of [{ debut: "2026-09-02" }, { operations: [{ ...p.operations[0], centimes: 12.345 }] }, { operations: [{ ...p.operations[0], ref: "faux:0:0" }] }, { operations: [p.operations[0], p.operations[0]] }])
    assert.throws(() => preparerSourceImport({ ...p, ...patch }));
});
test("Identité CSV stable malgré CRLF/BOM ; nouveau fichier distinct rapproché par opération", () => {
  const s = unique();
  const r = preparerSourceImport({ format: "csv", compte: s.compte, nom: "copie.csv", texte: "\uFEFFDate;Libellé;Débit;Crédit\r\n01/09/2026;PRLV AGRIAL;125,34;" });
  assert.equal(s.empreinte, r.empreinte); assert.equal(s.operations[0].ref, r.operations[0].ref);
  const autre = csv("01/09/2026;PRLV AGRIAL;125,34;\n20/09/2026;EDF;42;");
  // Même opération dans l'export du lendemain : même référence (24/11/2026), donc « déjà importée ».
  assert.equal(autre.operations[0].ref, s.operations[0].ref);
  const plan = rapprocherImportBancaire(autre, [existante(s)], {});
  assert.equal(plan.deja, 1); assert.equal(plan.nouveaux, 1);
  // Sans lien de provenance (ligne venue d'ailleurs), rapprochée par son contenu.
  const plan2 = rapprocherImportBancaire(autre, [{ ...existante(s), sourceOperation: "" }], {});
  assert.equal(plan2.rapproches, 1); assert.equal(plan2.nouveaux, 1);
});
test("CSV du lendemain : le choix « Lier à » de la veille est retrouvé, plus rien à refaire (24/11/2026)", () => {
  const veille = csv("16/11/2026;Prélèvement GROUPAMA CENTRE MANCHE FR66ZZZ412624;676,81;\n18/11/2026;EDF;42;");
  const lendemain = csv("16/11/2026;Prélèvement GROUPAMA CENTRE MANCHE FR66ZZZ412624;676,81;\n18/11/2026;EDF;42;\n20/11/2026;ORANGE;30;");
  const ref = veille.operations[0].ref;
  assert.equal(lendemain.operations[0].ref, ref);
  // Trace laissée par l'import de la veille (choix manuel « Lier à »).
  const pdfLigne: ExistanteImport = { id: "pdf-groupama", collection: "depenses", source: "releve-bancaire", sourceOperation: "abc:0:3", origineBancaire: "pdf", mois: "2026-11",
    dateOperation: "2026-11-16", fournisseur: "Prélèvement GROUPAMA CENTRE MANCHE - Groupama - P077476780", montant: 676.81, poste: "Assurances", compte: veille.compte };
  const liens: Record<string, LienImport> = { [ref]: { cible: "pdf-groupama", date: "2026-11-16", centimes: 67681, libelle: veille.operations[0].libelle } };
  const plan = rapprocherImportBancaire(lendemain, [pdfLigne], liens);
  const g = plan.lignes.find(l => l.operation.ref === ref)!;
  assert.equal(g.etat, "deja"); assert.equal(g.cible, "pdf-groupama");
  assert.ok(!plan.aEnregistrer.includes(ref));
});
test("CSV face à une ligne du relevé PDF au libellé découpé autrement : même jour, montant et mot commun → rapprochée", () => {
  const s = csv("15/11/2026;Remboursement de prêt 10003232830 15/11/26 CAPITAL - AUTRES BOVINS E.A.R.L.;147,36;");
  const pdfLigne: ExistanteImport = { id: "pret", collection: "mouvements-rapprochement", source: "releve-bancaire", sourceOperation: "abc:1:2", origineBancaire: "pdf", mois: "2026-11",
    dateOperation: "2026-11-15", fournisseur: "Remboursement de prêt 10003232830 15/11/26 CAPITAL", montant: 147.36, poste: "Emprunts", compte: s.compte };
  const plan = rapprocherImportBancaire(s, [pdfLigne], {});
  assert.equal(plan.lignes[0].etat, "rapproche"); assert.equal(plan.lignes[0].cible, "pret");
});
test("CSV : deux opérations identiques le même jour gardent deux références distinctes", () => {
  const s = csv("16/11/2026;CAFE;2,50;\n16/11/2026;CAFE;2,50;");
  assert.notEqual(s.operations[0].ref, s.operations[1].ref);
});
test("Reconnaissance PDF : même compte, date, fournisseur normalisé et montant", () => {
  const p = pdf(unique()); p.operations[0].libelle = "AGRIAL";
  const r = rapprocherImportBancaire(p, [existante()], {});
  assert.equal(r.rapproches, 1); assert.equal(r.nonRetrouves.length, 0); assert.equal(r.lignes[0].cible, "depense-preservee");
});
test("Écarts de date, montant et libellé présentés à l’administrateur ; aucun changement implicite", () => {
  for (const patch of [{ dateOperation: "2026-09-02" }, { dateOperation: "2026-09-24" }, { montant: 127 }, { fournisseur: "AUTRE FOURNISSEUR" }, { dateOperation: "" }, { compte: "Compte courant" }]) {
    const r = rapprocherImportBancaire(pdf(unique()), [{ ...existante(), ...patch }], {});
    assert.equal(r.ambigus, 1); assert.equal(r.nouveaux, 0);
    assert.throws(() => ecrituresImport(pdf(unique()), r, [], [pdf(unique()).operations[0].ref], "admin", "2026-09-30"), /vérifier/);
  }
});
test("Compte FFE compétition distinct du club ; banque confirmée prioritaire", () => {
  const p = { ...pdf(unique()), compte: "51740000" };
  assert.equal(rapprocherImportBancaire(p, [{ ...existante(), compte: "FFE club" }], {}).nouveaux, 1);
  assert.equal(rapprocherImportBancaire(p, [{ ...existante(), compte: "FFE club", compteBanqueConfirme: "51740000" }], {}).rapproches, 1);
});
test("Lien manuel de même montant : conserve identifiant, catégorie, TVA, justificatifs, note et imputation", () => {
  const p = pdf(unique()), ref = p.operations[0].ref;
  const e = { ...existante(), dateOperation: "2026-09-02", poste: "Autres dépenses", statutTVA: "sans-tva", note: "Note corrigée", pieceId: "piece-originale", compteComptableConfirme: "60630000" };
  const d: DecisionsImport = { [ref]: { mode: "lier", cible: e.id, poste: "Assurances" } };
  const a = apercuImport(p, [e], {}, d), before = JSON.stringify(e);
  const writes = ecrituresImport(p, a.plan, [e], [ref], "admin-test", "2026-09-30");
  const update = writes.find(w => w.mode === "update")!;
  assert.equal(update.id, e.id); assert.deepEqual(Object.keys(update.data).sort(), ["compteBanqueConfirme", "compteBanqueConfirmeLe", "compteBanqueConfirmePar", "dernierReleveBancaire"]);
  const after = { ...e, ...update.data };
  for (const k of ["poste", "statutTVA", "note", "pieceId", "compteComptableConfirme", "dateOperation", "montant", "sourceOperation"] as const) assert.equal(after[k], e[k]);
  assert.equal(JSON.stringify(e), before); assert.ok(writes.every(w => !w.collection.startsWith("justificatifs")));
});
test("Un montant différent ne peut pas être lié manuellement", () => {
  const p = pdf(unique()); const d: DecisionsImport = { [p.operations[0].ref]: { mode: "lier", cible: "depense-preservee" } };
  assert.equal(rapprocherImportBancaire(p, [{ ...existante(), montant: 120 }], {}, d).ambigus, 1);
});
test("Deux lignes identiques dans le même CSV : jamais fusionnées, choix distincts motivés", () => {
  const s = csv("01/09/2026;AGRIAL;125,34;\n01/09/2026;AGRIAL;125,34;");
  assert.equal(rapprocherImportBancaire(s, [], {}).ambigus, 2);
  const d = Object.fromEntries(s.operations.map(o => [o.ref, { mode: "nouveau" as const, motif: "Deux règlements distincts sur le fichier" }]));
  const plan = rapprocherImportBancaire(s, [], {}, d); assert.equal(plan.nouveaux, 2);
  const docs = ecrituresImport(s, plan, [], plan.aEnregistrer, "admin", "2026-09-30").filter(w => w.collection === "depenses");
  assert.equal(docs.length, 2); assert.notEqual(docs[0].id, docs[1].id);
  const a = { ...docs[0].data, id: docs[0].id } as unknown as ExistanteImport & { operationsDistinctesDe: string[] };
  const b = { ...docs[1].data, id: docs[1].id } as typeof a;
  assert.equal(doublonPossible(a, b), false);
  assert.equal(doublonPossible(a, { ...b, id: "troisieme-suspecte", operationsDistinctesDe: [] }), true);
});
test("Un paiement existant ne peut absorber deux lignes PDF", () => {
  const s = csv("01/09/2026;AGRIAL;125,34;\n01/09/2026;AGRIAL;125,34;"); const p = pdf(s), e = existante(s);
  const d = Object.fromEntries(p.operations.map(o => [o.ref, { mode: "lier" as const, cible: e.id }]));
  assert.equal(rapprocherImportBancaire(p, [e], {}, d).ambigus, 2);
});
test("Archives et exclusions conservées sur un import d’une autre source", () => {
  const p = pdf(unique());
  for (const patch of [{ archive: true }, { rapprochementExclu: true }]) {
    const e = { ...existante(), ...patch }, plan = rapprocherImportBancaire(p, [e], {});
    assert.equal(plan.lignes[0].etat, "archive");
    const writes = ecrituresImport(p, plan, [e], plan.aEnregistrer, "admin", "2026-09-30");
    assert.deepEqual(writes.map(w => w.collection), ["imports-bancaires-liens"]);
    assert.equal(rapprocherImportBancaire(p, [e], {}, { [p.operations[0].ref]: { mode: "nouveau", motif: "à recréer" } }).ambigus, 1);
  }
});
test("Provenance déjà liée : identifiant stable ; source changée ou cible supprimée signalée", () => {
  const p = pdf(unique()), o = p.operations[0], e = existante();
  const liens = { [o.ref]: { cible: e.id, date: o.date, centimes: o.centimes, libelle: o.libelle } };
  assert.equal(rapprocherImportBancaire(p, [e], liens).deja, 1);
  assert.equal(rapprocherImportBancaire(p, [], liens).ambigus, 1);
  assert.equal(rapprocherImportBancaire(p, [{ ...e, montant: 1 }], liens).ambigus, 1);
  // Libellé relu autrement, même place, jour et montant : la même ligne (relevé d'août 2026).
  assert.equal(rapprocherImportBancaire({ ...p, operations: [{ ...o, libelle: "lecture différente" }] }, [e], liens).deja, 1);
  // Lue à une autre date et sous un autre libellé : à vérifier.
  assert.equal(rapprocherImportBancaire({ ...p, operations: [{ ...o, date: "2026-09-20", libelle: "lecture différente" }] }, [e], liens).ambigus, 1);
  assert.equal(rapprocherImportBancaire(p, [{ ...e, rapprochementExclu: true }], liens).lignes[0].etat, "archive");
});
test("Ignorer nécessite un motif et reste enregistré sans création de dépense", () => {
  const s = unique(), ref = s.operations[0].ref;
  assert.equal(rapprocherImportBancaire(s, [], {}, { [ref]: { mode: "ignorer" } }).ambigus, 1);
  const plan = rapprocherImportBancaire(s, [], {}, { [ref]: { mode: "ignorer", motif: "Opération personnelle déjà suivie ailleurs" } });
  const writes = ecrituresImport(s, plan, [], [ref], "admin", "2026-09-30");
  assert.equal(writes.length, 1); assert.equal(writes[0].data.ignore, true);
  assert.equal(rapprocherImportBancaire(s, [], { [ref]: writes[0].data as unknown as LienImport }).deja, 1);
});
test("Écarts PDF : CSV absent, même compte et période seulement ; aucun effacement", () => {
  const p = pdf(unique());
  const manquant = { ...existante(), id: "manquant", dateOperation: "2026-09-20", fournisseur: "AUTRE", montant: 14 };
  const plan = rapprocherImportBancaire(p, [existante(), manquant, { ...manquant, id: "octobre", dateOperation: "2026-10-01" }, { ...manquant, id: "autrebanque", compte: "51220000" }, { ...manquant, id: "exclu", rapprochementExclu: true }], {});
  assert.deepEqual(plan.nonRetrouves.map(e => e.id), ["manquant"]);
  assert.equal(rapprocherImportBancaire(unique(), [manquant], {}).nonRetrouves.length, 0);
});
test("Aperçu périmé si catégorie, date, banque, montant ou exclusion a changé", () => {
  const s = unique(), e = existante(), avant = apercuImport(s, [e], {}, {}).version;
  for (const patch of [{ poste: "Assurances" }, { dateOperation: "2026-09-03" }, { compte: "51220000" }, { montant: 200 }, { rapprochementExclu: true }])
    assert.notEqual(apercuImport(s, [{ ...e, ...patch }], {}, {}).version, avant);
});
test("Catégories inconnues et décisions hors fichier refusées côté serveur", () => {
  const s = unique(), refs = new Set(s.operations.map(o => o.ref));
  assert.throws(() => verifierDecisionsImport({ inconnu: { mode: "nouveau" } }, refs));
  assert.throws(() => verifierDecisionsImport({ [s.operations[0].ref]: { poste: "inventé" } }, refs));
  assert.throws(() => verifierDecisionsImport({ [s.operations[0].ref]: { cible: "../autre" } }, refs));
});
test("Débits non classés, paie, avances FFE et emprunts restent des mouvements hors charges", () => {
  const s = csv("01/09/2026;INCONNU;3;\n10/09/2026;SALAIRE;50;\n15/09/2026;FFE;21;\n20/09/2026;EMPRUNT;75;");
  const p = rapprocherImportBancaire(s, [], {});
  const docs = ecrituresImport(s, p, [], p.aEnregistrer, "admin", "2026-09-30").filter(w => w.collection !== "imports-bancaires-liens");
  assert.ok(docs.every(w => w.collection === "mouvements-rapprochement"));
  assert.equal(docs[0].data.poste, POSTE_HORS_DEPENSES); assert.equal(docs[2].data.avanceFfe, true);
});
test("Commission importée en CSV : justificatif PDF attendu avant justification automatique", () => {
  const frais = { id: "commission", fournisseur: "Com Carte", montant: 1.19, source: "releve-bancaire", origineBancaire: "csv" };
  assert.equal(justifierCommissionsBancaires([frais], posteCommissionCarte, "Frais bancaires").size, 0);
  assert.equal(justifierCommissionsBancaires([{ ...frais, dernierReleveBancaire: { nom: "releve.pdf" } }], posteCommissionCarte, "Frais bancaires").size, 1);
});

test("Cycle complet en mémoire : CSV, catégorisation/pièce, CSV étendu, PDF, répétition PDF", () => {
  const lignes = new Map<string, ExistanteImport & Record<string, unknown>>(), aliases = new Map<string, LienImport>();
  const liens = (s: SourceImport) => Object.fromEntries(s.operations.flatMap(o => aliases.has(idLienImport(s, o.ref)) ? [[o.ref, aliases.get(idLienImport(s, o.ref))!]] : []));
  const importer = (s: SourceImport) => {
    const es = [...lignes.values()], plan = rapprocherImportBancaire(s, es, liens(s));
    if (!plan.aEnregistrer.length) return 0;
    assert.equal(plan.ambigus, 0);
    const writes = ecrituresImport(s, plan, es, plan.aEnregistrer, "admin", "2026-09-30");
    for (const w of writes) {
      if (w.collection === "imports-bancaires-liens") { assert.ok(!aliases.has(w.id)); aliases.set(w.id, w.data as unknown as LienImport); }
      else if (w.mode === "create") { assert.ok(!lignes.has(w.id)); lignes.set(w.id, { ...w.data, id: w.id, collection: w.collection } as typeof es[number]); }
      else { assert.ok(lignes.has(w.id)); lignes.set(w.id, { ...lignes.get(w.id)!, ...w.data }); }
    }
    return plan.nouveaux;
  };
  const initial = csv(); assert.equal(importer(initial), 2); assert.equal(importer(initial), 0);
  const id = idMouvementImport(initial, initial.operations[0].ref);
  lignes.set(id, { ...lignes.get(id)!, poste: "Autres dépenses", statutTVA: "sans-tva", pieceId: "facture-conservee", note: "Correction manuelle" });
  const extension = csv("01/09/2026;PRLV AGRIAL;125,34;\n02/09/2026;Com Carte;1,19;\n20/09/2026;EDF;68;");
  assert.equal(importer(extension), 1); assert.equal(lignes.size, 3);
  const releve = pdf(extension); assert.equal(importer(releve), 0); assert.equal(importer(releve), 0); assert.equal(lignes.size, 3);
  const finale = lignes.get(id)!;
  assert.equal(finale.poste, "Autres dépenses"); assert.equal(finale.pieceId, "facture-conservee"); assert.equal(finale.statutTVA, "sans-tva"); assert.equal(finale.note, "Correction manuelle");
  assert.ok(finale.dernierReleveBancaire); assert.equal(rapprocherImportBancaire(releve, [...lignes.values()], liens(releve)).nonRetrouves.length, 0);
});
test("Lot complet comparé avant découpage à 200 ; un doublon entre les lots bloque l’enregistrement", () => {
  const rows = Array.from({ length: 201 }, (_, i) => `01/09/2026;Fournisseur ${i};${i + 1};`); rows.push(rows[0]);
  const s = csv(rows.join("\n")), plan = rapprocherImportBancaire(s, [], {});
  assert.equal(plan.ambigus, 2); assert.throws(() => ecrituresImport(s, plan, [], plan.aEnregistrer.slice(0, 200), "admin", "2026-09-30"), /vérifier/);
});
test("Un mouvement distinct confirmé peut être promu sans être pris pour un doublon", () => {
  const a = { ...existante(), id: "a", operationsDistinctesDe: ["b"] }, b = { ...a, id: "b", operationsDistinctesDe: ["a"] };
  assert.equal(decisionCategorie({ estDepense: false, poste: "Assurances", categories: ["Assurances"], postesCharges: ["Assurances"], ligne: a, depensesDuMois: [b] }).decision, "promouvoir");
});

// Octobre 2026 : relevé PDF de septembre rapproché après les CSV quotidiens.
const pdfDe = (ops: { date: string; libelle: string; centimes: number }[]): SourceImport => preparerSourceImport({ format: "pdf", compte: "51200000", nom: "releve.pdf", empreinte: "e".repeat(64), debut: "2026-09-01", fin: "2026-09-30",
  operations: ops.map((o, i) => ({ ...o, poste: POSTE_HORS_DEPENSES, ref: `${"e".repeat(64)}:0:${i}` })) });
const csvDe = (id: string, dateOperation: string, fournisseur: string, montant: number): ExistanteImport => ({ id, collection: "mouvements-rapprochement", source: "releve-bancaire", origineBancaire: "csv", mois: "2026-09", dateOperation, fournisseur, montant, poste: "Frais bancaires & commissions (CB, Stripe)", compte: "51200000" });

test("libellé abrégé par la banque sur le PDF : même opération que le CSV, retrouvée sans « à vérifier »", () => {
  const p = pdfDe([
    { date: "2026-09-01", libelle: "Com Carte 8067954", centimes: 59 },
    { date: "2026-09-01", libelle: "Ech Prêt Intérêts", centimes: 1375 },
    { date: "2026-09-01", libelle: "Commission vente à distance", centimes: 40 },
    { date: "2026-09-03", libelle: "Commission vente à distance", centimes: 40 },
  ]);
  const plan = rapprocherImportBancaire(p, [
    csvDe("a", "2026-09-01", "Commission CARTE 8067954 001 155179 01/09", 0.59),
    csvDe("b", "2026-09-01", "Remboursement de prêt 10003551300 01/09/26 INTERETS", 13.75),
    csvDe("c", "2026-09-01", "Prélèvement Commission vente à distance - Facture N°2624300035248", 0.40),
    csvDe("d", "2026-09-03", "Prélèvement Commission vente à distance - Facture N°2624500014496", 0.40),
  ], {});
  assert.deepEqual(plan.lignes.map(l => [l.etat, l.cible]), [["rapproche", "a"], ["rapproche", "b"], ["rapproche", "c"], ["rapproche", "d"]]);
  assert.equal(plan.nonRetrouves.length, 0, "plus de « débits CSV non retrouvés »");
});

test("même montant mais autre fournisseur : pas de rapprochement automatique", () => {
  const plan = rapprocherImportBancaire(pdfDe([{ date: "2026-09-02", libelle: "Orange", centimes: 4200 }]), [csvDe("x", "2026-09-02", "Paiement par carte X4673 BRICOMARCHE", 42)], {});
  assert.equal(plan.lignes[0].etat, "ambigu");
});

test("remises de cartes et de chèques, prélèvements émis lus comme débits sur le PDF : écartés, jamais des dépenses", () => {
  const plan = rapprocherImportBancaire(pdfDe([
    { date: "2026-09-01", libelle: "Remise Carte 8067954", centimes: 11700 },
    { date: "2026-09-01", libelle: "Rem Chq 2123509", centimes: 7000 },
    { date: "2026-09-02", libelle: "A.p. Emis Prel Ech Du", centimes: 30000 },
    { date: "2026-09-02", libelle: "Com Carte 8067954", centimes: 59 },
  ]), [], {});
  assert.deepEqual(plan.lignes.map(l => l.etat), ["ignore", "ignore", "ignore", "nouveau"]);
  assert.equal(plan.nouveaux, 1);
});
test("Dépense sans vraie date (fin de mois estimée, ou aucune) : le CSV la retrouve et corrige sa date", () => {
  const s = csv("12/08/2026;PRLV ENGIE ELECTRICITE;416,02;");
  const base = { id: "engie-aout", collection: "depenses" as const, source: "releve-bancaire", mois: "2026-08", fournisseur: "Engie électricité", montant: 416.02, poste: "Eau & électricité", compte: "51200000" };
  for (const estimee of [{ dateOperation: "2026-08-31", dateEstimee: true }, { dateOperation: "" }]) {
    const plan = rapprocherImportBancaire(s, [{ ...base, ...estimee }], {});
    assert.equal(plan.lignes[0].etat, "rapproche");
    assert.equal(plan.lignes[0].corrigerDate, true);
    const ecr = ecrituresImport(s, plan, [{ ...base, ...estimee }], [s.operations[0].ref], "uid", "2026-10-18T10:00:00Z");
    const maj = ecr.find((e) => e.id === "engie-aout")!;
    assert.equal(maj.data.dateOperation, "2026-08-12");
    assert.equal(maj.data.dateEstimee, false);
  }
  // Une date certaine différente n'est jamais réécrite : reste à vérifier.
  const certaine = rapprocherImportBancaire(s, [{ ...base, dateOperation: "2026-08-31" }], {});
  assert.notEqual(certaine.lignes[0].corrigerDate, true);
});

test("Relevé relu (août 2026, DUCHATEL) : libellé lu autrement ou lignes décalées, la ligne déjà traitée est reconnue", () => {
  const s = pdf(csv("01/09/2026;Perrine Duchatel;836,27;\n01/09/2026;Aubance Planche;535,95;"));
  const [a, b] = s.operations;
  const ea: ExistanteImport = { id: "dep-a", collection: "depenses", source: "releve-bancaire", origineBancaire: "pdf", mois: "2026-09", dateOperation: a.date, fournisseur: "Perrine Duchatel", montant: 836.27, poste: "Salaires", compte: s.compte };
  const eb: ExistanteImport = { ...ea, id: "dep-b", fournisseur: "Aubance Planche", montant: 535.95 };
  // Même place, libellé relu « Virement Perrine Duchatel ».
  const relu = { ...s, operations: [{ ...a, libelle: "Virement Perrine Duchatel" }, b] };
  const liens = { [a.ref]: { cible: "dep-a", date: a.date, centimes: a.centimes, libelle: a.libelle }, [b.ref]: { cible: "dep-b", date: b.date, centimes: b.centimes, libelle: b.libelle } };
  const p1 = rapprocherImportBancaire(relu, [ea, eb], liens);
  assert.equal(p1.ambigus, 0); assert.equal(p1.deja, 2); assert.deepEqual(p1.aEnregistrer, []);
  // Lignes lues dans l'autre ordre : chaque trace retrouve sa ligne par son contenu.
  const inverse = { ...s, operations: [{ ...b, ref: a.ref }, { ...a, ref: b.ref }] };
  const p2 = rapprocherImportBancaire(inverse, [ea, eb], liens);
  assert.equal(p2.ambigus, 0); assert.equal(p2.deja, 2);
  // Trace à sa place qui ne correspond plus : à vérifier, puis le choix du gérant compte, enregistré sous la clé de secours.
  const autre = { ...s, operations: [{ ...a, centimes: 12345, libelle: "Autre débit" }, b] };
  assert.equal(rapprocherImportBancaire(autre, [ea, eb], liens).ambigus, 1);
  const choix = rapprocherImportBancaire(autre, [ea, eb], liens, { [a.ref]: { mode: "nouveau", motif: "débit distinct" } });
  assert.equal(choix.ambigus, 0);
  const ligne = choix.lignes.find(l => l.operation.ref === a.ref)!;
  assert.equal(ligne.etat, "nouveau"); assert.equal(ligne.refOccupee, true);
  const ecr = ecrituresImport(autre, choix, [ea, eb], choix.aEnregistrer, "uid", "2026-11-04");
  const lien = ecr.find(e => e.collection === "imports-bancaires-liens")!;
  assert.notEqual(lien.id, idLienImport(autre, a.ref));
});

test("Relevé relu (août 2026, commissions) : « Com Carte » au lieu de « Commission carte », même place, jour et montant = déjà importé", () => {
  const s = pdf(csv("04/09/2026;Com Carte;12,92;\n04/09/2026;Com Carte;4,96;"));
  const [a, b] = s.operations;
  const dep = (o: typeof a, id: string): ExistanteImport => ({ id, collection: "depenses", source: "releve-bancaire", sourceOperation: o.ref, origineBancaire: "pdf", mois: "2026-09",
    dateOperation: o.date, fournisseur: "Commission carte", montant: o.centimes / 100, poste: "Frais bancaires & commissions (CB, Stripe)", compte: s.compte });
  const plan = rapprocherImportBancaire(s, [dep(a, "c1"), dep(b, "c2")], {});
  assert.equal(plan.ambigus, 0); assert.equal(plan.deja, 2);
  // Un autre jour ou un autre montant reste à vérifier.
  assert.equal(rapprocherImportBancaire(s, [{ ...dep(a, "c1"), dateOperation: "2026-09-06" }, dep(b, "c2")], {}).ambigus, 1);
  // Trace à sa place, libellé relu : même jour suffit.
  const liens = { [a.ref]: { cible: "c1", date: a.date, centimes: a.centimes, libelle: "Commission carte" } };
  assert.equal(rapprocherImportBancaire(s, [dep(a, "c1"), dep(b, "c2")], liens).ambigus, 0);
});
test("Mémoire des catégories (02/12/2026) : le choix déjà fait pour ce fournisseur passe avant la proposition de la lecture", () => {
  // Loyer d'octobre classé à la main « Locations & loyers » ; le relevé de novembre le lit « Autres dépenses ».
  const s = pdf(preparerSourceImport({ format: "csv", compte: "51200000", nom: "x.csv", texte: "Date;Libellé;Débit;Crédit\n01/09/2026;VIR INST vers demontcuit francoi;749,39;" }));
  const op = { ...s.operations[0], poste: "Autres dépenses" };
  const source = { ...s, operations: [op] };
  // Mémoire construite depuis la dépense déjà classée, au libellé écrit autrement.
  const memoire = memoirePostes([{ id: "loyer-oct", collection: "depenses", mois: "2026-10", dateOperation: "2026-10-01", fournisseur: "Virement Demontcuit Francoi", montant: 749.39, poste: "Locations & loyers" }]);
  const plan = rapprocherImportBancaire(source, [], {}, {}, memoire);
  assert.equal(plan.lignes[0].operation.poste, "Locations & loyers");
  assert.equal(plan.lignes[0].posteMemoire, true);
  assert.match(plan.lignes[0].motif, /choix précédents/);
  // Catégorie corrigée à la main sur la lecture : elle gagne.
  const corrigee = rapprocherImportBancaire({ ...source, operations: [{ ...op, poste: "Assurances", posteChoisi: true }] }, [], {}, {}, memoire);
  assert.equal(corrigee.lignes[0].operation.poste, "Assurances");
  // Choix dans l'aperçu : il gagne aussi.
  const decide = rapprocherImportBancaire(source, [], {}, { [op.ref]: { poste: "Carburants" } } as DecisionsImport, memoire);
  assert.equal(decide.lignes[0].operation.poste, "Carburants");
});
test("Relevé PDF : « Capital prêt » et « Intérêts prêt » lus « à classer » sont proposés en Emprunts", () => {
  const s = pdf(preparerSourceImport({ format: "csv", compte: "51200000", nom: "x.csv", texte: "Date;Libellé;Débit;Crédit\n01/09/2026;Capital prêt 10003551300;165,25;\n01/09/2026;Intérêts prêt 10003551300;12,81;" }));
  const source = { ...s, operations: s.operations.map(o => ({ ...o, poste: POSTE_HORS_DEPENSES })) };
  const plan = rapprocherImportBancaire(source, [], {}, {});
  assert.deepEqual(plan.lignes.map(l => l.operation.poste), ["Emprunts", "Emprunts"]);
});

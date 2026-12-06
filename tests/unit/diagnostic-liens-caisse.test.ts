import assert from "node:assert/strict";
import { test } from "node:test";
import { analyserLiensCaisse } from "../../src/lib/diagnostic-liens-caisse";

test("une écriture antidatée produit deux écarts de tri sans référence manquante", () => {
  const rapport = analyserLiensCaisse([
    { hash: "a", dateIso: "2026-01-01" },
    { hash: "b", previousHash: "a", dateIso: "2026-01-03" },
    { hash: "c", previousHash: "b", dateIso: "2026-01-02" },
  ]);
  assert.equal(rapport.ecartsAuTri, 2);
  assert.equal(rapport.autrePrecedentConnu, 2);
  assert.equal(rapport.referencesAbsentes, 0);
  assert.equal(rapport.parentsPartages, 0);
  assert.equal(rapport.lignesTerminalesDistinctes, 1);
});

test("distingue branche, référence absente, racine et écriture sans empreinte", () => {
  const rapport = analyserLiensCaisse([
    { hash: "a", dateIso: "2026-01-01" },
    { hash: "b", previousHash: "a", dateIso: "2026-01-02" },
    { hash: "c", previousHash: "a", dateIso: "2026-01-03" },
    { hash: "d", previousHash: "n-existe-pas", dateIso: "2026-01-04" },
    { dateIso: "2026-01-05" },
    { hash: "e", dateIso: "2026-01-06" },
  ]);
  assert.equal(rapport.ecartsAuTri, 3);
  assert.equal(rapport.autrePrecedentConnu, 1);
  assert.equal(rapport.referencesAbsentes, 1);
  assert.equal(rapport.parentsPartages, 1);
  assert.equal(rapport.lignesAvecParentPartage, 2);
  assert.equal(rapport.racinesSansPrecedent, 2);
  assert.equal(rapport.sansEmpreinte, 1);
  assert.equal(rapport.lignesTerminalesDistinctes, 4);
  assert.ok(Object.values(rapport).every(v => typeof v === "number"));
});

test("distingue les écarts de tri et les ruptures hors comparaison, même avec doublons", () => {
  const rapport = analyserLiensCaisse([
    { hash: "a", previousHash: "inconnu", dateIso: "2026-01-01" },
    { hash: "a", dateIso: "2026-01-02" },
    { hash: "b", previousHash: "a", dateIso: "2026-01-03" },
    { hash: "z", previousHash: "autre-inconnu", dateIso: "2026-01-04" },
  ]);
  assert.equal(rapport.ecartsAuTri, 2);
  assert.equal(rapport.ecartsAuTri, rapport.ecartsSansPrecedent + rapport.ecartsReferenceAbsente + rapport.autrePrecedentConnu);
  assert.equal(rapport.ecartsReferenceAbsente, 1);
  assert.equal(rapport.referencesAbsentes, 2);
  assert.equal(rapport.referencesAmbigues, 1);
  assert.equal(rapport.empreintesRepetees, 1);
});

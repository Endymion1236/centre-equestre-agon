/**
 * tests/unit/colis-comptable-contenu.test.ts — description du colis mensuel (02/12/2026).
 *   npx tsx tests/unit/colis-comptable-contenu.test.ts
 */
import assert from "node:assert/strict";
import { CONTENU_COLIS, pieceDuColis } from "../../src/lib/colis-comptable-contenu";

let passes = 0;
function test(nom: string, fn: () => void) {
  try { fn(); passes++; console.log(`  ✅ ${nom}`); }
  catch (e: any) { console.error(`  ❌ ${nom}\n     ${e.message}`); process.exitCode = 1; }
}

test("chaque pièce jointe du colis a sa description", () => {
  const noms = ["507569184FEC20261130.txt", "controle-banque_2026-11.txt", "cas-particuliers_2026-11.csv", "justificatifs_2026-11.csv", "tva_2026-11.csv",
    "ventilation_achats_2026-11.csv", "factures_2026-11.csv", "ventes_2026-11.csv", "encaissements_2026-11.csv", "depenses_2026-11.csv",
    "synthese-compta-2026-11.pdf", "pieces_2026-11.zip", "ecritures-celeris_2026-08.csv"];
  for (const n of noms) assert.ok(pieceDuColis(n), n);
  assert.equal(pieceDuColis("507569184FEC20261130.txt")!.titre, "FEC du mois");
  assert.equal(pieceDuColis("tva_2026-11.csv")!.titre, "TVA déductible");
  assert.equal(pieceDuColis("autre.txt"), null);
  assert.equal(new Set(CONTENU_COLIS.map((p) => p.prefixe)).size, CONTENU_COLIS.length);
});

console.log(`\n✅ ${passes} tests passés`);

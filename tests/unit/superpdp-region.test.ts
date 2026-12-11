/**
 * tests/unit/superpdp-region.test.ts — Super PDP n'accepte que des appels venus
 * de l'Union européenne (filtrage du 20/12/2026) : toute route qui appelle sa
 * plateforme doit tourner dans une région Vercel européenne.
 *   npx tsx tests/unit/superpdp-region.test.ts
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { etatRegion, REGION_SUPERPDP, REGIONS_UE } from "../../src/lib/superpdp-region";

let n = 0;
const test = (nom: string, fn: () => void) => { try { fn(); n++; } catch (e) { console.error(`❌ ${nom}`); throw e; } };

const fichiers = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? fichiers(p) : /route\.ts$/.test(f) ? [p] : []; });
// Le client (superpdp) et ce qui l'appelle (import, réception automatique).
const APPELLE_SUPERPDP = /from "@\/lib\/(superpdp|superpdp-import)"/;

test("chaque route qui appelle Super PDP tourne dans l'Union européenne", () => {
  const routes = fichiers("src/app/api").filter((p) => APPELLE_SUPERPDP.test(readFileSync(p, "utf8")));
  assert.ok(routes.length >= 2, "au moins l'écran Super PDP et la réception automatique");
  for (const p of routes) {
    const m = readFileSync(p, "utf8").match(/export const preferredRegion = "([a-z0-9]+)";/);
    assert.ok(m, `${p} : export const preferredRegion = "${REGION_SUPERPDP}"; manquant`);
    assert.ok(m![1] in REGIONS_UE, `${p} : ${m![1]} n'est pas une région de l'Union européenne`);
  }
});

test("région affichée sur l'écran Super PDP", () => {
  assert.deepEqual(etatRegion("cdg1"), { connue: true, dansUE: true, libelle: "Paris (cdg1)" });
  assert.equal(etatRegion("iad1").dansUE, false);
  assert.match(etatRegion("iad1").libelle, /hors Union européenne/);
  assert.equal(etatRegion(undefined).connue, false);
  assert.equal(etatRegion("dev1").connue, false);
});

console.log(`✅ ${n} tests passés`);

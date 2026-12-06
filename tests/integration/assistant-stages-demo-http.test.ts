import assert from "node:assert/strict";
import { test } from "node:test";
import { demarrerDemoStages } from "../../scripts/demo/assistant-stages";

test("atelier isolé : aucune place sans demande, contrôle bloquant après changement d'horaire", async () => {
  const d = await demarrerDemoStages();
  try {
    const lire = async (path: string) => {
      const r = await fetch(d.url + path);
      assert.equal(r.status, 200);
      return r.text();
    };
    const cliquer = (path: string, corps = "", origin = d.url) => fetch(d.url + path, {
      method: "POST", redirect: "manual", headers: { origin, "content-type": "application/x-www-form-urlencoded" }, body: corps,
    });
    assert.match(await lire("/famille"), /Demander l’inscription/);
    assert.equal((await cliquer("/famille/demander", "cgv=oui", "https://externe.example.test")).status, 403);
    assert.equal((await cliquer("/assistant/reserver")).status, 404);
    assert.equal((await cliquer("/famille/demander")).status, 303);
    assert.match(await lire("/famille"), /Demande refusée/);

    assert.equal((await cliquer("/famille/demander", "cgv=oui")).status, 303);
    assert.match(await lire("/famille"), /Aucune place n’est encore réservée/);
    assert.match(await lire("/bureau"), /Places prises par jour : 0 \/ 0/);
    assert.equal((await cliquer("/assistant/reserver")).status, 303);
    assert.match(await lire("/assistant"), /Une seule commande/);
    assert.match(await lire("/bureau"), /Places prises par jour : 1 \/ 1/);
    assert.equal((await cliquer("/bureau/controler")).status, 303);
    assert.match(await lire("/bureau"), /concordent. Aucun règlement/);
    assert.equal((await cliquer("/bureau/decaler")).status, 303);
    assert.equal((await cliquer("/bureau/controler")).status, 303);
    assert.match(await lire("/bureau"), /Ne pas encaisser/);
    const cheque = "montant=70&reference=CHEQUE-DEMO&attestation=oui";
    assert.equal((await cliquer("/bureau/cheque", cheque)).status, 303);
    assert.equal((await cliquer("/bureau/cheque", cheque)).status, 303);
    assert.match(await lire("/bureau"), /aucun jour n’a été confirmé/);
  } finally { d.fermer(); }
});

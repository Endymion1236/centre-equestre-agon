import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium, type Browser, type Page } from "playwright";
import { demarrerDemoStages } from "../../scripts/demo/assistant-stages";

test("atelier stages : la famille choisit, l'assistant réserve, le bureau vérifie (navigateur local)", async (t) => {
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({ executablePath: process.env.ASSISTANT_DEMO_CHROMIUM || undefined, args: ["--no-sandbox"] });
    const avecDemo = async (traiter: (p: Page, url: string) => Promise<void>) => {
      const demo = await demarrerDemoStages();
      const p = await browser!.newPage({ viewport: { width: 860, height: 900 } });
      await p.route("**/*", route => route.request().url().startsWith(demo.url + "/") ? route.continue() : route.abort());
      try {
        await p.goto(demo.url + "/");
        await traiter(p, demo.url);
      } finally {
        await p.close();
        demo.fermer();
      }
    };
    const deposer = async (p: Page) => {
      await p.getByRole("checkbox", { name: /J’accepte les conditions/ }).check();
      await p.getByRole("button", { name: "Demander l’inscription" }).click();
      assert.match(await p.getByRole("status").innerText(), /Aucune place n’est encore réservée/);
    };
    await t.test("validation explicite, commande unique et contrôle stop après changement d'horaire", () => avecDemo(async (p, url) => {
      const postExterne = await p.request.post(url + "/famille/demander", { form: { cgv: "oui" }, headers: { Origin: "https://externe.example.test" } });
      assert.equal(postExterne.status(), 403);
      await p.getByRole("button", { name: "Demander l’inscription" }).click();
      assert.equal(await p.getByRole("status").count(), 0);
      assert.equal(await p.getByRole("checkbox").evaluate(e => (e as HTMLInputElement).validity.valueMissing), true);
      if (process.env.ASSISTANT_DEMO_CAPTURES) await p.screenshot({ path: process.env.ASSISTANT_DEMO_CAPTURES + "/demande-stage.png" });
      await deposer(p);
      await p.getByRole("link", { name: "Bureau" }).click();
      assert.match(await p.locator("#places").innerText(), /0 \/ 0/);
      await p.getByRole("link", { name: "Assistant" }).click();
      await p.getByRole("button", { name: "Réserver les deux jours" }).click();
      assert.match(await p.getByRole("status").innerText(), /Une seule commande/);
      await p.getByRole("link", { name: "Bureau" }).click();
      assert.match(await p.locator("#places").innerText(), /1 \/ 1/);
      await p.getByRole("button", { name: "Vérifier avant règlement" }).click();
      assert.match(await p.getByRole("status").innerText(), /concordent. Aucun règlement/);
      await p.getByRole("button", { name: "Simuler un horaire modifié" }).click();
      await p.getByRole("button", { name: "Vérifier avant règlement" }).click();
      assert.match(await p.getByRole("status").innerText(), /Ne pas encaisser/);
      assert.match(await p.locator("#places").innerText(), /1 \/ 1/);
      if (process.env.ASSISTANT_DEMO_CAPTURES) await p.screenshot({ path: process.env.ASSISTANT_DEMO_CAPTURES + "/controle-stage.png" });
    }));
    await t.test("le bureau enregistre un chèque physique fictif et confirme les deux jours", () => avecDemo(async p => {
      await deposer(p);
      await p.getByRole("link", { name: "Assistant" }).click();
      await p.getByRole("button", { name: "Réserver les deux jours" }).click();
      await p.getByRole("link", { name: "Bureau" }).click();
      await p.getByRole("checkbox", { name: /J’atteste avoir reçu le chèque/ }).check();
      await p.getByRole("button", { name: "Enregistrer le chèque reçu" }).click();
      assert.match(await p.getByRole("status").innerText(), /Un seul chèque enregistré. Les deux jours sont confirmés/);
      assert.equal(await p.getByRole("button", { name: "Enregistrer le chèque reçu" }).count(), 0);
    }));
    await t.test("la demande retirée ne permet pas de réserver", () => avecDemo(async p => {
      await deposer(p);
      await p.getByRole("button", { name: "Retirer la demande" }).click();
      assert.match(await p.getByRole("status").innerText(), /Demande retirée/);
      await p.getByRole("link", { name: "Assistant" }).click();
      assert.equal(await p.getByRole("button", { name: "Réserver les deux jours" }).count(), 0);
      await p.getByRole("link", { name: "Bureau" }).click();
      assert.match(await p.locator("#places").innerText(), /0 \/ 0/);
    }));
    await t.test("révocation : pas de commande ni de place, même sur une demande explicite", () => avecDemo(async p => {
      await deposer(p);
      await p.getByRole("link", { name: "Bureau" }).click();
      await p.getByRole("button", { name: "Simuler le retrait du droit assistant" }).click();
      await p.getByRole("link", { name: "Assistant" }).click();
      await p.getByRole("button", { name: "Réserver les deux jours" }).click();
      assert.match(await p.getByRole("status").innerText(), /Droit d’inscription absent ou retiré/);
      await p.getByRole("link", { name: "Bureau" }).click();
      assert.match(await p.locator("#places").innerText(), /0 \/ 0/);
      assert.match(await p.getByText("Pas encore de commande.").innerText(), /Pas encore de commande/);
    }));
  } finally { await browser?.close(); }
});

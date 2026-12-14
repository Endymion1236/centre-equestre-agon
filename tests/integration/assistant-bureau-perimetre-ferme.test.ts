import assert from "node:assert/strict";
import { test } from "node:test";
import { perimetreBureauRecette } from "../../src/lib/assistant-bureau-perimetre-recette";
import { GET, POST } from "../../src/app/api/admin/assistant-dossier-bureau/route";

test("lecture, inscription et annulation fermées sans environnement de recette complet", async () => {
  const garde = {
    ASSISTANT_BUREAU_PILOTE: "1",
    ASSISTANT_BUREAU_RESERVATION_TEST: "1",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-club-assistant",
    FIRESTORE_EMULATOR_HOST: "127.0.0.1:18080",
    FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:19099",
  };
  const env = {...process.env};
  try {
    assert.equal(perimetreBureauRecette(garde), true);
    for (const absent of [null, ...Object.keys(garde)] as (keyof typeof garde|null)[]) {
      for (const k of Object.keys(garde)) delete process.env[k];
      if (absent) {
        Object.assign(process.env, garde);
        delete process.env[absent];
        if (absent === "NEXT_PUBLIC_FIREBASE_PROJECT_ID") process.env[absent] = "projet-hors-recette-inexistant";
      }
      const req = (action?:string) => new Request("http://127.0.0.1/test", action
        ? {method:"POST",body:JSON.stringify({action})}
        : {});
      for (const rep of [await GET(req()), await POST(req("inscrire_direct")), await POST(req("annuler"))]) {
        assert.equal(rep.status,404, absent ?? "configuration absente");
        assert.equal(rep.headers.get("cache-control"),"private, no-store");
      }
    }
  } finally {
    for (const k of Object.keys(garde)) {
      if(env[k] === undefined) delete process.env[k];
      else process.env[k] = env[k];
    }
  }
});

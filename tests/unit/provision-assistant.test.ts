import assert from "node:assert/strict";
import { test } from "node:test";
import type { Auth, UserRecord } from "firebase-admin/auth";
import { provisionnerNouvelleIdentiteAssistant } from "../../src/lib/provision-assistant";

const compte = { uid: "identite-fictive" } as UserRecord;

test("nouvelle identité initialement inactive, sans droit ni secret retourné", async () => {
  const etapes: string[] = [];
  const auth: Pick<Auth, "createUser" | "setCustomUserClaims" | "updateUser"> = {
    async createUser(options) {
      etapes.push("creation");
      assert.equal(options.email, "assistant@example.test");
      assert.equal(options.disabled, true);
      assert.equal(options.emailVerified, false);
      assert.match(options.password ?? "", /^[A-Za-z0-9_-]{64}$/);
      return compte;
    },
    async setCustomUserClaims(uid, claims) {
      etapes.push("marquage");
      assert.equal(uid, compte.uid);
      assert.deepEqual(claims, { assistantDedie: true });
    },
    async updateUser(uid, options) {
      etapes.push("disponible");
      assert.equal(uid, compte.uid);
      assert.deepEqual(options, { disabled: false });
      return compte;
    },
  };
  assert.deepEqual(await provisionnerNouvelleIdentiteAssistant(auth, " ASsistant@example.test ", async uid => {
    assert.equal(uid, compte.uid);
    etapes.push("journal");
  }), { uid: compte.uid });
  assert.deepEqual(etapes, ["creation", "marquage", "journal", "disponible"]);
});

test("une adresse invalide est refusée et un marquage échoué ne rend pas le compte accessible", async () => {
  let cree = 0;
  let active = 0;
  const auth: Pick<Auth, "createUser" | "setCustomUserClaims" | "updateUser"> = {
    async createUser() { cree++; return compte; },
    async setCustomUserClaims() { throw new Error("Échec du marquage"); },
    async updateUser() { active++; return compte; },
  };
  await assert.rejects(() => provisionnerNouvelleIdentiteAssistant(auth, "incorrect"));
  assert.equal(cree, 0);
  await assert.rejects(() => provisionnerNouvelleIdentiteAssistant(auth, "assistant@example.test"), /Échec du marquage/);
  assert.equal(cree, 1);
  assert.equal(active, 0);
});

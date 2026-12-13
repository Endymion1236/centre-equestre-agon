/**
 * tests/unit/championnat-emails.test.ts — emails du championnat : qui reçoit quoi
 * (championnat-manche/src/lib/notifier-serveur.ts), lecture et envoi simulés.
 *   npx tsx tests/unit/championnat-emails.test.ts
 */
import assert from "node:assert/strict";
import { champsFirestore, traiterNotification, type Dependances } from "../../championnat-manche/src/lib/notifier-serveur";

let n = 0;
const test = async (nom: string, fn: () => Promise<void> | void) => { try { await fn(); n++; } catch (e) { console.error(`❌ ${nom}`); throw e; } };

const base: Record<string, any> = {
  "championnat/config": { admins: ["coord@x.fr"] },
  "concours/c1": { nom: "Circuit Agon", date: "2027-01-17", clubHoteId: "agon", dateLimite: "2027-01-11" },
  "concours/c1/engagements/stlo": { equipes: [{}, {}] },
  "concours/c1/engagements/vide": { equipes: [] },
};
const clubs = [
  { id: "agon", data: { nom: "Agon", responsables: ["a@x.fr"] } },
  { id: "stlo", data: { nom: "Saint-Lô", responsables: ["s@x.fr", "S2@x.fr"] } },
  { id: "pieux", data: { nom: "Les Pieux", responsables: ["p@x.fr", "pas-une-adresse"] } },
  { id: "vide", data: { nom: "Club vide", responsables: ["v@x.fr"] } },
];
function deps() {
  const envois: { a: string; objet: string; texte: string; repondreA: string }[] = [];
  const dep: Dependances = {
    lire: async (c) => base[c] ?? null,
    lister: async (c) => (c === "clubs" ? clubs : c === "concours/c1/engagements" ? [{ id: "stlo", data: base["concours/c1/engagements/stlo"] }, { id: "vide", data: base["concours/c1/engagements/vide"] }] : []),
    envoyer: async (m) => { envois.push(m); },
    base: "https://championnat.test",
  };
  return { dep, envois };
}

(async () => {
await test("publication : chaque club engagé reçoit ses horaires et le lien des familles", async () => {
  const { dep, envois } = deps();
  const r = await traiterNotification({ type: "publication", concoursId: "c1", email: "a@x.fr" }, dep);
  assert.equal(r.statut, 200);
  assert.deepEqual(envois.map((e) => e.a).sort(), ["s2@x.fr", "s@x.fr"], "engagement vide : pas prévenu");
  assert.match(envois[0].texte, /public\/c1/);
  assert.equal(envois[0].repondreA, "a@x.fr");
});

await test("publication et relance refusées à un club qui n'accueille pas", async () => {
  const { dep, envois } = deps();
  assert.equal((await traiterNotification({ type: "publication", concoursId: "c1", email: "s@x.fr" }, dep)).statut, 403);
  assert.equal((await traiterNotification({ type: "relance", concoursId: "c1", email: "p@x.fr" }, dep)).statut, 403);
  assert.equal(envois.length, 0);
});

await test("relance : les clubs sans engagement (sauf l'hôte), date limite, adresses valides seulement", async () => {
  const { dep, envois } = deps();
  const r = await traiterNotification({ type: "relance", concoursId: "c1", email: "coord@x.fr" }, dep);
  assert.equal(r.envoyes, 2);
  assert.deepEqual(envois.map((e) => e.a).sort(), ["p@x.fr", "v@x.fr"]);
  assert.match(envois[0].texte, /Date limite des engagements : lundi 11 janvier/);
});

await test("engagement : le club qui accueille est prévenu, seulement par un responsable du club", async () => {
  const { dep, envois } = deps();
  assert.equal((await traiterNotification({ type: "engagement", concoursId: "c1", clubId: "stlo", email: "p@x.fr" }, dep)).statut, 403);
  const r = await traiterNotification({ type: "engagement", concoursId: "c1", clubId: "stlo", email: "s@x.fr" }, dep);
  assert.equal(r.statut, 200);
  assert.deepEqual(envois.map((e) => e.a), ["a@x.fr"]);
  assert.match(envois[0].objet, /Saint-Lô a engagé 2 équipe/);
});

await test("concours inconnu ou identifiant douteux", async () => {
  const { dep } = deps();
  assert.equal((await traiterNotification({ type: "publication", concoursId: "../clubs", email: "a@x.fr" }, dep)).statut, 400);
  assert.equal((await traiterNotification({ type: "publication", concoursId: "c9", email: "a@x.fr" }, dep)).statut, 404);
});

await test("valeurs de l'API REST de Firestore", () => {
  assert.deepEqual(champsFirestore({ nom: { stringValue: "Agon" }, n: { integerValue: "3" }, r: { arrayValue: { values: [{ stringValue: "a@x.fr" }] } }, m: { mapValue: { fields: { ok: { booleanValue: true } } } }, v: { nullValue: null } }),
    { nom: "Agon", n: 3, r: ["a@x.fr"], m: { ok: true }, v: null });
});

console.log(`✅ ${n} tests passés`);
})().catch((e) => { console.error(e); process.exit(1); });

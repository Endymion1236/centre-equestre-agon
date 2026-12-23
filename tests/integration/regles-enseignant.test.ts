/**
 * Règles Firestore : ce qu'un enseignant (compte moniteur) peut écrire quand
 * il inscrit un cavalier et crée une fiche client (demande du 23/12/2026).
 *
 * Se lance sur l'émulateur Firestore, jamais sur une vraie base :
 *
 *   npx firebase-tools emulators:exec --only firestore \
 *     --config firebase.assistant-emulator.json --project demo-club-regles \
 *     "npx tsx --test tests/integration/regles-enseignant.test.ts"
 *
 * L'émulateur accepte un jeton non signé : c'est ainsi qu'on joue chaque rôle.
 *
 * ⚠️ Écrit le 23/12/2026 SANS avoir pu être lancé : l'émulateur ne se
 * téléchargeait pas depuis l'environnement de travail. À lancer une fois
 * avant de s'y fier, et avant le prochain déploiement des règles.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

const projectId = "demo-club-regles";
const dbHost = process.env.FIRESTORE_EMULATOR_HOST ?? "";
const racine = `http://${dbHost}/v1/projects/${projectId}/databases/(default)/documents`;

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function jeton(uid: string, claims: Record<string, unknown> = {}) {
  const maintenant = Math.floor(Date.now() / 1000);
  return `${b64({ alg: "none", typ: "JWT" })}.${b64({
    iss: `https://securetoken.google.com/${projectId}`, aud: projectId,
    sub: uid, user_id: uid, iat: maintenant, exp: maintenant + 3600, auth_time: maintenant,
    email: `${uid}@exemple.test`, email_verified: true,
    firebase: { sign_in_provider: "password", identities: {} },
    ...claims,
  })}.`;
}

type Valeur = string | number | boolean | null | Valeur[] | { [k: string]: Valeur };
function versFirestore(v: Valeur): any {
  if (v === null) return { nullValue: null };
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(versFirestore) } };
  return { mapValue: { fields: champs(v) } };
}
const champs = (o: { [k: string]: Valeur }) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, versFirestore(v)]));

async function ecrire(qui: string, chemin: string, donnees: { [k: string]: Valeur }, masque?: string[]) {
  const q = masque ? `?${masque.map((m) => `updateMask.fieldPaths=${m}`).join("&")}` : "";
  const res = await fetch(`${racine}/${chemin}${q}`, {
    method: "PATCH",
    headers: { authorization: `Bearer ${qui}`, "content-type": "application/json" },
    body: JSON.stringify({ fields: champs(donnees) }),
  });
  return res.status;
}
async function creer(qui: string, collection: string, donnees: { [k: string]: Valeur }) {
  const res = await fetch(`${racine}/${collection}`, {
    method: "POST",
    headers: { authorization: `Bearer ${qui}`, "content-type": "application/json" },
    body: JSON.stringify({ fields: champs(donnees) }),
  });
  return res.status;
}
const lire = async (qui: string, chemin: string) =>
  (await fetch(`${racine}/${chemin}`, { headers: { authorization: `Bearer ${qui}` } })).status;
const effacer = async (qui: string, chemin: string) =>
  (await fetch(`${racine}/${chemin}`, { method: "DELETE", headers: { authorization: `Bearer ${qui}` } })).status;

const SERVEUR = "owner"; // l'émulateur : passe outre les règles, pour préparer les données
const enseignant = jeton("enseignant-1", { moniteur: true });
const famille = jeton("famille-1");
const autreFamille = jeton("famille-2");
const ligne = (prix: number) => ({ activityTitle: "Cours", childId: "c1", priceTTC: prix });

test("règles : un enseignant inscrit et crée une fiche, sans toucher à la caisse", async (t) => {
  assert.match(dbHost, /^127\.0\.0\.1:[1-9]\d{0,4}$/, "émulateur Firestore local attendu");
  const s = Date.now();
  const commande = `payments/cmd-${s}`;
  const base = { familyId: "famille-1", status: "pending", paidAmount: 0, totalTTC: 25, items: [ligne(25)] };
  assert.equal(await ecrire(SERVEUR, commande, base), 200);

  await t.test("il crée une fiche famille et lui ajoute un cavalier", async () => {
    assert.equal(await ecrire(enseignant, `families/fiche-${s}`, { parentName: "DUPONT", parentEmail: "dupont@exemple.test", children: [] }), 200);
    assert.equal(await ecrire(enseignant, `families/fiche-${s}`, { children: [{ id: "c9", firstName: "Zoé" }] }, ["children"]), 200);
  });

  await t.test("il crée une commande « à régler »", async () => {
    assert.equal(await creer(enseignant, "payments", { ...base, items: [ligne(30)], totalTTC: 30 }), 200);
  });

  await t.test("il ajoute une ligne à la commande en attente de la famille", async () => {
    assert.equal(await ecrire(enseignant, commande, { items: [ligne(25), ligne(30)], totalTTC: 55 }, ["items", "totalTTC"]), 200);
  });

  await t.test("stage : il pose aussi les repères de stage et d'acompte", async () => {
    assert.equal(await ecrire(enseignant, commande,
      { items: [ligne(25), ligne(30), ligne(180)], totalTTC: 235, stageDate: "2027-02-15", stageTitle: "Stage", familyEmail: "f@exemple.test", acompteAmount: 30, soldeAmount: 205 },
      ["items", "totalTTC", "stageDate", "stageTitle", "familyEmail", "acompteAmount", "soldeAmount"]), 200);
  });

  await t.test("il ne peut ni solder la commande, ni changer le montant payé, le mode ou la famille", async () => {
    assert.equal(await ecrire(enseignant, commande, { status: "paid" }, ["status"]), 403);
    assert.equal(await ecrire(enseignant, commande, { paidAmount: 235 }, ["paidAmount"]), 403);
    assert.equal(await ecrire(enseignant, commande, { paymentMode: "especes" }, ["paymentMode"]), 403);
    assert.equal(await ecrire(enseignant, commande, { familyId: "famille-2" }, ["familyId"]), 403);
    assert.equal(await ecrire(enseignant, commande, { invoiceNumber: "F-2026-9999" }, ["invoiceNumber"]), 403);
  });

  await t.test("il ajoute, il ne retire pas : ni ligne en moins, ni total en baisse", async () => {
    assert.equal(await ecrire(enseignant, commande, { items: [ligne(25)], totalTTC: 235 }, ["items", "totalTTC"]), 403);
    assert.equal(await ecrire(enseignant, commande, { items: [ligne(25), ligne(30), ligne(1)], totalTTC: 56 }, ["items", "totalTTC"]), 403);
    assert.equal(await effacer(enseignant, commande), 403);
  });

  await t.test("il ne touche pas à une facture émise ni à une commande réglée", async () => {
    const facturee = `payments/fact-${s}`;
    assert.equal(await ecrire(SERVEUR, facturee, { ...base, invoiceNumber: "F-2026-0001" }), 200);
    assert.equal(await ecrire(enseignant, facturee, { items: [ligne(25), ligne(30)], totalTTC: 55 }, ["items", "totalTTC"]), 403);
    const reglee = `payments/reglee-${s}`;
    assert.equal(await ecrire(SERVEUR, reglee, { ...base, status: "paid", paidAmount: 25 }), 200);
    assert.equal(await ecrire(enseignant, reglee, { items: [ligne(25), ligne(30)], totalTTC: 55 }, ["items", "totalTTC"]), 403);
    const partielle = `payments/partielle-${s}`;
    assert.equal(await ecrire(SERVEUR, partielle, { ...base, status: "partial", paidAmount: 10 }), 200);
    assert.equal(await ecrire(enseignant, partielle, { items: [ligne(25), ligne(30)], totalTTC: 55 }, ["items", "totalTTC"]), 403);
  });

  await t.test("il solde la demande d'attente de la famille qu'il inscrit", async () => {
    const attente = `waitlist/att-${s}`;
    assert.equal(await ecrire(SERVEUR, attente, { familyId: "famille-1", creneauId: "cr1" }), 200);
    assert.equal(await effacer(autreFamille, attente), 403);
    assert.equal(await effacer(enseignant, attente), 200);
  });

  await t.test("le reste de la caisse lui reste fermé", async () => {
    assert.equal(await lire(enseignant, `encaissements/e-${s}`), 403);
    assert.equal(await creer(enseignant, "forfaits", { familyId: "famille-1", status: "actif" }), 403);
    assert.equal(await creer(enseignant, "avoirs", { familyId: "famille-1", remainingAmount: 50 }), 403);
    assert.equal(await creer(enseignant, "echeances-sepa", { familyId: "famille-1", montant: 50 }), 403);
  });

  await t.test("une famille garde ses droits, et pas davantage", async () => {
    const sienne = `payments/sienne-${s}`;
    assert.equal(await ecrire(SERVEUR, sienne, base), 200);
    assert.equal(await ecrire(famille, sienne, { stageDate: "2027-02-15" }, ["stageDate"]), 200);
    assert.equal(await ecrire(famille, sienne, { items: [ligne(1)], totalTTC: 1 }, ["items", "totalTTC"]), 403);
    assert.equal(await ecrire(autreFamille, sienne, { stageDate: "2027-02-16" }, ["stageDate"]), 403);
  });
});

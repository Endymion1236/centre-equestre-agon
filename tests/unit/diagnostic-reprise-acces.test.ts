import assert from "node:assert/strict";
import { test } from "node:test";
import { contexteDiagnosticReprise as contexte } from "../../src/lib/diagnostic-reprise-acces";
const hote = "www.centreequestreagon.com";
const prod = { NODE_ENV: "production", VERCEL_ENV: "production", NEXT_PUBLIC_FIREBASE_PROJECT_ID: "projet-club-fictif" };
test("le diagnostic réel exige le déploiement de production, le domaine officiel et le projet attendu", () => {
  assert.equal(contexte(prod, hote, "projet-club-fictif"), "club");
  assert.equal(contexte({ ...prod, VERCEL_ENV: "preview" }, hote), "ferme");
  assert.equal(contexte(prod, "apercu.example.test"), "ferme");
  assert.equal(contexte(prod, hote, ""), "ferme");
  assert.equal(contexte(prod, hote, "autre-projet"), "ferme");
  assert.equal(contexte({ ...prod, NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-club-assistant" }, hote), "ferme");
  assert.equal(contexte({ ...prod, FIRESTORE_EMULATOR_HOST: "127.0.0.1:18080" }, hote), "ferme");
});
test("l’atelier ne peut pas tomber sur le journal réel", () => {
  const env = { NODE_ENV: "development", DIAGNOSTIC_REPRISE_DEMO: "1", NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-club-assistant",
    FIRESTORE_EMULATOR_HOST: "127.0.0.1:18080", FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:19099" };
  assert.equal(contexte(env, "127.0.0.1:18185", "demo-club-assistant"), "atelier");
  assert.equal(contexte(env, hote), "ferme");
  assert.equal(contexte(env, "127.0.0.1:18185", "autre-projet"), "ferme");
  assert.equal(contexte({ ...env, FIREBASE_PRIVATE_KEY: "factice" }, "127.0.0.1:18185"), "ferme");
});

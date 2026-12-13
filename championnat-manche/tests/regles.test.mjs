// Règles Firestore du championnat, vérifiées sur l'émulateur :
//   npx -y firebase-tools@13.29.1 emulators:exec --only firestore "node tests/regles.test.mjs"
import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc } from "firebase/firestore";

const env = await initializeTestEnvironment({
  projectId: "demo-championnat",
  firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: Number((process.env.FIRESTORE_EMULATOR_HOST || ":28080").split(":").pop()) },
});
const qui = (email, verifie = true) => env.authenticatedContext(email, { email, email_verified: verifie }).firestore();
let ok = 0, ko = 0;
async function test(nom, fn) {
  try { await fn(); ok++; } catch (e) { ko++; console.error(`❌ ${nom} — ${e.message}`); }
}

// Premier passage : création du championnat.
await test("création du championnat par soi-même", () => assertSucceeds(setDoc(doc(qui("coord@x.fr"), "championnat/config"), { nom: "C", admins: ["coord@x.fr"] })));
await test("personne ne s'ajoute ensuite", () => assertFails(updateDoc(doc(qui("intrus@x.fr"), "championnat/config"), { admins: ["coord@x.fr", "intrus@x.fr"] })));
await test("adresse non vérifiée : rien", () => assertFails(getDoc(doc(qui("coord@x.fr", false), "championnat/config"))));

const coord = qui("coord@x.fr");
await test("le coordinateur crée les clubs", async () => {
  await assertSucceeds(setDoc(doc(coord, "clubs/agon"), { nom: "Agon", responsables: ["a@x.fr"] }));
  await assertSucceeds(setDoc(doc(coord, "clubs/stlo"), { nom: "Saint-Lô", responsables: ["s@x.fr"] }));
  await assertSucceeds(setDoc(doc(coord, "clubs/cherbourg"), { nom: "Cherbourg", responsables: ["c@x.fr"] }));
});
await test("un club ne crée pas de club", () => assertFails(setDoc(doc(qui("a@x.fr"), "clubs/faux"), { nom: "F", responsables: ["a@x.fr"] })));
await test("un club ne s'ajoute pas un responsable", () => assertFails(updateDoc(doc(qui("a@x.fr"), "clubs/stlo"), { responsables: ["s@x.fr", "a@x.fr"] })));
await test("le coordinateur crée le concours", () => assertSucceeds(setDoc(doc(coord, "concours/c1"), { nom: "C1", clubHoteId: "agon", statut: "inscriptions", lignes: 5 })));
await test("un club ne crée pas de concours", () => assertFails(setDoc(doc(qui("s@x.fr"), "concours/c2"), { nom: "C2", clubHoteId: "stlo", statut: "inscriptions" })));
await test("le club hôte règle son concours", () => assertSucceeds(updateDoc(doc(qui("a@x.fr"), "concours/c1"), { lignes: 4 })));
await test("le club hôte ne le confie pas à un autre", () => assertFails(updateDoc(doc(qui("a@x.fr"), "concours/c1"), { clubHoteId: "stlo" })));
await test("un autre club ne règle pas le concours", () => assertFails(updateDoc(doc(qui("s@x.fr"), "concours/c1"), { lignes: 2 })));

const eq = { clubId: "stlo", equipes: [{ id: "e1", nom: "St-Lô 1", cavaliers: [{ nom: "Léa", naissance: 2014 }], poneys: ["Caramel"] }] };
await test("un club engage ses équipes", () => assertSucceeds(setDoc(doc(qui("s@x.fr"), "concours/c1/engagements/stlo"), eq)));
await test("un club n'écrit pas chez un autre", () => assertFails(setDoc(doc(qui("c@x.fr"), "concours/c1/engagements/stlo"), eq)));
await test("un club ne range pas sous un autre nom", () => assertFails(setDoc(doc(qui("s@x.fr"), "concours/c1/engagements/stlo"), { ...eq, clubId: "cherbourg" })));
await test("un autre club ne lit pas les cavaliers", () => assertFails(getDoc(doc(qui("c@x.fr"), "concours/c1/engagements/stlo"))));
await test("le club hôte lit les engagements", () => assertSucceeds(getDoc(doc(qui("a@x.fr"), "concours/c1/engagements/stlo"))));
await test("le coordinateur lit les engagements", () => assertSucceeds(getDoc(doc(coord, "concours/c1/engagements/stlo"))));

await test("le club hôte clôt les engagements", () => assertSucceeds(updateDoc(doc(qui("a@x.fr"), "concours/c1"), { statut: "clos" })));
await test("engagements clos : le club ne modifie plus", () => assertFails(setDoc(doc(qui("s@x.fr"), "concours/c1/engagements/stlo"), eq)));
await test("engagements clos : le club ne supprime plus", () => assertFails(deleteDoc(doc(qui("s@x.fr"), "concours/c1/engagements/stlo"))));
await test("engagements clos : l'hôte corrige", () => assertSucceeds(setDoc(doc(qui("a@x.fr"), "concours/c1/engagements/stlo"), eq)));

await test("l'hôte enregistre des horaires", () => assertSucceeds(setDoc(doc(qui("a@x.fr"), "concours/c1/horaires/actuel"), { publie: false, equipes: [] })));
await test("non publiés : les autres clubs ne les lisent pas", () => assertFails(getDoc(doc(qui("s@x.fr"), "concours/c1/horaires/actuel"))));
await test("un autre club n'écrit pas les horaires", () => assertFails(setDoc(doc(qui("s@x.fr"), "concours/c1/horaires/actuel"), { publie: true })));
await test("l'hôte publie", () => assertSucceeds(setDoc(doc(qui("a@x.fr"), "concours/c1/horaires/actuel"), { publie: true, equipes: [] })));
await test("publiés : tous les clubs les lisent", () => assertSucceeds(getDoc(doc(qui("c@x.fr"), "concours/c1/horaires/actuel"))));
const jr = { clubId: "saint-lo", prepaMin: 30, passages: {}, sessions: { m1: { juge: "Marc", placeur: "Sophie" } } };
await test("un club remplit sa journée", () => assertSucceeds(setDoc(doc(qui("s@x.fr"), "concours/c1/journees/stlo"), { ...jr, clubId: "stlo" })));
await test("un club ne remplit pas celle d'un autre", () => assertFails(setDoc(doc(qui("c@x.fr"), "concours/c1/journees/stlo"), { ...jr, clubId: "stlo" })));
await test("le club hôte lit la journée des clubs (feuille de table)", () => assertSucceeds(getDoc(doc(qui("a@x.fr"), "concours/c1/journees/stlo"))));
await test("le club hôte ne l'écrit pas à leur place", () => assertFails(setDoc(doc(qui("a@x.fr"), "concours/c1/journees/stlo"), { ...jr, clubId: "stlo" })));
await test("un autre club ne la lit pas", () => assertFails(getDoc(doc(qui("c@x.fr"), "concours/c1/journees/stlo"))));
const ef = { clubId: "stlo", cavaliers: [{ nom: "Léa", naissance: 2015 }], poneys: ["Caramel"], equipes: [] };
await test("un club garde sa mémoire", () => assertSucceeds(setDoc(doc(qui("s@x.fr"), "effectifs/stlo"), ef)));
await test("un club relit sa mémoire", () => assertSucceeds(getDoc(doc(qui("s@x.fr"), "effectifs/stlo"))));
await test("un autre club ne lit pas la mémoire", () => assertFails(getDoc(doc(qui("c@x.fr"), "effectifs/stlo"))));
await test("même le club qui accueille ne la lit pas", () => assertFails(getDoc(doc(qui("a@x.fr"), "effectifs/stlo"))));
await test("un club n'écrit pas la mémoire d'un autre", () => assertFails(setDoc(doc(qui("c@x.fr"), "effectifs/stlo"), ef)));
await test("horaires publiés : lisibles sans connexion (familles)", () => assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(), "concours/c1/horaires/actuel"))));
await test("sans connexion : pas d'écriture des horaires", () => assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), "concours/c1/horaires/actuel"), { publie: true })));
await test("concours (calendrier, jeux) : lisible sans connexion", () => assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(), "concours/c1"))));
await test("sans connexion : pas de modification du concours", () => assertFails(updateDoc(doc(env.unauthenticatedContext().firestore(), "concours/c1"), { lignes: 1 })));
await test("l'hôte coche les règlements", () => assertSucceeds(setDoc(doc(qui("a@x.fr"), "concours/c1/suivi/paiements"), { clubs: { stlo: { paye: true } } })));
await test("un autre club ne voit pas les règlements", () => assertFails(getDoc(doc(qui("s@x.fr"), "concours/c1/suivi/paiements"))));
await test("un autre club ne coche rien", () => assertFails(setDoc(doc(qui("s@x.fr"), "concours/c1/suivi/paiements"), { clubs: {} })));
const res = { concoursId: "c1", nom: "C1", date: "2027-01-17", publie: false, lignes: [] };
await test("l'hôte saisit les résultats", () => assertSucceeds(setDoc(doc(qui("a@x.fr"), "resultats/c1"), res)));
await test("un autre club ne saisit pas les résultats", () => assertFails(setDoc(doc(qui("s@x.fr"), "resultats/c1"), res)));
await test("résultats non publiés : invisibles des autres", () => assertFails(getDoc(doc(qui("s@x.fr"), "resultats/c1"))));
await test("l'hôte publie les résultats", () => assertSucceeds(setDoc(doc(qui("a@x.fr"), "resultats/c1"), { ...res, publie: true })));
await test("résultats publiés : lisibles sans connexion", () => assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore(), "resultats/c1"))));
await test("classement : requête des résultats publiés sans connexion", async () => {
  const { collection, query, where, getDocs } = await import("firebase/firestore");
  await assertSucceeds(getDocs(query(collection(env.unauthenticatedContext().firestore(), "resultats"), where("publie", "==", true))));
});
await test("non connecté : pas de club", () => assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "clubs/agon"))));

await env.cleanup();
if (ko) { console.error(`${ko} échec(s), ${ok} réussi(s)`); process.exit(1); }
console.log(`✅ ${ok} tests des règles passés`);

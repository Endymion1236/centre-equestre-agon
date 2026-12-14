import { test } from "node:test";
import assert from "node:assert/strict";
import { configAdmissionNominative, configSuiviNominatif, attestationAdmissionCorrespond, modeRecetteBureauCompatible, VERSION_GARDES_INSCRIPTION } from "../../src/lib/assistant-bureau-controle-nominatif";
import { GET, POST } from "../../src/app/api/admin/assistant-admission-nominative/route";

const env={VERCEL_ENV:"production",NEXT_PUBLIC_FIREBASE_PROJECT_ID:"gestion-2026",
 ASSISTANT_BUREAU_CONTROLE_REEL:"lecture_seule",ASSISTANT_BUREAU_CONTROLE_DOSSIER:"fictif",
 ASSISTANT_BUREAU_CONTROLE_OPERATEUR:"fictif-uid",ASSISTANT_BUREAU_CONTROLE_EMPREINTE:"e".repeat(64),
 ASSISTANT_BUREAU_CONTROLE_EXPIRE_A:"2099-12-28T10:00:00Z",ASSISTANT_BUREAU_ADMISSION_REEL:"inscription_sans_encaissement",
 ASSISTANT_BUREAU_MAINTENANCE_REEL:"suspendue",ASSISTANT_BUREAU_SORTIE_REEL:"1",ASSISTANT_BUREAU_SUIVI_REEL:"1",ASSISTANT_BUREAU_REVISION_REGLES:"revision-fictive"};

test("contrôle nominatif : aucun visa de recette ne suffit à armer le serveur réel",()=>{
 assert.ok(configAdmissionNominative(env));
 for(const changed of [{VERCEL_ENV:"preview"},{NEXT_PUBLIC_FIREBASE_PROJECT_ID:"demo-club-assistant"},
   {FIREBASE_AUTH_EMULATOR_HOST:"127.0.0.1:19099"},{FIRESTORE_EMULATOR_HOST:"127.0.0.1:18080"},
   {ASSISTANT_BUREAU_SUIVI_REEL:"0"},{ASSISTANT_BUREAU_MAINTENANCE_REEL:""},
   {ASSISTANT_BUREAU_ADMISSION_REEL:""},{ASSISTANT_BUREAU_SORTIE_REEL:"0"},{ASSISTANT_BUREAU_REVISION_REGLES:""}])
  assert.equal(configAdmissionNominative({...env,...changed}),null);
 assert.ok(configSuiviNominatif({...env,ASSISTANT_BUREAU_ADMISSION_REEL:"0",ASSISTANT_BUREAU_CONTROLE_EXPIRE_A:"2000-01-01T10:00:00Z"}));
 const attestation={versionGardes:VERSION_GARDES_INSCRIPTION,revisionRegles:"revision-fictive",routinesIsolees:true,suiviVerifie:true};
 assert.ok(attestationAdmissionCorrespond(attestation,"revision-fictive"));
 assert.ok(!attestationAdmissionCorrespond(attestation,"ancienne-revision"));
 assert.ok(!attestationAdmissionCorrespond({...attestation,suiviVerifie:false},"revision-fictive"));
});

test("l’API réelle est fermée sur la configuration locale",async()=>{
 const headers={Authorization:"Bearer fictif","Content-Type":"application/json"};
 assert.equal((await GET(new Request("http://127.0.0.1/recette",{headers}))).status,404);
 for(const body of [{action:"confirmer",confirmation:"e".repeat(64)},{action:"annuler"}])
  assert.equal((await POST(new Request("http://127.0.0.1/recette",{method:"POST",headers,body:JSON.stringify(body)}))).status,404);
});

test("un accord nominatif réel ne dépend pas d’une variable de recette", () => {
 assert.ok(configAdmissionNominative(env));
 assert.equal(modeRecetteBureauCompatible(true, undefined, true), true);
 assert.equal(modeRecetteBureauCompatible(false, undefined, true), false);
 assert.equal(modeRecetteBureauCompatible(false, "autre_mode", false), false);
 assert.equal(modeRecetteBureauCompatible(false, "ouverture_nominative", true), true);
 assert.equal(modeRecetteBureauCompatible(false, undefined, false), true);
});

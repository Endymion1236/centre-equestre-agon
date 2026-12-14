import assert from "node:assert/strict";
import { test } from "node:test";
import { creerVerificationBureau, verificationBureauConfig } from "../../src/lib/assistant-verification-bureau";

test("le contrôle est fermé par défaut et refuse les autres projets", async()=>{
  assert.equal(verificationBureauConfig({}),null);
  const props={VERCEL_ENV:"production",NEXT_PUBLIC_FIREBASE_PROJECT_ID:"gestion-2026",
    ASSISTANT_VERIFICATION_BUREAU:"lecture_seule",ASSISTANT_VERIFICATION_BUREAU_UID:"bureau-fictif",
    ASSISTANT_VERIFICATION_BUREAU_EXPIRE_A:new Date(Date.now()+3600_000).toISOString()};
  for (const delta of [{VERCEL_ENV:"preview"},{FIREBASE_PROJECT_ID:"autre"},{FIRESTORE_EMULATOR_HOST:"localhost"},
    {ASSISTANT_VERIFICATION_BUREAU_EXPIRE_A:"2000-01-01T10:00:00Z"},
    {ASSISTANT_VERIFICATION_BUREAU_EXPIRE_A:new Date(Date.now()+48*3600_000).toISOString()}])
    assert.equal(verificationBureauConfig({...props,...delta}),null);
  const read=creerVerificationBureau(async()=>{assert.fail("aucune lecture avant décision");},()=>({}));
  assert.equal((await read(new Request("https://example.test/"))).status,401);
  assert.equal((await read(new Request("https://example.test/",{headers:{authorization:"Bearer fictif"}}))).status,404);
});

test("seul le compte désigné et actif reçoit le constat, sans identité dans la réponse",async()=>{
  const props={VERCEL_ENV:"production",NEXT_PUBLIC_FIREBASE_PROJECT_ID:"gestion-2026",
    ASSISTANT_VERIFICATION_BUREAU:"lecture_seule",ASSISTANT_VERIFICATION_BUREAU_UID:"bureau-fictif",
    ASSISTANT_VERIFICATION_BUREAU_EXPIRE_A:new Date(Date.now()+3600_000).toISOString()};
  const base={uid:"bureau-fictif",admin:true,email_verified:true};
  const req=new Request("https://example.test/",{headers:{authorization:"Bearer fictif"}});
  for (const [claims,status] of [[base,200],[{...base,uid:"autre"},403],[{...base,assistantDedie:true},403],
    [{...base,email_verified:false},403],[{...base,admin:false},403],[{...base,service:true},403],[null,403]] as const) {
    const rep=await creerVerificationBureau(async()=>({app:{options:{projectId:"gestion-2026"}},
      verifyIdToken:async (_token,revoked)=>{assert.equal(revoked,true);if (!claims)throw Error("révoqué");return claims;}}),()=>props)(req);
    assert.equal(rep.status,status);
    assert.equal(rep.headers.get("Cache-Control"),"private, no-store");
    if (rep.ok) assert.deepEqual(await rep.json(),{compteBureauVerifie:true,inscriptionOuverte:false});
  }
});

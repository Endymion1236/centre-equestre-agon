type Env = Readonly<Record<string, string | undefined>>;
const projetClub = "gestion-2026";
export function verificationBureauConfig(env: Env = process.env, maintenant=Date.now()) {
  const projet = env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? env.FIREBASE_PROJECT_ID;
  const uid = env.ASSISTANT_VERIFICATION_BUREAU_UID;
  const echeance = Date.parse(env.ASSISTANT_VERIFICATION_BUREAU_EXPIRE_A ?? "");
  if (env.VERCEL_ENV !== "production" || env.ASSISTANT_VERIFICATION_BUREAU !== "lecture_seule" ||
      env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST || projet !== projetClub ||
      [env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,env.FIREBASE_PROJECT_ID].some(v=>v!==undefined&&v!==projetClub) ||
      !uid || !/^[-_a-zA-Z0-9]{1,128}$/.test(uid) || !Number.isFinite(echeance) ||
      echeance <= maintenant || echeance - maintenant > 24 * 3600_000) return null;
  return { projet, uid };
}

type Identite = { uid: string; admin?: unknown; email_verified?: unknown; assistantDedie?: unknown; service?: unknown };
type LecteurAuth = { app: { options: { projectId?: string } }; verifyIdToken(token: string, revoked: true): Promise<Identite> };
const headers = { "Cache-Control":"private, no-store", "Vary":"Authorization" };
const erreur = (code:string, status:number) => Response.json({erreur:code}, {status,headers});

export function creerVerificationBureau(
  chargerAuth: () => Promise<LecteurAuth>, env: () => Env = () => process.env,
) {
  return async function lire(req:Request) {
    const jeton = req.headers.get("authorization")?.match(/^Bearer (\S{1,10000})$/i)?.[1];
    if (!jeton) return erreur("non_authentifie",401);
    const config = verificationBureauConfig(env());
    if (!config) return erreur("indisponible",404);
    try {
      const auth = await chargerAuth();
      if (auth.app.options.projectId !== config.projet) return erreur("indisponible",404);
      const compte = await auth.verifyIdToken(jeton,true).catch(()=>null);
      if (!compte || compte.uid !== config.uid || compte.admin !== true ||
          compte.email_verified !== true || compte.assistantDedie === true || compte.service === true)
        return erreur("interdit",403);
      return Response.json({compteBureauVerifie:true,inscriptionOuverte:false},{headers});
    } catch { return erreur("verification_indisponible",503); }
  };
}

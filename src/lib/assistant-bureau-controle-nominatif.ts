type Env = Readonly<Record<string, string | undefined>>;
const id = (v: string | undefined): v is string => !!v && /^[-_a-zA-Z0-9]{1,128}$/.test(v);

export const PROJET_BUREAU_CLUB = "gestion-2026";

/** Autorise la lecture, jamais l'inscription. Chacun de ces verrous est
 * indépendant du circuit de recette et des variables de son ouverture. */
export function configControleNominatif(env: Env = process.env) {
  const projet = env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? env.FIREBASE_PROJECT_ID;
  if (env.VERCEL_ENV !== "production" || env.ASSISTANT_BUREAU_CONTROLE_REEL !== "lecture_seule" ||
      env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST ||
      projet !== PROJET_BUREAU_CLUB ||
      [env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, env.FIREBASE_PROJECT_ID].some(v => v !== undefined && v !== projet))
    return null;
  const { ASSISTANT_BUREAU_CONTROLE_DOSSIER: dossier, ASSISTANT_BUREAU_CONTROLE_OPERATEUR: operateur,
    ASSISTANT_BUREAU_CONTROLE_EMPREINTE: empreinte, ASSISTANT_BUREAU_CONTROLE_EXPIRE_A: expireA } = env;
  if (!id(dossier) || !id(operateur) || !empreinte || !/^[a-f0-9]{64}$/.test(empreinte) || !expireA)
    return null;
  return { dossier, operateur, empreinte, expireA, projet };
}

export const VERSION_GARDES_INSCRIPTION = "inscription-nominative-v1";
export const SOURCE_INSCRIPTION_REELLE = "assistant-bureau-nominatif" as const;

export function suspensionMaintenanceReelle(env: Env = process.env) {
  return env.VERCEL_ENV === "production" && env.ASSISTANT_BUREAU_MAINTENANCE_REEL === "suspendue";
}

/** La fermeture des admissions doit laisser le suivi disponible. */
export function configSuiviNominatif(env: Env = process.env) {
  const config = configControleNominatif(env);
  if (!config || env.ASSISTANT_BUREAU_SUIVI_REEL !== "1" || !id(env.ASSISTANT_BUREAU_REVISION_REGLES))
    return null;
  return { ...config, revisionRegles: env.ASSISTANT_BUREAU_REVISION_REGLES };
}

/** Une référence explicitement ajoutée ne permet que la lecture.
 * Sans référence, l'ancien suivi garde exactement son comportement. */
export function configLectureSuiviNominatif(reference?: string, env: Env = process.env) {
  const suivi = configSuiviNominatif(env);
  if (!suivi) return null;
  if (reference === undefined) return suivi;
  if (!id(reference)) return null;
  if (reference === suivi.dossier) return suivi;
  return referencesSuiviLecture(env).includes(reference) ? { ...suivi, dossier: reference } : null;
}

function referencesSuiviLecture(env: Env): string[] {
  const liste = env.ASSISTANT_BUREAU_SUIVIS_LECTURE ?? "";
  if (liste.length > 1547) return [];
  const dossiers = liste.split(",");
  return dossiers.length <= 12 && dossiers.every(id) && new Set(dossiers).size === dossiers.length ? dossiers : [];
}

// Ne pas transmettre les références configurées au navigateur.
export function suiviHistoriqueDisponible(env: Env = process.env): boolean {
  const suivi = configSuiviNominatif(env);
  return !!suivi && referencesSuiviLecture(env).some(reference => reference !== suivi.dossier);
}

export function configAdmissionNominative(env: Env = process.env) {
  const suivi = configSuiviNominatif(env);
  return suivi && suspensionMaintenanceReelle(env) && env.ASSISTANT_BUREAU_SORTIE_REEL==="1" && env.ASSISTANT_BUREAU_ADMISSION_REEL === "inscription_sans_encaissement"
    ? suivi : null;
}

/** Attestation serveur scoped au dossier. Ne remplace pas la vérification
 * réelle des règles déployées et des services qui écrivent dans la base. */
export function attestationAdmissionCorrespond(attestation: unknown, revision: string): boolean {
  if (!attestation || typeof attestation !== "object") return false;
  const a = attestation as Record<string, unknown>;
  return a.versionGardes === VERSION_GARDES_INSCRIPTION && a.revisionRegles === revision &&
    a.routinesIsolees === true && a.suiviVerifie === true;
}

/** Les paramètres d’ouverture de la recette ne s’appliquent qu’à la recette.
 * L’inscription réelle reste soumise à son accord nominatif et à ses verrous. */
export function modeRecetteBureauCompatible(production: boolean, mode: string | undefined, accordActif: boolean) {
  if (production) return true;
  return mode === "ouverture_nominative" || (!mode && !accordActif);
}

/** Garde de lecture. Ni droits d’inscription, ni connexion bancaire. */
const demo = "demo-club-assistant";
const sitesClub = new Set(["www.centreequestreagon.com", "centreequestreagon.com"]);
type Env = Readonly<Record<string, string | undefined>>;
export function contexteDiagnosticReprise(env: Env, hote: string | null, baseConfiguree?: string) {
  const projet = env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (env.NODE_ENV === "development" && env.DIAGNOSTIC_REPRISE_DEMO === "1" &&
      projet === demo && env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:18080" &&
      env.FIREBASE_AUTH_EMULATOR_HOST === "127.0.0.1:19099" && hote === "127.0.0.1:18185" &&
      !["FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "GOOGLE_APPLICATION_CREDENTIALS"].some(n => env[n])) {
    return baseConfiguree === undefined || baseConfiguree === projet ? "atelier" : "ferme";
  }
  if (env.NODE_ENV !== "production" || env.VERCEL_ENV !== "production" || !hote || !sitesClub.has(hote) ||
      !projet || projet === demo || env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST ||
      (baseConfiguree !== undefined && baseConfiguree !== projet)) return "ferme";
  return "club";
}

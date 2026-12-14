/** Garde serveur commune : le dossier de recette n'existe pas hors émulateurs. */
export function perimetreBureauRecette(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return env.ASSISTANT_BUREAU_PILOTE === "1" &&
    env.ASSISTANT_BUREAU_RESERVATION_TEST === "1" &&
    env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === "demo-club-assistant" &&
    env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:18080" &&
    env.FIREBASE_AUTH_EMULATOR_HOST === "127.0.0.1:19099";
}

export const HOTE_ATELIER_ASSISTANT = "127.0.0.1:18185";

export function atelierJournalCaisseServeur() {
  return process.env.NODE_ENV === "development" &&
    process.env.ASSISTANT_BUREAU_DEMO === "1" &&
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === "demo-club-assistant" &&
    process.env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:18080" &&
    process.env.FIREBASE_AUTH_EMULATOR_HOST === "127.0.0.1:19099" &&
    !["FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "GOOGLE_APPLICATION_CREDENTIALS"].some(nom => process.env[nom]);
}

export function atelierAutorise(req: Request) {
  return atelierJournalCaisseServeur() && req.headers.get("host") === HOTE_ATELIER_ASSISTANT;
}


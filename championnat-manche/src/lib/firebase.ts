"use client";
/**
 * Connexion au projet Firebase du championnat (variables NEXT_PUBLIC_FIREBASE_*,
 * cf. .env.example). En local avec NEXT_PUBLIC_EMULATEURS=1 : émulateurs.
 */
import { getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export const firebaseConfigure = !!(config.apiKey && config.projectId);

const app = getApps()[0] || initializeApp(firebaseConfigure ? config : { apiKey: "demo", projectId: "demo-championnat", authDomain: "localhost" });
export const auth = getAuth(app);
export const db = getFirestore(app);

if (typeof window !== "undefined" && process.env.NEXT_PUBLIC_EMULATEURS === "1" && !(globalThis as any).__emulateurs) {
  (globalThis as any).__emulateurs = true;
  connectAuthEmulator(auth, "http://127.0.0.1:29099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 28080);
}

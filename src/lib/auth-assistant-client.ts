"use client";

import { getApps, initializeApp } from "firebase/app";
import { browserSessionPersistence, connectAuthEmulator, getAuth, initializeAuth } from "firebase/auth";
import appPrincipal from "@/lib/firebase";

const nom = "club-assistant";

// La session nommée n'est pas observée par AuthProvider (espace famille/admin).
export function authDuCompteAssistant() {
  const existante = getApps().find(app => app.name === nom);
  const auth = existante ? getAuth(existante) : initializeAuth(initializeApp(appPrincipal.options, nom), {
    persistence: browserSessionPersistence,
  });
  if (!auth.emulatorConfig && process.env.NODE_ENV === "development" &&
      process.env.NEXT_PUBLIC_ASSISTANT_BUREAU_DEMO === "1" &&
      auth.app.options.projectId === "demo-club-assistant" && typeof window !== "undefined" &&
      window.location.origin === "http://127.0.0.1:18185") {
    connectAuthEmulator(auth, "http://127.0.0.1:19099");
  }
  return auth;
}

"use client";

import { getApps, initializeApp } from "firebase/app";
import { browserSessionPersistence, getAuth, initializeAuth } from "firebase/auth";
import appPrincipal from "@/lib/firebase";

const nom = "club-assistant";

// La session nommée n'est pas observée par AuthProvider (espace famille/admin).
export function authDuCompteAssistant() {
  const existante = getApps().find(app => app.name === nom);
  return existante ? getAuth(existante) : initializeAuth(initializeApp(appPrincipal.options, nom), {
    persistence: browserSessionPersistence,
  });
}

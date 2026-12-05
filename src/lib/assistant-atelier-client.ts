"use client";
export const caisseAtelierLocale = () => typeof window !== "undefined" &&
  process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_ASSISTANT_BUREAU_DEMO === "1" &&
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === "demo-club-assistant" && window.location.origin === "http://127.0.0.1:18185";

export function messageCaisseAtelier(raison: unknown) {
  if (raison === "jour_clos") return "La journée est déjà clôturée. Aucune écriture n’a été enregistrée.";
  if (raison === "apercu_modifie") return "Le journal a changé depuis l’aperçu. Vérifiez le nouveau total avant de confirmer.";
  return "Écriture non enregistrée. Le journal est à vérifier.";
}

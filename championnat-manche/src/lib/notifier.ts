"use client";
/** Demande d'envoi d'emails au serveur du site (voir api/notifier). */
import { auth } from "./firebase";
import type { TypeNotification } from "./notifier-serveur";

export async function notifier(type: TypeNotification, concoursId: string, clubId?: string): Promise<{ ok: boolean; envoyes?: number; message: string }> {
  try {
    const jeton = await auth.currentUser?.getIdToken();
    if (!jeton) return { ok: false, message: "Connexion requise." };
    const r = await fetch("/api/notifier", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${jeton}` }, body: JSON.stringify({ type, concoursId, clubId }) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 503) return { ok: false, message: "Les emails ne sont pas encore activés (clé d'envoi à ajouter dans Vercel)." };
    if (!r.ok) return { ok: false, message: `Emails non envoyés : ${j.erreur || r.status}.` };
    return { ok: true, envoyes: j.envoyes ?? 0, message: `${j.envoyes ?? 0} email(s) envoyé(s).` };
  } catch { return { ok: false, message: "Emails non envoyés (réseau)." }; }
}

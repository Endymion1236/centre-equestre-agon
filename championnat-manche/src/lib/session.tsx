"use client";
/**
 * Qui est connecté, à quels clubs il appartient, s'il coordonne le championnat.
 * Connexion par lien envoyé par email, ou par mot de passe une fois qu'il est
 * créé (« Mon compte ») : sans lui, chaque déconnexion oblige à redemander un lien.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { isSignInWithEmailLink, onAuthStateChanged, sendPasswordResetEmail, sendSignInLinkToEmail, signInWithEmailAndPassword, signInWithEmailLink, signOut, updatePassword, type User } from "firebase/auth";
import { collection, doc, getDoc, onSnapshot } from "firebase/firestore";
import { auth, db } from "./firebase";
import type { Club } from "@/moteur/preparation";

interface Session {
  pret: boolean;
  utilisateur: User | null;
  email: string | null;
  clubs: Club[];
  mesClubs: Club[];
  admin: boolean;
  championnat: { nom: string; admins: string[] } | null;
  deconnecter: () => Promise<void>;
}

const Ctx = createContext<Session | null>(null);
const CLE_EMAIL = "championnat-email-connexion";

export async function envoyerLienConnexion(email: string) {
  await sendSignInLinkToEmail(auth, email.trim().toLowerCase(), { url: `${window.location.origin}/connexion`, handleCodeInApp: true });
  try { localStorage.setItem(CLE_EMAIL, email.trim().toLowerCase()); } catch { /* navigation privée */ }
}

/** Termine la connexion depuis le lien reçu ; demande l'adresse si le lien est ouvert sur un autre appareil. */
export async function terminerConnexion(demanderEmail: () => string | null): Promise<boolean> {
  if (!isSignInWithEmailLink(auth, window.location.href)) return false;
  let email: string | null = null;
  try { email = localStorage.getItem(CLE_EMAIL); } catch { /* */ }
  if (!email) email = demanderEmail();
  if (!email) return false;
  await signInWithEmailLink(auth, email.trim().toLowerCase(), window.location.href);
  try { localStorage.removeItem(CLE_EMAIL); } catch { /* */ }
  return true;
}

const CLE_MDP = (email: string) => `championnat-mdp:${email.trim().toLowerCase()}`;
/** Cet appareil sait que la personne a un mot de passe (pour ne plus lui proposer d'en créer un). */
export function aUnMotDePasse(email: string | null): boolean {
  if (!email) return false;
  try { return localStorage.getItem(CLE_MDP(email)) === "1"; } catch { return false; }
}
function noterMotDePasse(email: string) { try { localStorage.setItem(CLE_MDP(email), "1"); } catch { /* navigation privée */ } }

/** Message en français pour une erreur de connexion Firebase. */
export function messageConnexion(e: unknown): string {
  const code = (e as { code?: string })?.code || "";
  if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(code)) return "Adresse ou mot de passe incorrect. Sans mot de passe encore créé, utilisez « Recevoir un lien ».";
  if (/too-many-requests/.test(code)) return "Trop d'essais : patientez quelques minutes, ou recevez un lien de connexion.";
  if (/weak-password|password-does-not-meet/.test(code)) return "Mot de passe trop simple : 8 caractères au moins.";
  if (/requires-recent-login/.test(code)) return "Pour créer ou changer le mot de passe, reconnectez-vous d'abord avec un lien (sécurité), puis revenez ici.";
  if (/invalid-email/.test(code)) return "Adresse email invalide.";
  if (/network/.test(code)) return "Pas de connexion internet.";
  return (e as { message?: string })?.message || String(e);
}

export async function connexionMotDePasse(email: string, motDePasse: string) {
  await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), motDePasse);
  noterMotDePasse(email);
}
/** Email pour créer ou réinitialiser le mot de passe (marche aussi pour qui n'en a jamais eu). */
export async function motDePasseOublie(email: string) {
  await sendPasswordResetEmail(auth, email.trim().toLowerCase(), { url: `${window.location.origin}/connexion` });
}
export async function definirMotDePasse(motDePasse: string) {
  if (!auth.currentUser) throw new Error("Pas connecté.");
  await updatePassword(auth.currentUser, motDePasse);
  if (auth.currentUser.email) noterMotDePasse(auth.currentUser.email);
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [utilisateur, setUtilisateur] = useState<User | null>(null);
  const [pret, setPret] = useState(false);
  const [clubs, setClubs] = useState<Club[]>([]);
  const [championnat, setChampionnat] = useState<Session["championnat"]>(null);

  useEffect(() => onAuthStateChanged(auth, (u) => { setUtilisateur(u); if (!u) { setClubs([]); setChampionnat(null); setPret(true); } }), []);

  useEffect(() => {
    if (!utilisateur) return;
    const arret = onSnapshot(collection(db, "clubs"), (s) => {
      setClubs(s.docs.map((d) => { const x = d.data() as Partial<Club>; return { ...x, id: d.id, nom: x.nom || d.id, responsables: x.responsables || [] } as Club; }).sort((a, b) => a.nom.localeCompare(b.nom, "fr")));
      setPret(true);
    }, () => setPret(true));
    getDoc(doc(db, "championnat", "config")).then((d) => setChampionnat(d.exists() ? (d.data() as any) : null)).catch(() => {});
    return arret;
  }, [utilisateur]);

  const email = utilisateur?.email?.toLowerCase() || null;
  const valeur: Session = {
    pret, utilisateur, email, clubs, championnat,
    mesClubs: email ? clubs.filter((c) => (c.responsables || []).map((x) => x.toLowerCase()).includes(email)) : [],
    admin: !!email && !!championnat?.admins?.map((x) => x.toLowerCase()).includes(email),
    deconnecter: () => signOut(auth),
  };
  return <Ctx.Provider value={valeur}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error("SessionProvider manquant");
  return s;
}

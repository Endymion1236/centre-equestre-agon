"use client";
/**
 * Qui est connecté, à quels clubs il appartient, s'il coordonne le championnat.
 * Connexion par lien envoyé par email (pas de mot de passe à retenir).
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { isSignInWithEmailLink, onAuthStateChanged, sendSignInLinkToEmail, signInWithEmailLink, signOut, type User } from "firebase/auth";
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

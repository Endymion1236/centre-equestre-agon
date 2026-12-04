"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { onIdTokenChanged, signInWithEmailAndPassword, signOut, type User } from "firebase/auth";
import { authDuCompteAssistant } from "@/lib/auth-assistant-client";
import { cibleAssistantValide, periodePlanningValide } from "@/lib/acces-assistant";

type Creneau = {
  id: string;
  date: string | null;
  debut: string | null;
  fin: string | null;
  titre: string | null;
  inscrits?: { nom: string }[];
};
type Session = "initialisation" | "connecte" | "deconnecte";

async function compteDedieVerifie(user: User) {
  const { claims } = await user.getIdTokenResult();
  return cibleAssistantValide("", {
    uid: user.uid, email: user.email ?? undefined, email_verified: user.emailVerified && claims.email_verified === true,
    assistantDedie: claims.assistantDedie === true, admin: claims.admin === true,
    moniteur: claims.moniteur === true, service: claims.service === true,
  });
}

export default function EspaceAssistant() {
  const [session, setSession] = useState<Session>("initialisation");
  const [adresse, setAdresse] = useState("");
  const [secret, setSecret] = useState("");
  const [erreur, setErreur] = useState("");
  const [chargement, setChargement] = useState(false);
  const [du, setDu] = useState("");
  const [au, setAu] = useState("");
  const [inscrits, setInscrits] = useState(false);
  const [creneaux, setCreneaux] = useState<Creneau[] | null>(null);
  const requete = useRef<AbortController | null>(null);
  const connexion = useRef(false);

  useEffect(() => {
    const auth = authDuCompteAssistant();
    let active = true;
    const arreter = onIdTokenChanged(auth, async user => {
      // Le bouton de connexion vérifie lui-même les droits (jeton fraîchement émis).
      if (connexion.current && user) return;
      let valide = false;
      try { valide = !!user && await compteDedieVerifie(user); } catch { /* fermé par défaut */ }
      if (!active || auth.currentUser !== user) return;
      if (!valide) {
        requete.current?.abort();
        setCreneaux(null);
        setSession("deconnecte");
        if (user) void signOut(auth).catch(() => undefined);
      } else {
        setSession("connecte");
      }
    });
    return () => { active = false; arreter(); requete.current?.abort(); };
  }, []);

  async function connecter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (connexion.current) return;
    const auth = authDuCompteAssistant();
    connexion.current = true;
    setChargement(true);
    setErreur("");
    try {
      const { user } = await signInWithEmailAndPassword(auth, adresse.trim(), secret);
      if (!(await compteDedieVerifie(user))) throw new Error("Compte non dédié ou non vérifié");
      setSession("connecte");
    } catch {
      await signOut(auth).catch(() => undefined);
      setSession("deconnecte");
      setErreur("Connexion impossible. Utilisez un compte assistant dédié et vérifié.");
    } finally {
      setSecret("");
      setChargement(false);
      connexion.current = false;
    }
  }

  async function deconnecter() {
    requete.current?.abort();
    setCreneaux(null);
    setInscrits(false);
    setErreur("");
    setChargement(false);
    setSession("deconnecte");
    try { await signOut(authDuCompteAssistant()); }
    catch { setErreur("La déconnexion n’a pas pu être confirmée. Fermez cet onglet."); }
  }

  async function lire(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreneaux(null);
    setErreur("");
    if (!periodePlanningValide(du, au)) {
      setErreur("Choisissez une période valide, de 14 jours au maximum.");
      return;
    }
    const auth = authDuCompteAssistant();
    requete.current?.abort();
    const controller = new AbortController();
    requete.current = controller;
    setChargement(true);
    try {
      const user = auth.currentUser;
      if (!user || !(await compteDedieVerifie(user))) throw new Error("Session absente");
      const q = new URLSearchParams({ du, au });
      if (inscrits) q.set("inclure", "inscrits");
      const res = await fetch("/api/assistant/planning?" + q, {
        signal: controller.signal, cache: "no-store",
        headers: { Authorization: "Bearer " + await user.getIdToken() },
      });
      const resultat = await res.json();
      if (controller.signal.aborted || auth.currentUser !== user) return;
      if (!res.ok) {
        setErreur(res.status === 403 ? "Accès au planning ou aux noms des inscrits non autorisé." :
          res.status === 422 ? "Choisissez une période plus courte." : "Impossible de charger le planning.");
        return;
      }
      if (!Array.isArray(resultat.creneaux)) throw new Error("Réponse inattendue");
      setCreneaux(resultat.creneaux);
    } catch {
      if (!controller.signal.aborted) setErreur("Impossible de charger le planning.");
    } finally {
      if (requete.current === controller) setChargement(false);
    }
  }

  const champ = "block rounded border border-slate-400 px-3 py-2";
  const bouton = "rounded bg-blue-900 px-4 py-2 font-semibold text-white disabled:opacity-50";
  return (
    <main className="mx-auto max-w-3xl space-y-5 p-6">
      <h1 className="text-2xl font-bold">Espace assistant du club</h1>
      {erreur && <p role="alert" className="text-red-700">{erreur}</p>}
      {session === "initialisation" && <p role="status">Vérification de la session…</p>}
      {session === "deconnecte" && <form onSubmit={connecter} className="space-y-3">
        <label className="block">Adresse du compte assistant<input required type="email" autoComplete="username" value={adresse} onChange={e => setAdresse(e.target.value)} className={champ} /></label>
        <label className="block">Mot de passe<input required type="password" autoComplete="current-password" value={secret} onChange={e => setSecret(e.target.value)} className={champ} /></label>
        <button type="submit" className={bouton} disabled={chargement}>Se connecter</button>
      </form>}
      {session === "connecte" && <>
        <button type="button" className={bouton} onClick={() => void deconnecter()}>Se déconnecter</button>
        <h2 className="text-lg font-semibold">Planning du club</h2>
        <form onSubmit={lire} className="space-y-3">
          <label className="block">Du<input required type="date" value={du} onChange={e => { setDu(e.target.value); setCreneaux(null); }} disabled={chargement} className={champ} /></label>
          <label className="block">Au<input required type="date" value={au} onChange={e => { setAu(e.target.value); setCreneaux(null); }} disabled={chargement} className={champ} /></label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={inscrits} disabled={chargement} onChange={e => { setInscrits(e.target.checked); setCreneaux(null); }} /> Afficher les noms des inscrits (si autorisé)</label>
          <button type="submit" className={bouton} disabled={chargement}>Consulter le planning</button>
        </form>
        {chargement && <p role="status">Chargement…</p>}
        {creneaux?.length === 0 && <p>Aucun créneau sur cette période.</p>}
        {!!creneaux?.length && <ul aria-label="Créneaux du planning" className="space-y-2">{creneaux.map(c => (
          <li key={c.id} className="rounded border border-slate-300 p-3">
            <strong>{c.titre ?? "Créneau"}</strong>
            <p>{[c.date, c.debut, c.fin].filter(Boolean).join(" · ")}</p>
            {!!c.inscrits?.length && <p>{c.inscrits.map(i => i.nom).join(", ")}</p>}
          </li>
        ))}</ul>}
      </>}
    </main>
  );
}

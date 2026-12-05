"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { onIdTokenChanged, sendEmailVerification, signInWithEmailAndPassword, signOut, type User } from "firebase/auth";
import DemandesStagesAssistant from "./DemandesStagesAssistant";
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
type Session = "initialisation" | "connecte" | "deconnecte" | "verification";

async function etatCompteDedie(user: User): Promise<Session> {
  const { claims } = await user.getIdTokenResult();
  const dedie = cibleAssistantValide("", {
    uid: user.uid, email: user.email ?? undefined, email_verified: true,
    assistantDedie: claims.assistantDedie === true, admin: claims.admin === true,
    moniteur: claims.moniteur === true, service: claims.service === true,
  });
  if (!dedie) return "deconnecte";
  return user.emailVerified && claims.email_verified === true ? "connecte" : "verification";
}

export default function EspaceAssistant() {
  const [session, setSession] = useState<Session>("initialisation");
  const [adresse, setAdresse] = useState("");
  const [secret, setSecret] = useState("");
  const [info, setInfo] = useState("");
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
      let etat: Session = "deconnecte";
      try { if (user) etat = await etatCompteDedie(user); } catch { /* fermé par défaut */ }
      if (!active || auth.currentUser !== user) return;
      if (etat !== "connecte") {
        requete.current?.abort();
        setCreneaux(null);
        if (user && etat === "deconnecte") void signOut(auth).catch(() => undefined);
      }
      setSession(etat);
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
      const etat = await etatCompteDedie(user);
      if (etat === "deconnecte") throw new Error("Compte non dédié");
      setSession(etat);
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

  async function verifierAdresse(renvoyer: boolean) {
    const auth = authDuCompteAssistant();
    const user = auth.currentUser;
    if (!user || chargement || session !== "verification") return;
    setChargement(true);
    setErreur("");
    setInfo("");
    try {
      if (await etatCompteDedie(user) !== "verification") throw new Error("Session non autorisée");
      if (renvoyer) {
        auth.languageCode = "fr";
        await sendEmailVerification(user);
        if (auth.currentUser === user) setInfo("Lien de vérification envoyé. Ouvrez-le, puis revenez cliquer sur « J’ai vérifié mon adresse ».");
      } else {
        await user.reload();
        await user.getIdToken(true);
        if (auth.currentUser !== user) return;
        const etat = await etatCompteDedie(user);
        if (etat === "connecte") {
          setSession(etat);
          setInfo("Adresse vérifiée. Le gestionnaire peut maintenant accorder les droits.");
        } else setErreur("Adresse non vérifiée. Ouvrez d’abord le lien reçu par e-mail.");
      }
    } catch {
      if (auth.currentUser === user) setErreur("Impossible de vérifier l’adresse pour le moment.");
    } finally {
      setChargement(false);
    }
  }

  async function deconnecter() {
    requete.current?.abort();
    setCreneaux(null);
    setInscrits(false);
    setInfo("");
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
      if (!user || (await etatCompteDedie(user)) !== "connecte") throw new Error("Session absente");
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
      {info && <p role="status">{info}</p>}
      {session === "initialisation" && <p role="status">Vérification de la session…</p>}
      {session === "deconnecte" && <form onSubmit={connecter} className="space-y-3">
        <label className="block">Adresse du compte assistant<input required type="email" autoComplete="username" value={adresse} onChange={e => setAdresse(e.target.value)} className={champ} /></label>
        <label className="block">Mot de passe<input required type="password" autoComplete="current-password" value={secret} onChange={e => setSecret(e.target.value)} className={champ} /></label>
        <button type="submit" className={bouton} disabled={chargement}>Se connecter</button>
      </form>}
      {session === "verification" && <section className="space-y-3">
        <h2 className="text-lg font-semibold">Vérifiez votre adresse</h2>
        <p>Aucune donnée du club n’est accessible avant la vérification et l’autorisation du gestionnaire.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={bouton} disabled={chargement} onClick={() => void verifierAdresse(true)}>Envoyer le lien de vérification</button>
          <button type="button" className={bouton} disabled={chargement} onClick={() => void verifierAdresse(false)}>J’ai vérifié mon adresse</button>
          <button type="button" className={bouton} disabled={chargement} onClick={() => void deconnecter()}>Se déconnecter</button>
        </div>
      </section>}
      {session === "connecte" && <>
        <button type="button" className={bouton} onClick={() => void deconnecter()}>Se déconnecter</button>
        {process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_ASSISTANT_BUREAU_DEMO === "1" &&
          process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === "demo-club-assistant" &&
          typeof window !== "undefined" && window.location.origin === "http://127.0.0.1:18185" && <DemandesStagesAssistant />}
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

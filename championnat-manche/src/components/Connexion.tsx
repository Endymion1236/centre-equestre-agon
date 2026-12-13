"use client";
/**
 * Connexion : par mot de passe (une fois créé dans « Mon compte ») ou par lien
 * envoyé par email ; termine aussi la connexion au retour du lien (/connexion).
 */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { connexionMotDePasse, envoyerLienConnexion, messageConnexion, motDePasseOublie, terminerConnexion, useSession } from "@/lib/session";
import { bouton, boutonClair, champ } from "@/components/ui";

export function Connexion() {
  const { utilisateur } = useSession();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [mdp, setMdp] = useState("");
  const [voir, setVoir] = useState(false);
  const [etat, setEtat] = useState<"saisie" | "envoi" | "envoye" | "reinit" | "retour">("saisie");
  const [erreur, setErreur] = useState("");

  useEffect(() => {
    try { const e = localStorage.getItem("championnat-derniere-adresse"); if (e) setEmail(e); } catch { /* */ }
    setEtat((e) => (window.location.search.includes("oobCode") && window.location.search.includes("signIn") ? "retour" : e));
    terminerConnexion(() => window.prompt("Pour terminer la connexion, confirmez votre adresse email :"))
      .then((ok) => { if (ok) router.replace("/"); else setEtat((e) => (e === "retour" ? "saisie" : e)); })
      .catch((e) => { setErreur(messageConnexion(e)); setEtat("saisie"); });
  }, [router]);

  useEffect(() => { if (utilisateur && window.location.pathname === "/connexion" && !window.location.search.includes("oobCode")) router.replace("/"); }, [utilisateur, router]);

  const adresseOk = () => {
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { try { localStorage.setItem("championnat-derniere-adresse", email.trim().toLowerCase()); } catch { /* */ } return true; }
    setErreur("Adresse email invalide."); return false;
  };
  const seConnecter = async () => {
    if (!adresseOk()) return;
    if (!mdp) { setErreur("Tapez votre mot de passe, ou recevez un lien de connexion."); return; }
    setEtat("envoi"); setErreur("");
    try { await connexionMotDePasse(email, mdp); router.replace("/"); }
    catch (e) { setErreur(messageConnexion(e)); setEtat("saisie"); }
  };
  const lien = async () => {
    if (!adresseOk()) return;
    setEtat("envoi"); setErreur("");
    try { await envoyerLienConnexion(email); setEtat("envoye"); }
    catch (e) { setErreur(messageConnexion(e)); setEtat("saisie"); }
  };
  const oubli = async () => {
    if (!adresseOk()) return;
    setEtat("envoi"); setErreur("");
    try { await motDePasseOublie(email); setEtat("reinit"); }
    catch (e) { setErreur(messageConnexion(e)); setEtat("saisie"); }
  };

  return (
    <div className="mx-auto mt-8 max-w-md carte p-6">
      <h1 className="text-4xl font-bold text-marine">Espace des clubs</h1>
      <p className="mt-2 text-sm text-slate-600">
        Engagements et horaires des concours du championnat de la Manche de Pony Games, avec l&apos;adresse email donnée au coordinateur.
      </p>
      {etat === "retour" ? <p className="mt-5 text-slate-600">Connexion en cours…</p>
        : etat === "envoye" ? (
          <p className="mt-5 rounded-xl bg-green-50 p-3 text-sm text-green-800">
            Lien envoyé à <b>{email}</b>. Ouvrez-le depuis cet appareil (pensez à regarder les indésirables).
            Une fois connecté, créez un mot de passe dans « Compte » pour ne plus attendre de lien.
          </p>
        ) : etat === "reinit" ? (
          <p className="mt-5 rounded-xl bg-green-50 p-3 text-sm text-green-800">
            Email envoyé à <b>{email}</b> : suivez son lien pour choisir votre mot de passe, puis revenez vous connecter ici.
          </p>
        ) : (
          <form className="mt-5 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void seConnecter(); }}>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="responsable@club.fr" autoComplete="email" className={`${champ} py-3`} />
            <div className="relative">
              <input type={voir ? "text" : "password"} value={mdp} onChange={(e) => setMdp(e.target.value)} placeholder="Mot de passe" autoComplete="current-password" className={`${champ} w-full py-3 pr-20`} />
              <button type="button" onClick={() => setVoir(!voir)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-xs text-slate-500 hover:text-marine">{voir ? "Masquer" : "Afficher"}</button>
            </div>
            <button type="submit" disabled={etat === "envoi" || !mdp} className={`${bouton} py-3`}>Se connecter</button>
            <div className="my-1 flex items-center gap-3 text-xs text-slate-400"><span className="h-px flex-1 bg-slate-200" />ou<span className="h-px flex-1 bg-slate-200" /></div>
            <button type="button" disabled={etat === "envoi"} onClick={() => void lien()} className={`${boutonClair} py-3 text-base`}>📩 Recevoir un lien de connexion</button>
            <button type="button" onClick={() => void oubli()} className="self-center text-sm text-marine-clair underline underline-offset-4">Mot de passe oublié, ou pas encore créé ?</button>
          </form>
        )}
      {erreur && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">{erreur}</p>}
    </div>
  );
}

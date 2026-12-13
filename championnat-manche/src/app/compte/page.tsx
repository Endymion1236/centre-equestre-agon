"use client";
/** Mon compte : créer ou changer son mot de passe (pour ne plus attendre de lien à chaque connexion). */
import { useEffect, useState } from "react";
import { aUnMotDePasse, definirMotDePasse, messageConnexion, useSession } from "@/lib/session";
import { Bandeau, bouton, champ } from "@/components/ui";

/** Installer le site comme une application (icône sur l'écran d'accueil, plein écran). */
function Installation() {
  const [possible, setPossible] = useState(false);
  const [installee, setInstallee] = useState(false);
  const [iphone, setIphone] = useState(false);
  useEffect(() => {
    setInstallee(window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true);
    setIphone(/iphone|ipad|ipod/i.test(navigator.userAgent));
    const maj = () => setPossible(!!(window as any).__installation);
    maj(); window.addEventListener("installation-possible", maj);
    return () => window.removeEventListener("installation-possible", maj);
  }, []);
  const installer = async () => {
    const e = (window as any).__installation; if (!e) return;
    e.prompt(); const r = await e.userChoice.catch(() => null);
    if (r?.outcome === "accepted") { setInstallee(true); (window as any).__installation = null; setPossible(false); }
  };
  return (
    <section className="carte flex max-w-lg flex-col gap-2 p-6">
      <h2 className="text-2xl font-bold text-marine">L&apos;application sur votre téléphone</h2>
      {installee ? <p className="text-sm text-green-800">✓ Installée : ouvrez-la depuis l&apos;icône « Championnat PG » de votre écran d&apos;accueil.</p> : (
        <>
          <p className="text-sm text-slate-600">Une icône sur l&apos;écran d&apos;accueil, l&apos;ouverture en plein écran, et la connexion qui reste.</p>
          {possible && <button type="button" onClick={() => void installer()} className={`${bouton} self-start`}>📲 Installer l&apos;application</button>}
          {!possible && (iphone
            ? <p className="text-sm text-slate-700">Sur iPhone : dans Safari, touchez <b>Partager</b> (carré avec une flèche) puis <b>« Sur l&apos;écran d&apos;accueil »</b>.</p>
            : <p className="text-sm text-slate-700">Dans Chrome : menu <b>⋮</b> puis <b>« Installer l&apos;application »</b> (ou « Ajouter à l&apos;écran d&apos;accueil »).</p>)}
        </>
      )}
    </section>
  );
}

export default function Compte() {
  const { email, deconnecter } = useSession();
  const [mdp, setMdp] = useState("");
  const [mdp2, setMdp2] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const deja = aUnMotDePasse(email);

  const enregistrer = async () => {
    if (mdp.length < 8) { setMessage({ ok: false, texte: "8 caractères au moins." }); return; }
    if (mdp !== mdp2) { setMessage({ ok: false, texte: "Les deux mots de passe ne sont pas identiques." }); return; }
    setEnvoi(true); setMessage(null);
    try { await definirMotDePasse(mdp); setMdp(""); setMdp2(""); setMessage({ ok: true, texte: "Mot de passe enregistré : la prochaine fois, connectez-vous avec votre adresse et ce mot de passe." }); }
    catch (e) { setMessage({ ok: false, texte: messageConnexion(e) }); }
    setEnvoi(false);
  };

  return (
    <div className="flex flex-col gap-6">
      <Bandeau titre="Mon compte" sousTitre={email || ""} />
      <section className="carte flex max-w-lg flex-col gap-3 p-6">
        <h2 className="text-2xl font-bold text-marine">{deja ? "Changer mon mot de passe" : "Créer un mot de passe"}</h2>
        <p className="text-sm text-slate-600">
          Avec un mot de passe, vous vous reconnectez directement, sans attendre de lien par email. Le lien reste possible à tout moment.
        </p>
        <input type="password" value={mdp} onChange={(e) => setMdp(e.target.value)} placeholder="Nouveau mot de passe (8 caractères au moins)" autoComplete="new-password" className={`${champ} py-3`} />
        <input type="password" value={mdp2} onChange={(e) => setMdp2(e.target.value)} placeholder="Le même, une deuxième fois" autoComplete="new-password" className={`${champ} py-3`} />
        <button type="button" disabled={envoi || !mdp} onClick={() => void enregistrer()} className={`${bouton} self-start`}>Enregistrer le mot de passe</button>
        {message && <p className={`rounded-xl p-3 text-sm ${message.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`}>{message.texte}</p>}
      </section>
      <Installation />
      <section className="carte flex max-w-lg flex-col gap-2 p-6">
        <h2 className="text-2xl font-bold text-marine">Rester connecté</h2>
        <p className="text-sm text-slate-600">
          Sur votre téléphone, vous restez connecté tant que vous ne touchez pas « Sortir ». Ouvrez le site dans votre navigateur habituel (Chrome, Safari),
          pas dans une fenêtre ouverte depuis une autre application ou en navigation privée : celles-ci oublient la connexion.
        </p>
        <button type="button" onClick={() => void deconnecter()} className="self-start text-sm text-red-700 underline underline-offset-4">Se déconnecter de cet appareil</button>
      </section>
    </div>
  );
}

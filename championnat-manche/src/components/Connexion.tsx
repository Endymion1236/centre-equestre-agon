"use client";
/** Connexion par lien envoyé par email ; termine aussi la connexion au retour du lien (/connexion). */
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { envoyerLienConnexion, terminerConnexion, useSession } from "@/lib/session";

export function Connexion() {
  const { utilisateur } = useSession();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [etat, setEtat] = useState<"saisie" | "envoi" | "envoye" | "retour" | "erreur">("saisie");
  const [erreur, setErreur] = useState("");

  useEffect(() => {
    setEtat((e) => (window.location.search.includes("oobCode") ? "retour" : e));
    terminerConnexion(() => window.prompt("Pour terminer la connexion, confirmez votre adresse email :"))
      .then((ok) => { if (ok) router.replace("/"); else setEtat((e) => (e === "retour" ? "saisie" : e)); })
      .catch((e) => { setErreur(e?.message || String(e)); setEtat("erreur"); });
  }, [router]);

  useEffect(() => { if (utilisateur && window.location.pathname === "/connexion" && !window.location.search.includes("oobCode")) router.replace("/"); }, [utilisateur, router]);

  const envoyer = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setErreur("Adresse email invalide."); return; }
    setEtat("envoi"); setErreur("");
    try { await envoyerLienConnexion(email); setEtat("envoye"); }
    catch (e: any) { setErreur(e?.message || String(e)); setEtat("erreur"); }
  };

  return (
    <div className="mx-auto mt-8 max-w-md carte p-6">
      <h1 className="text-4xl font-bold text-marine">Espace des clubs</h1>
      <p className="mt-2 text-sm text-slate-600">
        Engagements et horaires des concours du championnat de la Manche de Pony Games. Indiquez l&apos;adresse email
        donnée au coordinateur : vous recevez un lien de connexion, sans mot de passe.
      </p>
      {etat === "retour" ? <p className="mt-5 text-slate-600">Connexion en cours…</p>
        : etat === "envoye" ? (
          <p className="mt-5 rounded-lg bg-green-50 p-3 text-sm text-green-800">
            Lien envoyé à <b>{email}</b>. Ouvrez-le depuis cet appareil (pensez à regarder les indésirables).
          </p>
        ) : (
          <form className="mt-5 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void envoyer(); }}>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="responsable@club.fr" autoComplete="email"
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-3 shadow-sm outline-none transition focus:border-ocre focus:ring-4 focus:ring-ocre/20" />
            <button type="submit" disabled={etat === "envoi"} className="rounded-xl bg-marine px-4 py-3 font-semibold text-white shadow-md shadow-marine/20 transition hover:bg-marine-clair active:scale-[.98] disabled:opacity-50">
              {etat === "envoi" ? "Envoi…" : "Recevoir mon lien de connexion"}
            </button>
          </form>
        )}
      {erreur && <p className="mt-3 text-sm text-red-700">{erreur}</p>}
    </div>
  );
}

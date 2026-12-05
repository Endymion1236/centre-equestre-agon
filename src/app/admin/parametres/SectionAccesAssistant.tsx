"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { sendPasswordResetEmail } from "firebase/auth";
import { authDuCompteAssistant } from "@/lib/auth-assistant-client";
import { Card } from "@/components/ui";
import { authFetch } from "@/lib/auth-fetch";

type Droit = { uid: string; adresse: string | null; planningLecture: boolean; inscritsLecture: boolean; inscriptionsStage?: boolean };
type Etat = { type: "chargement" } | { type: "indisponible"; message: string } | { type: "verifie"; acces: Droit[] };
const endpoint = "/api/admin/acces-assistant";
const bouton = "rounded-lg border border-blue-500/20 px-3 py-2 text-sm font-medium disabled:opacity-50";

function estDroit(d: unknown): d is Droit {
  if (!d || typeof d !== "object") return false;
  const x = d as Record<string, unknown>;
  return typeof x.uid === "string" && (x.adresse === null || typeof x.adresse === "string")
    && typeof x.planningLecture === "boolean" && typeof x.inscritsLecture === "boolean" && (x.inscriptionsStage === undefined || typeof x.inscriptionsStage === "boolean");
}

export default function SectionAccesAssistant() {
  const [etat, setEtat] = useState<Etat>({ type: "chargement" });
  const [adresse, setAdresse] = useState("");
  const [inscritsLecture, setInscritsLecture] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [info, setInfo] = useState("");
  const [erreur, setErreur] = useState("");
  const [confirmer, setConfirmer] = useState<string | null>(null);

  const actualiser = useCallback(async () => {
    setEtat({ type: "chargement" });
    try {
      const res = await authFetch(endpoint, { cache: "no-store" });
      const d = await res.json();
      if (!res.ok) {
        setEtat({ type: "indisponible", message: typeof d?.error === "string" ? d.error : "État non vérifié." });
        return;
      }
      if (!Array.isArray(d?.acces) || !d.acces.every(estDroit)) throw new Error("État invalide.");
      setEtat({ type: "verifie", acces: d.acces });
    } catch {
      setEtat({ type: "indisponible", message: "Impossible de vérifier l’état des accès. Réessayez." });
    }
  }, []);

  useEffect(() => { void actualiser(); }, [actualiser]);

  async function envoyer(corps: Record<string, unknown>) {
    if (enCours || etat.type !== "verifie") return;
    setEnCours(true);
    setErreur("");
    setInfo("");
    try {
      const res = await authFetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corps),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        setErreur(typeof d?.error === "string" ? d.error : "La modification n’a pas été confirmée.");
      } else if (corps.action === "preparer") {
        setInfo("Compte dédié créé sans aucun droit. Envoyez maintenant le lien pour définir son mot de passe.");
      } else if (corps.action === "verifier-identite") {
        const d = await res.json();
        if (typeof d.adresse !== "string" || d.adresse !== adresse.trim().toLowerCase()) throw new Error("Compte inattendu.");
        const auth = authDuCompteAssistant();
        auth.languageCode = "fr";
        await sendPasswordResetEmail(auth, d.adresse);
        setInfo("Lien envoyé. Définissez le mot de passe, puis connectez-vous dans l’Espace assistant. Si une vérification d’adresse est demandée, confirmez-la avant d’autoriser le planning ici.");
      } else {
        setConfirmer(null);
        setAdresse("");
        setInscritsLecture(false);
      }
    } catch {
      setErreur("La modification n’a pas été confirmée. L’état est en cours de vérification.");
    } finally {
      await actualiser();
      setEnCours(false);
    }
  }

  function activer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void envoyer({ action: "activer", adresse: adresse.trim(), inscritsLecture });
  }

  return (
    <Card padding="md">
      <section aria-labelledby="titre-acces-assistant" className="space-y-4 font-body text-sm text-blue-800">
        <h2 id="titre-acces-assistant" className="text-base font-semibold">Accès assistant</h2>
        <p>Créez un compte séparé, puis envoyez le lien pour définir son mot de passe. Une fois son adresse confirmée dans l’Espace assistant, revenez ici pour accorder les droits.</p>
        <button type="button" className={bouton} disabled={enCours || etat.type === "chargement"} onClick={() => void actualiser()}>Actualiser les accès</button>
        {etat.type === "chargement" && <p role="status">Vérification des accès…</p>}
        {etat.type === "indisponible" && <p role="alert">{etat.message} Aucun état ne peut être confirmé.</p>}
        {erreur && <p role="alert">{erreur}</p>}
        {info && <p role="status">{info}</p>}
        {etat.type === "verifie" && <>
          {etat.acces.length === 0 ? <p>Aucun droit assistant actif.</p> : (
            <ul className="space-y-2" aria-label="Droits assistant accordés">
              {etat.acces.map(d => (
                <li key={d.uid} className="space-y-2 rounded-lg border border-blue-500/20 p-3">
                  <div className="break-all font-semibold">{d.adresse || "Compte sans adresse enregistrée"}</div>
                  <p>{d.planningLecture ? "Planning autorisé" : "Planning non autorisé"} · {d.inscritsLecture ? "Noms des inscrits autorisés" : "Noms des inscrits non autorisés"}</p>
                  {typeof d.inscriptionsStage === "boolean" && <div>
                    <p>Démo : le droit d’attribuer des places est distinct de la lecture.</p>
                    <button type="button" className={bouton} disabled={enCours}
                      onClick={() => void envoyer({ action: "droit-stages-demo", uid: d.uid, autoriser: !d.inscriptionsStage })}>
                      {d.inscriptionsStage ? "Retirer le droit d’attribuer des places" : "Autoriser l’attribution de places"}
                    </button>
                  </div>}
                  {confirmer === d.uid ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <p>Retirer les droits de ce compte ?</p>
                      <button type="button" className={bouton} disabled={enCours} onClick={() => void envoyer({ action: "revoquer", uid: d.uid })}>Confirmer le retrait</button>
                      <button type="button" className={bouton} disabled={enCours} onClick={() => setConfirmer(null)}>Annuler</button>
                    </div>
                  ) : <button type="button" className={bouton} disabled={enCours} onClick={() => setConfirmer(d.uid)}>Retirer l’accès</button>}
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={activer} className="space-y-3">
            <label className="flex flex-col gap-1">
              Adresse du compte assistant
              <input type="email" autoComplete="off" maxLength={254} required disabled={enCours}
                className="max-w-sm rounded-lg border border-blue-500/20 px-3 py-2"
                value={adresse} onChange={event => setAdresse(event.target.value)} />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={bouton} disabled={enCours || !adresse.trim()}
                onClick={() => void envoyer({ action: "preparer", adresse: adresse.trim() })}>Créer le compte dédié</button>
              <button type="button" className={bouton} disabled={enCours || !adresse.trim()}
                onClick={() => void envoyer({ action: "verifier-identite", adresse: adresse.trim() })}>Envoyer le lien de mot de passe</button>
              <a className={bouton} href="/espace-assistant" target="_blank" rel="noopener noreferrer">Ouvrir l’Espace assistant</a>
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={inscritsLecture} disabled={enCours}
                onChange={event => setInscritsLecture(event.target.checked)} />
              Autoriser aussi la lecture des noms des inscrits
            </label>
            <button type="submit" className={bouton} disabled={enCours || !adresse.trim()}>Enregistrer les droits</button>
          </form>
        </>}
      </section>
    </Card>
  );
}

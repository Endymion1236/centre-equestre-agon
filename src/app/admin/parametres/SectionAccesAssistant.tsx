"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Card } from "@/components/ui";
import { authFetch } from "@/lib/auth-fetch";

type Droit = { uid: string; adresse: string | null; planningLecture: boolean; inscritsLecture: boolean };
type Etat = { type: "chargement" } | { type: "indisponible"; message: string } | { type: "verifie"; acces: Droit[] };
const endpoint = "/api/admin/acces-assistant";
const bouton = "rounded-lg border border-blue-500/20 px-3 py-2 text-sm font-medium disabled:opacity-50";

function estDroit(d: unknown): d is Droit {
  if (!d || typeof d !== "object") return false;
  const x = d as Record<string, unknown>;
  return typeof x.uid === "string" && (x.adresse === null || typeof x.adresse === "string")
    && typeof x.planningLecture === "boolean" && typeof x.inscritsLecture === "boolean";
}

export default function SectionAccesAssistant() {
  const [etat, setEtat] = useState<Etat>({ type: "chargement" });
  const [adresse, setAdresse] = useState("");
  const [inscritsLecture, setInscritsLecture] = useState(false);
  const [enCours, setEnCours] = useState(false);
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
    try {
      const res = await authFetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corps),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        setErreur(typeof d?.error === "string" ? d.error : "La modification n’a pas été confirmée.");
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
        <p>Cette page accorde ou retire des droits à un compte assistant dédié déjà créé et vérifié. Elle ne crée aucun compte et n’envoie pas d’invitation.</p>
        <button type="button" className={bouton} disabled={enCours || etat.type === "chargement"} onClick={() => void actualiser()}>Actualiser les accès</button>
        {etat.type === "chargement" && <p role="status">Vérification des accès…</p>}
        {etat.type === "indisponible" && <p role="alert">{etat.message} Aucun état ne peut être confirmé.</p>}
        {erreur && <p role="alert">{erreur}</p>}
        {etat.type === "verifie" && <>
          {etat.acces.length === 0 ? <p>Aucun droit assistant actif.</p> : (
            <ul className="space-y-2" aria-label="Droits assistant accordés">
              {etat.acces.map(d => (
                <li key={d.uid} className="space-y-2 rounded-lg border border-blue-500/20 p-3">
                  <div className="break-all font-semibold">{d.adresse || "Compte sans adresse enregistrée"}</div>
                  <p>{d.planningLecture ? "Planning autorisé" : "Planning non autorisé"} · {d.inscritsLecture ? "Noms des inscrits autorisés" : "Noms des inscrits non autorisés"}</p>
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

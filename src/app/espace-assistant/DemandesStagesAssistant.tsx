"use client";

import { useRef, useState } from "react";
import { authDuCompteAssistant } from "@/lib/auth-assistant-client";

type Demande = { id: string; titre: string; prixTtcCentimes: number; jours: { date: string; startTime: string; endTime: string }[] };
const endpoint = "/api/assistant/demandes-stage";
const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const paris = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" });
const bouton = "rounded bg-blue-900 px-3 py-2 text-sm text-white disabled:opacity-50";

export default function DemandesStagesAssistant() {
  const [demandes, setDemandes] = useState<Demande[] | null>(null);
  const [message, setMessage] = useState("");
  const [erreur, setErreur] = useState("");
  const [enCours, setEnCours] = useState(false);
  const verrou = useRef(false);

  async function agir(demandeId?: string) {
    if (verrou.current) return;
    verrou.current = true;
    setEnCours(true);
    setErreur("");
    setMessage("");
    const auth = authDuCompteAssistant();
    const user = auth.currentUser;
    try {
      if (!user) throw new Error();
      const headers = { Authorization: "Bearer " + await user.getIdToken(), "Content-Type": "application/json" };
      const res = await fetch(endpoint, demandeId ?
        { method: "POST", headers, body: JSON.stringify({ action: "retenir-places", demandeId }) } :
        { headers, cache: "no-store" });
      if (auth.currentUser !== user) return;
      if (res.status === 401 || res.status === 403) {
        setDemandes(null);
        setErreur("Attribution de places non autorisée. Le droit doit être accordé par le gestionnaire.");
        return;
      }
      if (!res.ok) {
        if (demandeId && res.status === 409) {
          setErreur("Aucune place attribuée : demande à vérifier par le bureau.");
          return;
        }
        throw new Error();
      }
      const d = await res.json();
      if (auth.currentUser !== user) return;
      if (demandeId && d.ok) {
        setDemandes(liste => liste?.filter(r => r.id !== demandeId) ?? null);
        setMessage("Places retenues jusqu’au " + paris.format(new Date(d.expireLe)) +
          " (heure de Paris). Inscription non confirmée : chèque intégral attendu.");
      } else if (!demandeId && Array.isArray(d.demandes)) setDemandes(d.demandes);
      else throw new Error();
    } catch {
      setErreur("Résultat non vérifié. Réessayez : une même demande ne peut pas créer deux réservations.");
    } finally { verrou.current = false; setEnCours(false); }
  }

  return <section aria-labelledby="titre-demandes-stage" className="space-y-3 rounded border border-slate-300 p-4">
    <h2 id="titre-demandes-stage" className="text-lg font-semibold">Demandes de stage par chèque (démo)</h2>
    <button type="button" className={bouton} disabled={enCours} onClick={() => void agir()}>Charger les demandes de stage</button>
    {message && <p role="status">{message}</p>}
    {erreur && <p role="alert">{erreur}</p>}
    {demandes?.length === 0 && <p>Aucune demande en attente.</p>}
    {!!demandes?.length && <ul aria-label="Demandes en attente" className="space-y-3">
      {demandes.map(d => <li key={d.id} className="rounded border p-3">
        <p><strong>{d.titre}</strong> · {euros.format(d.prixTtcCentimes / 100)}</p>
        <p>{[...d.jours].sort((a, b) => a.date.localeCompare(b.date))
          .map(j => j.date.split("-").reverse().join("/") + " " + j.startTime + " à " + j.endTime).join(" · ")}</p>
        <button type="button" className={bouton} disabled={enCours} onClick={() => void agir(d.id)}>Retenir les places</button>
      </li>)}
    </ul>}
  </section>;
}

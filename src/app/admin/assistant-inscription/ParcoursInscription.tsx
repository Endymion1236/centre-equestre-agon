"use client";

import { useState } from "react";
import { authFetch } from "@/lib/auth-fetch";

type Dossier = {
  titre: string;
  calendrier: { date: string; startTime: string; endTime: string }[];
  tarifCentimes: number;
  statutInscription: "aucune_place_reservee" | "places_retenues" | "inscrit_non_encaisse" | "annule_non_encaisse";
  statutReglement?: "non_encaisse";
  annulationDisponible?: boolean;
  confirmationRecette?: string;
  confirmationNominative?: string;
};
type Action = "preparer" | "retenir" | "liberer" | "inscrire" | "inscrire_direct" | "annuler";
const endpoint = "/api/admin/assistant-dossier-bureau";
const formatPrix = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const formatDate = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const erreurs: Record<string, string> = {
  planning_modifie: "Le planning ne correspond plus aux quatre créneaux validés.",
  demande_expiree: "La période de contrôle du dossier est terminée.",
  validation_bureau_requise: "Le dossier ne correspond pas à la demande validée par le bureau.",
  controle_perime: "Le planning a changé depuis le contrôle. Vérifiez le dossier à nouveau.",
  complet: "Une des journées est complète. Aucune place n’a été retenue.",
  conflit: "Ce cavalier a déjà une activité qui chevauche le stage.",
  deja_present: "Ce cavalier figure déjà sur un des créneaux. Vérifiez le dossier.",
  occupation_bureau: "Une retenue existe déjà pour ce cavalier.",
  priorite_attente: "Une place est prioritaire pour la liste d’attente.",
  creneau_bureau_protege: "Une des séances est protégée par un autre dossier du bureau. Aucune place n’a été réservée.",
  commande_a_verifier: "Le bureau doit contrôler une commande non soldée avant de continuer.",
  rejeu_a_verifier: "L’état des places a changé. Vérifiez le dossier avant de réessayer.",
  retenue_expiree: "Le délai de retenue est écoulé. Ne confirmez pas ce dossier avant la libération des places.",
  tarif_a_verifier: "Le taux de TVA doit être confirmé sur les quatre créneaux.",
  indisponible: "La recette d’inscription n’est pas disponible.",
  interdit: "Ce compte n’est pas autorisé pour ce dossier.",
};
const style = "rounded-lg border border-blue-800 px-3 py-2 text-blue-900 font-semibold disabled:opacity-50";

export function ParcoursInscription({ direct, lectureSeule = false, validationGroupee = false, nominatif = false, historique = false }: { direct: boolean; lectureSeule?: boolean; validationGroupee?: boolean; nominatif?: boolean; historique?: boolean }) {
  const [reference, setReference] = useState("");
  const [lectureHistorique, setLectureHistorique] = useState(false);
  const actionsBloquees = lectureSeule || lectureHistorique;
  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [confirmerAnnulation, setConfirmerAnnulation] = useState(false);
  const [occupe, setOccupe] = useState(false);
  const [message, setMessage] = useState("");
  const [erreur, setErreur] = useState("");

  async function confirmerLot() {
    const confirmation=nominatif?dossier?.confirmationNominative:validationGroupee?dossier?.confirmationRecette:undefined;
    if (actionsBloquees || !confirmation) return;
    setOccupe(true);
    setErreur("");
    setMessage("");
    try {
      const rep = await authFetch(nominatif?"/api/admin/assistant-admission-nominative":"/api/admin/assistant-valider-controle-recette", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nominatif?{action:"confirmer",confirmation}:{confirmation}),
      });
      const data = await rep.json();
      if (!rep.ok || !data.dossier) {
        setDossier(null);
        setErreur(erreurs[data.erreur] || "L’inscription n’a pas pu être confirmée.");
        return;
      }
      setDossier(data.dossier);
      setMessage(nominatif?"Quatre matinées inscrites. Rien n’a été encaissé.":"Quatre matinées inscrites en test, sans encaissement.");
    } catch {
      setDossier(null);
      setErreur("Résultat non confirmé. Relisez le dossier avant de réessayer.");
    } finally { setOccupe(false); }
  }

  async function agir(action?: Action, suivi = false, referenceSuivi?: string) {
    if ((actionsBloquees || referenceSuivi !== undefined) && action) return;
    if (referenceSuivi !== undefined && (!nominatif || !historique || !/^[-_a-zA-Z0-9]{1,128}$/.test(referenceSuivi))) return;
    if (!action) {
      setDossier(null);
      setLectureHistorique(referenceSuivi !== undefined);
    }
    setOccupe(true);
    setConfirmerAnnulation(false);
    setErreur("");
    setMessage("");
    try {
      const nomSuivi=nominatif&&(suivi||action==="annuler");
      const modeControle=!nomSuivi&&(lectureSeule||nominatif||(validationGroupee&&!action&&!suivi));
      const cible=nomSuivi?"/api/admin/assistant-admission-nominative":modeControle?"/api/admin/assistant-controle-nominatif":endpoint;
      const url = referenceSuivi === undefined ? cible : cible+"?"+new URLSearchParams({dossier:referenceSuivi});
      const rep = await authFetch(url, action ? {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }),
      } : { cache: "no-store" });
      const data = await rep.json();
      if (!rep.ok) {
        setDossier(null);
        setErreur(referenceSuivi !== undefined ? "Impossible de relire ce dossier avec ce compte." : data.erreur === "indisponible" && lectureSeule ? "Le contrôle n’est pas ouvert." : erreurs[data.erreur] || "Le dossier n’a pas pu être vérifié.");
        return;
      }
      const d = action || nomSuivi ? data.dossier : data;
      if (!d) throw new Error("dossier absent");
      setDossier(d);
      if (modeControle) setMessage("Dossier vérifié à cet instant. Aucune place n’a été réservée.");
      if (action === "retenir") setMessage("Quatre places retenues en test. Rien n’a été encaissé.");
      if (action === "inscrire" || action === "inscrire_direct") setMessage("Inscription fictive enregistrée. Une commande reste à régler.");
      if (action === "annuler") setMessage(nominatif?"Inscription annulée. Les quatre places ont été libérées.":"Inscription fictive annulée. Les quatre places ont été libérées.");
      if (action === "liberer") setMessage("Les quatre places ont été libérées.");
    } catch {
      setDossier(null);
      setErreur(referenceSuivi !== undefined ? "La lecture n’a pas abouti. Réessayez." : "Résultat non confirmé. Relisez le dossier avant de réessayer.");
    } finally { setOccupe(false); }
  }
  return <section aria-labelledby="titre-inscription" className="space-y-4 rounded-xl border border-blue-200 bg-white p-5 text-slate-900">
    <h1 id="titre-inscription" className="text-xl font-bold text-blue-900">{lectureSeule || nominatif ? "Dossier d’inscription du bureau" : "Inscription assistant · recette bureau"}</h1>
    <p>{nominatif ? "La vérification ne réserve aucune place. Une confirmation distincte est nécessaire pour inscrire, sans encaissement." : lectureSeule ? "Lecture seule. Ce contrôle ne réserve aucune place et n'envoie aucun message."
     : "Données fictives. Aucun encaissement, aucune facture et aucun message aux familles."}</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={style} disabled={occupe} onClick={() => agir()}>{lectureSeule || nominatif || validationGroupee ? "Vérifier le dossier" : "Relire le dossier"}</button>
      {!lectureSeule && (validationGroupee || nominatif) &&
        <button type="button" className={style} disabled={occupe} onClick={() => agir(undefined,true)}>{nominatif?"Relire l’inscription":"Relire une inscription de test"}</button>}
      {!lectureSeule && !validationGroupee && !nominatif && !dossier && <button type="button" className={style} disabled={occupe} onClick={() => agir("preparer")}>Vérifier et préparer</button>}
    </div>
    {nominatif && historique && <form className="space-y-2 border-t border-blue-100 pt-4" onSubmit={event => {
      event.preventDefault();
      void agir(undefined,true,reference.trim());
    }}>
      <label htmlFor="reference-dossier-suivi" className="block font-semibold">Référence d’un autre dossier</label>
      <p className="text-sm text-slate-600">Consultez ses dates, son tarif et son statut sans modifier l’inscription.</p>
      <div className="flex flex-wrap gap-2">
        <input id="reference-dossier-suivi" name="reference-dossier" maxLength={128}
          value={reference} disabled={occupe} onChange={event => setReference(event.target.value)} autoComplete="off"
          className="min-w-0 w-full sm:w-auto rounded-lg border border-slate-300 px-3 py-2" />
        <button type="submit" className={style} disabled={occupe || !/^[-_a-zA-Z0-9]{1,128}$/.test(reference.trim())}>Consulter ce dossier</button>
      </div>
    </form>}
    {dossier && <div className="space-y-3">
      {lectureHistorique && <p className="text-sm font-semibold text-blue-800">Dossier consulté en lecture seule</p>}
      <h2 className="font-semibold">{dossier.titre}</h2>
      <ul className="space-y-1">
        {dossier.calendrier.map(j => <li key={j.date}>{formatDate.format(new Date(j.date+"T12:00:00Z"))} · {j.startTime}–{j.endTime}</li>)}
      </ul>
      <p>Tarif validé : <strong>{formatPrix.format(dossier.tarifCentimes/100)}</strong></p>
      <p>{dossier.statutInscription === "places_retenues" ? "Quatre places retenues, non encaissées."
        : dossier.statutInscription === "inscrit_non_encaisse"
          ? (nominatif?"Inscrit, sans encaissement.":"Inscrit en test, commande non réglée.")
        : dossier.statutInscription === "annule_non_encaisse" ? "Inscription annulée, sans paiement ni facture." : "Aucune place réservée."}</p>
      {!actionsBloquees && dossier.statutInscription === "places_retenues" && <div className="flex flex-wrap gap-2">
        <button type="button" className={style} disabled={occupe} onClick={() => agir("inscrire")}>Inscrire sans encaisser en test</button>
        <button type="button" className={style} disabled={occupe} onClick={() => agir("liberer")}>Libérer les quatre places</button>
      </div>}
      {!actionsBloquees && dossier.statutInscription === "inscrit_non_encaisse" && dossier.statutReglement === "non_encaisse" && dossier.annulationDisponible !== false &&
        (confirmerAnnulation ?
          <div className="flex flex-wrap gap-2">
            <button type="button" className={style} disabled={occupe} onClick={() => agir("annuler")}>Confirmer l’annulation des quatre matinées</button>
            <button type="button" className={style} disabled={occupe} onClick={() => setConfirmerAnnulation(false)}>Garder l’inscription</button>
          </div> : <button type="button" className={style} disabled={occupe} onClick={() => setConfirmerAnnulation(true)}>{nominatif?"Annuler l’inscription":"Annuler l’inscription test"}</button>)}
      {!actionsBloquees && (nominatif?dossier.confirmationNominative:validationGroupee&&dossier.confirmationRecette) &&
        <button type="button" className={style} disabled={occupe} onClick={confirmerLot}>{nominatif?"Confirmer les quatre matinées sans encaisser":"Valider les quatre matinées sans encaisser en test"}</button>}
      {!lectureSeule && !validationGroupee && !nominatif && dossier.statutInscription === "aucune_place_reservee" &&
        <button type="button" className={style} disabled={occupe} onClick={() => agir(direct ? "inscrire_direct" : "retenir")}>{direct ? "Inscrire sans encaisser en test" : "Retenir les quatre places en test"}</button>}
    </div>}
    {erreur && <p role="alert" className="text-red-700">{erreur}</p>}
    {message && <p role="status">{message}</p>}
  </section>;
}

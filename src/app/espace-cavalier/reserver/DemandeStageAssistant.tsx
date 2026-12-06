"use client";

import { useCallback, useEffect, useState } from "react";
import { authFetch } from "@/lib/auth-fetch";
import { CGV_STAGES_VERSION, CGV_STAGES_COURT } from "@/lib/cgv-clauses";

type Jour = { id: string; date: string; startTime: string; endTime: string };
type Devis = { titre: string; jours: Jour[]; prixTtcCentimes: number; auPlusTard: string };
type Choix = { childId: string; enfant: string; stageGroupId: string; creneauIds: string[] };

const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const echeance = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" });
const dateCourte = (d: string) => d.split("-").reverse().join("/");
const primaire = "w-full rounded-lg bg-green-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50";
const api = (body: object, signal?: AbortSignal) => authFetch("/api/famille/assistant-demande-stage", {
  method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

export default function DemandeStageAssistant({ childId, enfant, stageGroupId, creneauIds }: Choix) {
  const [devis, setDevis] = useState<Devis | null>(null);
  const [accord, setAccord] = useState(false);
  const [demandeId, setDemandeId] = useState("");
  const [retiree, setRetiree] = useState(false);
  const [attente, setAttente] = useState(false);
  const [erreur, setErreur] = useState("");

  const [lecture, setLecture] = useState<"calcul" | "ok" | "indisponible">("calcul");
  const [etatTraite, setEtatTraite] = useState<"traitee" | "expiree" | null>(null);
  const creneaux = creneauIds.join(",");
  const lire = useCallback(async (signal?: AbortSignal) => {
    setLecture("calcul");
    try {
      const rep = await api({ action: "etat-demande", childId, stageGroupId, creneauIds: creneaux.split(",") }, signal);
      const data = await rep.json();
      if (signal?.aborted) return;
      if (!rep.ok || data.ok !== true) throw new Error();
      if (data.etat === "ouverte") setDemandeId(data.demandeId);
      else if (data.etat === "retiree") setRetiree(true);
      else if (data.etat === "traitee" || data.etat === "expiree") setEtatTraite(data.etat);
      setLecture("ok");
    } catch { if (!signal?.aborted) setLecture("indisponible"); }
  }, [childId, stageGroupId, creneaux]);
  useEffect(() => {
    const controller = new AbortController();
    void lire(controller.signal);
    return () => controller.abort();
  }, [lire]);

  async function agir(action: "devis" | "demander-inscription" | "retirer-demande") {
    if (attente) return;
    if (action === "demander-inscription" && (!devis || !accord || demandeId)) return;
    setAttente(true);
    setErreur("");
    try {
      const rep = await api(action === "retirer-demande" ? { action, demandeId } : {
        action, childId, stageGroupId, creneauIds,
        ...(action === "demander-inscription" && devis ? {
          titre: devis.titre, jours: devis.jours, prixTtcCentimes: devis.prixTtcCentimes,
          cgvVersion: CGV_STAGES_VERSION, cgvAcceptees: accord,
        } : {}),
      });
      const data = await rep.json();
      if (!rep.ok || data.ok !== true) {
        if (action === "retirer-demande") throw new Error("Le retrait n’a pas pu être confirmé.");
        if (data.raison === "connexion_requise" || data.raison === "non_autorise")
          throw new Error("Reconnectez-vous au compte vérifié de la famille.");
        if (action === "demander-inscription") { setDevis(null); setAccord(false); }
        throw new Error("Ce tarif ou ces créneaux doivent être vérifiés par le bureau. Aucune inscription n’a été confirmée.");
      }
      if (action === "devis") setDevis(data);
      else if (action === "demander-inscription") setDemandeId(data.demandeId);
      else setRetiree(true);
    } catch (e) {
      setErreur(e instanceof Error && e.name !== "SyntaxError" && !(e instanceof TypeError) ? e.message :
        "Impossible de vérifier le résultat. Vous pouvez réessayer sans créer de doublon.");
    } finally { setAttente(false); }
  }

  return (
    <section aria-label="Demande de stage par chèque" className="space-y-2 rounded-lg border border-emerald-300 bg-white p-3 text-sm">
      <p className="font-semibold text-green-900">Démo : demande d’inscription par chèque</p>
      {lecture === "calcul" ? <p role="status">Recherche de votre demande…</p> :
      lecture === "indisponible" ? <><p role="alert">Impossible de vérifier l’état de la demande.</p>
        <button type="button" className="underline" onClick={() => lire()}>Réessayer</button></> :
      etatTraite === "traitee" ? <p role="status">Demande traitée. Consultez <a className="underline" href="/espace-cavalier/factures">Mes factures</a> pour suivre la réservation.</p> :
      etatTraite === "expiree" ? <p role="status">La demande a expiré sans réservation. Contactez le bureau du club.</p> :
      retiree ? <p role="status">Demande retirée.</p> : demandeId ? <>
        <p role="status">Demande enregistrée. Aucune place n’est réservée ou confirmée pour le moment.</p>
        <button type="button" className="underline" disabled={attente} onClick={() => agir("retirer-demande")}>Retirer la demande</button>
      </> : devis ? <>
        <p><strong>{devis.titre}</strong> pour {enfant}</p>
        <ul className="list-disc pl-5">{[...devis.jours].sort((a, b) => a.date.localeCompare(b.date)).map(j =>
          <li key={j.id}>{dateCourte(j.date)} : {j.startTime} à {j.endTime}</li>)}</ul>
        <p>Total par chèque : <strong>{euros.format(devis.prixTtcCentimes / 100)}</strong>.</p>
        <p>Cette demande ne réserve pas de place. Si une place est retenue, le chèque intégral devra être reçu dans les 7 jours suivant la retenue et avant le {echeance.format(new Date(devis.auPlusTard))} (heure de Paris).</p>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={accord} disabled={attente} onChange={e => setAccord(e.target.checked)} />
          <span>J’accepte les <a href="/cgv" target="_blank" rel="noopener noreferrer" className="underline">conditions d’annulation</a> : {CGV_STAGES_COURT}</span>
        </label>
        <button type="button" className={primaire} disabled={!accord || attente} onClick={() => agir("demander-inscription")}>Demander l’inscription</button>
      </> : <button type="button" className={primaire} disabled={attente} onClick={() => agir("devis")}>Vérifier le tarif et les horaires</button>}
      {attente && <p role="status">Vérification en cours…</p>}
      {erreur && <p role="alert" className="text-red-700">{erreur}</p>}
    </section>
  );
}

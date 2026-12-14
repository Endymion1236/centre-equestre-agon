"use client";
import { useState } from "react";
import { authFetch } from "@/lib/auth-fetch";

export function VerifierAccesBureau() {
  const [etat,setEtat]=useState<"repos"|"verification"|"ok"|"interdit"|"ferme"|"erreur">("repos");
  async function verifier() {
    setEtat("verification");
    try {
      const rep=await authFetch("/api/admin/assistant-acces-bureau",{cache:"no-store"});
      if (!rep.ok) { setEtat(rep.status===401||rep.status===403 ? "interdit":rep.status===404?"ferme":"erreur"); return; }
      const data=await rep.json();
      setEtat(data.compteBureauVerifie===true && data.inscriptionOuverte===false?"ok":"erreur");
    } catch { setEtat("erreur"); }
  }
  const messages={repos:"",verification:"Vérification en cours…",
    ok:"Compte du bureau vérifié. L’inscription assistée est toujours fermée.",
    interdit:"Ce compte n’est pas autorisé pour le contrôle du bureau.",
    ferme:"La fenêtre de vérification est fermée.",erreur:"L’accès n’a pas pu être vérifié."};
  return <section className="space-y-4 rounded-xl border border-blue-200 bg-white p-5 text-slate-900">
    <h1 className="text-xl font-bold">Vérification de l’accès du bureau</h1>
    <p>Cette page ne consulte aucun dossier de cavalier et ne réserve aucune place.</p>
    <button type="button" onClick={verifier} disabled={etat==="verification"} className="rounded border border-blue-800 px-3 py-2">Vérifier mon accès</button>
    <p role="status">{messages[etat]}</p>
  </section>;
}

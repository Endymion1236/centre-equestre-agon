"use client";
import { useState } from "react";
import { authFetch } from "@/lib/auth-fetch";
import type { PointDepart } from "@/lib/point-depart-lecture";

export function DiagnosticPointDepart() {
  const [base,setBase]=useState<PointDepart|null>(null);
  const [rapport,setRapport]=useState("");
  const [charge,setCharge]=useState(false);
  async function relever() {
    setCharge(true);
    setRapport("");
    try {
      const rep=await authFetch("/api/admin/diagnostic-point-depart",{cache:"no-store"});
      if(!rep.ok) throw new Error();
      const d=await rep.json();
      const p:PointDepart=d.point;
      if(p?.schema!==1 || d.ouvertureAutorisee!==false) throw new Error();
      if(!base) {
        setBase(p);
        setRapport(`Repère de lecture : ${p.journal.nombre} écritures et ${p.clotures.nombre} ${p.clotures.nombre === 1 ? "clôture existante" : "clôtures existantes"}.`);
      } else {
        const ecarts:string[]=[];
        if (p.journal.empreinte!==base.journal.empreinte) ecarts.push("Le journal a changé.");
        else if(p.versionsJournal.empreinte!==base.versionsJournal.empreinte)
          ecarts.push("Des écritures ont changé de version, sans changement du contenu comptable comparé.");
        if(p.clotures.empreinte!==base.clotures.empreinte) ecarts.push("Les clôtures ont changé.");
        if(p.versionsCompteur.empreinte!==base.versionsCompteur.empreinte)
          ecarts.push("Le compteur de factures a changé.");
        setRapport(ecarts.length ? ecarts.join(" ")+" Repère à revoir." :
          "Aucun changement détecté depuis le repère. Ce contrôle n’autorise pas l’ouverture.");
      }
    } catch { setRapport("Contrôle indisponible : aucune conclusion."); }
    finally { setCharge(false); }
  }
  return <section aria-label="Point de départ comptable" className="mt-4 border-t pt-4 text-sm">
    <h3 className="font-semibold text-blue-800">Point de départ comptable</h3>
    <p>Lecture seule. Le repère reste dans cette page et ne crée aucune clôture ni inscription.</p>
    <button type="button" disabled={charge} onClick={relever}
      className="mt-2 rounded bg-blue-50 px-3 py-2 font-semibold text-blue-800 disabled:opacity-50">
      {base?"Comparer au repère":"Relever le point de départ"}
    </button>
    <p role="status">{charge?"Contrôle en cours…":rapport}</p>
  </section>;
}

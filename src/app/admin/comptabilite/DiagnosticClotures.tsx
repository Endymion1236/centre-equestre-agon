"use client";
import { useState } from "react";
import { authFetch } from "@/lib/auth-fetch";
import type { rapportClotures } from "@/lib/rapport-clotures";

type Rapport = Awaited<ReturnType<typeof rapportClotures>>;
const statut = (v: string) => v === "coherent" ? "Concorde" : v === "different" ? "Écart à examiner" : "Non vérifiable";

export function DiagnosticClotures() {
  const [rapport, setRapport] = useState<Rapport>();
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState("");
  async function verifier() {
    setEnCours(true);
    setErreur("");
    setRapport(undefined);
    try {
      const rep = await authFetch("/api/admin/diagnostic-clotures", { cache: "no-store" });
      if (!rep.ok) {
        setErreur(rep.status === 422 ? "Historique trop volumineux : aucun résultat partiel." : "Contrôle des clôtures indisponible.");
      } else setRapport(await rep.json());
    } catch { setErreur("Contrôle des clôtures indisponible."); }
    finally { setEnCours(false); }
  }
  return <section aria-label="Contrôle des clôtures" className="mt-4 border-t border-slate-200 pt-4 font-body text-sm">
    <button type="button" onClick={verifier} disabled={enCours}
      className="rounded-xl border border-blue-500 px-4 py-2 font-semibold text-blue-800 disabled:opacity-50">
      {enCours ? "Lecture en cours…" : "Contrôler les clôtures en lecture seule"}
    </button>
    {erreur && <p role="alert" className="mt-2 text-red-600">{erreur}</p>}
    {rapport && <div role="status" className="mt-3 space-y-3 text-slate-700">
      <p>{rapport.cloturesLues} clôture(s) · {rapport.ecrituresLues} écriture(s). Aucune modification.</p>
      <p className="text-xs">Une écriture de la même date qui ne figure pas dans la clôture n’est pas, à elle seule, une anomalie. La date de comparaison est celle de Paris.</p>
      {rapport.datesNonVerifiables > 0 && <p>Le comptage hors clôture n’est pas affiché : certaines écritures n’ont pas de date exploitable.</p>}
      <ul className="grid gap-2 sm:grid-cols-2">
        {rapport.lignes.map((l, i) => <li key={i} className="rounded-xl border border-slate-200 p-3">
          <h3 className="font-semibold">{l.date ? l.date.split("-").reverse().join("/") : "Date inconnue"} · {l.numero ? `Z ${l.numero}` : "Numéro inconnu"}</h3>
          <dl className="mt-1 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-xs">
            <dt>Écritures d’origine</dt><dd>{statut(l.contenu)}</dd>
            <dt>Empreinte de la clôture</dt><dd>{statut(l.sceau)}</dd>
            <dt>Lien avec la précédente</dt><dd>{statut(l.lien)}</dd>
            <dt>Même date, hors clôture</dt><dd>{l.nonInclus ?? "Non vérifiable"}</dd>
          </dl>
        </li>)}
      </ul>
    </div>}
  </section>;
}

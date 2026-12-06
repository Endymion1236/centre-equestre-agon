"use client";

import { useState } from "react";
import { authFetch } from "@/lib/auth-fetch";
import type { analyserLiensCaisse } from "@/lib/diagnostic-liens-caisse";

type Rapport = ReturnType<typeof analyserLiensCaisse>;
const compteurs: ReadonlyArray<[keyof Rapport, string]> = [
  ["signes", "Écritures avec empreinte"],
  ["sansEmpreinte", "Écritures sans empreinte"],
  ["ecartsAuTri", "Écarts dans l’ordre des dates"],
  ["autrePrecedentConnu", "Dont le précédent figure bien ailleurs dans le journal"],
  ["ecartsReferenceAbsente", "Dont le précédent référencé est introuvable"],
  ["ecartsSansPrecedent", "Dont aucun précédent n’est renseigné"],
  ["referencesAbsentes", "Références introuvables dans tout le journal"],
  ["racinesSansPrecedent", "Départs sans précédent"],
  ["parentsPartages", "Empreintes référencées par plusieurs écritures"],
  ["empreintesRepetees", "Empreintes présentes sur plusieurs écritures"],
  ["referencesAmbigues", "Écritures pointant vers une empreinte répétée"],
  ["autoLiens", "Écritures se référençant elles-mêmes"],
  ["lignesTerminalesDistinctes", "Empreintes distinctes sans successeur"],
];

export function DiagnosticLiensCaisse() {
  const [rapport, setRapport] = useState<Rapport>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function verifier() {
    setBusy(true);
    setError("");
    setRapport(undefined);
    try {
      const result = await authFetch("/api/admin/diagnostic-liens-caisse", { cache: "no-store" });
      if (!result.ok) {
        setError(result.status === 422 ? "Ce journal est trop volumineux pour ce diagnostic." : "Diagnostic indisponible.");
        return;
      }
      setRapport(await result.json());
    } catch {
      setError("Diagnostic indisponible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-4 border-t border-slate-200 pt-4 font-body text-sm" aria-label="Diagnostic des liens du journal">
      <button type="button" onClick={verifier} disabled={busy}
        className="rounded-xl border border-blue-500 px-4 py-2 font-semibold text-blue-800 disabled:opacity-50">
        {busy ? "Analyse en cours…" : "Distinguer les écarts de date et les liens manquants"}
      </button>
      {error && <p role="alert" className="mt-2 text-red-600">{error}</p>}
      {rapport && (
        <div role="status" className="mt-3 text-xs text-slate-700">
          <p>Lecture du journal entier. Aucun montant ni nom n’est affiché. Un écart de date ne prouve pas une suppression.</p>
          <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
            {compteurs.map(([cle, titre]) => <div key={cle} className="contents"><dt>{titre}</dt><dd>{rapport[cle]}</dd></div>)}
          </dl>
          <p className="mt-2">Ce diagnostic ne valide pas les empreintes et ne modifie aucune écriture.</p>
        </div>
      )}
    </section>
  );
}

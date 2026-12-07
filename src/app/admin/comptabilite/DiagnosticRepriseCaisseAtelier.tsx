"use client";
import { useState } from "react";
import { authFetch } from "@/lib/auth-fetch";

type Rapport = {
  contexte: "atelier" | "club";
  lignes: number; sansEmpreinte: number; empreintesInvalides: number; referencesAbsentes: number;
  ecartsAuTri: number; parentsPartages: number; empreintesRepetees: number; nonTotalisees: number; aClasser: number;
  totaux: { mois: string; nature: string; lignes: number; centimes: number }[];
};
const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const libelles: Record<string, string> = {
  argent: "Paiements en argent", avoir_ou_bon: "Avoirs et bons", apport_caisse: "Apports de caisse",
  versement_banque: "Versements en banque", a_classer: "À classer",
  cheque_differe: "Chèques différés", ancv_a_encaisser: "Chèques-vacances à encaisser",
  pass_sport_a_recevoir: "Pass’Sport à recevoir", remboursement: "Remboursements",
};
export function DiagnosticRepriseCaisseAtelier() {
  const [rapport, setRapport] = useState<Rapport>();
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState("");
  async function lancer() {
    setBusy(true); setErreur(""); setRapport(undefined);
    try {
      const r = await authFetch("/api/admin/diagnostic-reprise-caisse", { cache: "no-store" });
      if (!r.ok) { setErreur(r.status === 422 ? "Aucun bilan partiel n’est affiché." : "Contrôle indisponible."); return; }
      setRapport(await r.json());
    } catch { setErreur("Contrôle indisponible."); } finally { setBusy(false); }
  }
  return <section aria-label="Contrôle de reprise du journal" className="mt-4 border-t pt-4 text-sm">
    <button type="button" disabled={busy} onClick={lancer}>Contrôler le journal en lecture seule</button>
    {erreur && <p role="alert">{erreur}</p>}
    {rapport && <div role="status">
      <p>{rapport.contexte === "atelier" ? "Atelier fictif. " : ""}Aucune écriture modifiée. Ce diagnostic n’ouvre pas les inscriptions.</p>
      <p>{rapport.lignes} écritures lues · {rapport.sansEmpreinte} sans empreinte · {rapport.empreintesInvalides} empreintes invalides.</p>
      <p>{rapport.referencesAbsentes} liens introuvables · {rapport.ecartsAuTri} écarts de date.</p>
      <p>{rapport.parentsPartages} précédents partagés · {rapport.empreintesRepetees} empreintes répétées.</p>
      <p>{rapport.nonTotalisees} lignes non totalisées · {rapport.aClasser} lignes à classer.</p>
      <ul>{rapport.totaux.map((t) => <li key={t.mois + t.nature}>
        {t.mois} · {libelles[t.nature] ?? "À classer"} · {t.lignes} ligne(s) · {euros.format(t.centimes / 100)}
      </li>)}</ul>
    </div>}
  </section>;
}

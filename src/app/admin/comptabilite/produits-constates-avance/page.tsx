"use client";
/**
 * Produits constatés d'avance à une date de clôture (29/11/2026) : ventes de
 * l'exercice pour des prestations postérieures. Calcul : lib/produits-constates-avance.
 */
import { useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { authFetch } from "@/lib/auth-fetch";
import { csvPca, type EtatPca, type NaturePca } from "@/lib/produits-constates-avance";

const euros = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" });
const NATURES: { cle: NaturePca; libelle: string }[] = [
  { cle: "stage", libelle: "Stages" }, { cle: "seance", libelle: "Séances (cours, balades…)" },
  { cle: "forfait", libelle: "Forfaits annuels" }, { cle: "carte", libelle: "Cartes de séances" },
];

/** Prochain 30 juin (date de clôture de l'EARL). */
function prochaineCloture(d = new Date()): string {
  const y = d.getMonth() + 1 > 6 ? d.getFullYear() + 1 : d.getFullYear();
  return `${y}-06-30`;
}

export default function ProduitsConstatesAvancePage() {
  const { user, isAdmin } = useAuth();
  const [date, setDate] = useState(prochaineCloture());
  const [etat, setEtat] = useState<(EtatPca & { saisonsDeduites: number; nonDatees: number }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [erreur, setErreur] = useState("");

  const calculer = async () => {
    setBusy(true); setErreur("");
    try {
      const r = await authFetch(`/api/admin/produits-constates-avance?date=${date}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setEtat(d);
    } catch (e: any) { setErreur(e.message || String(e)); }
    setBusy(false);
  };
  const telecharger = () => {
    if (!etat) return;
    const blob = new Blob(["﻿" + csvPca({ ...etat, nonDatees: [] })], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `produits-constates-avance_${date}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (!user || !isAdmin) return <p className="p-6 text-sm text-gray-500">Réservé aux administrateurs.</p>;
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <div>
        <h1 className="font-display text-2xl font-bold text-blue-900">Produits constatés d&apos;avance</h1>
        <p className="text-sm text-gray-600">
          Ce qui a été vendu avant la clôture pour des séances, stages, forfaits ou cartes qui ont lieu après : à reporter sur l&apos;exercice suivant
          (compte 487, en HT). Mêmes ventes que le FEC, datées à leur émission. Le chiffre définitif se calcule le soir de la clôture ou après
          (les cartes se décomptent avec leur historique).
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-blue-500/10 bg-white p-4">
        <label className="text-sm">Date de clôture
          <input type="date" className="mt-1 block rounded-lg border border-gray-200 px-2 py-1.5 text-sm" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <button type="button" disabled={busy || !date} onClick={calculer} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? "Calcul…" : "Calculer"}
        </button>
        {etat && <button type="button" onClick={telecharger} className="rounded-lg bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700">Télécharger pour le cabinet (CSV)</button>}
        {erreur && <p className="w-full text-sm text-red-700">{erreur}</p>}
      </div>

      {etat && (
        <>
          <section className="rounded-xl border border-blue-500/10 bg-white p-4 space-y-2">
            <div className="flex flex-wrap items-baseline gap-x-6">
              <div className="text-3xl font-bold text-blue-900">{euros(etat.totalHT)} HT</div>
              <div className="text-sm text-gray-600">{euros(etat.totalTTC)} TTC · au {etat.dateCloture.split("-").reverse().join("/")}</div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {NATURES.map((n) => (
                <div key={n.cle} className="rounded-lg bg-blue-50/60 p-2 text-sm">
                  <div className="text-xs text-gray-600">{n.libelle}</div>
                  <div className="font-semibold text-blue-900">{euros(etat.totaux[n.cle].ht)}</div>
                  <div className="text-xs text-gray-500">{etat.totaux[n.cle].nombre} ligne{etat.totaux[n.cle].nombre > 1 ? "s" : ""}</div>
                </div>
              ))}
            </div>
            {etat.saisonsDeduites > 0 && <p className="text-xs text-amber-700">{etat.saisonsDeduites} commande(s) de forfait sans fiche forfait retrouvée : saison déduite de la date de la première séance ou de la vente. Vérifiez les forfaits de la saison suivante vendus en juin.</p>}
            {etat.nonDatees > 0 && <p className="text-xs text-gray-500">{etat.nonDatees} ligne(s) sans date de prestation (cotisations, licences, articles, bons cadeaux) : non reportées.</p>}
          </section>

          <section className="rounded-xl border border-blue-500/10 bg-white p-4">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-gray-500"><th className="py-1">Famille</th><th className="py-1">Facture</th><th className="py-1">Prestation</th><th className="py-1 text-right">HT vendu</th><th className="py-1 text-right">Reporté</th><th className="py-1 text-right">HT reporté</th></tr></thead>
                <tbody>
                  {etat.details.map((d, i) => (
                    <tr key={`${d.commandeId}-${i}`} className="border-t border-gray-100 align-top">
                      <td className="py-1">{d.famille}<div className="text-xs text-gray-400">{d.dateEmission.split("-").reverse().join("/")}</div></td>
                      <td className="py-1 text-xs">{d.facture || "—"}</td>
                      <td className="py-1">{d.libelle}<div className="text-xs text-gray-500">{d.explication}</div></td>
                      <td className="py-1 text-right">{euros(d.ht)}</td>
                      <td className="py-1 text-right">{Math.round(d.part * 100)} %</td>
                      <td className="py-1 text-right font-semibold">{euros(d.pcaHT)}</td>
                    </tr>
                  ))}
                  {!etat.details.length && <tr><td colSpan={6} className="py-3 text-center text-gray-500">Aucune vente à reporter à cette date.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

"use client";
/** Feuille de table du club qui accueille : juge et placeur de chaque club pour chaque session (règlement p. 4). */
import { useEffect, useState } from "react";
import { lireJournees, type HorairesRanges } from "@/lib/donnees";
import type { Club } from "@/moteur/preparation";
import { EPREUVES_2026_2027 } from "@/moteur/reglement";
import { feuilleTable, type Journee } from "@/moteur/journee";

const nomEpreuve = (id: string) => EPREUVES_2026_2027.find((e) => e.id === id)?.nom || id;

export default function FeuilleTable({ concoursId, h, clubs, pistes }: { concoursId: string; h: HorairesRanges; clubs: Club[]; pistes: number }) {
  const [journees, setJournees] = useState<Journee[] | null>(null);
  const [erreur, setErreur] = useState("");
  const charger = () => { lireJournees(concoursId).then(setJournees).catch((e) => setErreur(String(e?.message || e))); };
  useEffect(charger, [concoursId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!journees) return <p className="text-slate-500">{erreur || "Chargement…"}</p>;
  const lignes = feuilleTable(h.resultat.manches, journees);
  const nomClub = (id: string) => clubs.find((c) => c.id === id)?.nom || id;
  const manquants = lignes.reduce((n, l) => n + l.clubs.filter((c) => !c.juge || !c.placeur).length, 0);

  return (
    <div className="flex flex-col gap-3">
      <div className="pas-imprime flex flex-wrap items-center gap-2">
        <button type="button" onClick={charger} className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium shadow-sm transition hover:border-marine/30">Actualiser</button>
        <button type="button" onClick={() => window.print()} className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium shadow-sm transition hover:border-marine/30">🖨️ Imprimer</button>
        <span className={`text-sm ${manquants ? "text-amber-800" : "text-green-800"}`}>
          {manquants ? `Juge ou placeur pas encore nommé : ${manquants} fois (club et session).` : "✓ Tous les clubs ont nommé leurs juges et placeurs."}
        </span>
      </div>
      <p className="text-sm text-slate-600">Règlement : chaque club fournit un juge et un placeur pour chaque session où il court ; 2 points par jeu perdus tant qu&apos;ils ne sont pas à la table.</p>
      <h2 className="imprime-seul text-lg font-semibold">Feuille de table — juges et placeurs</h2>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-marine text-left text-white">
              <th className="p-2">Session</th><th className="p-2">Club</th><th className="p-2">Juge</th><th className="p-2">Placeur</th><th className="p-2">Présents</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((l) => l.clubs.map((c, i) => (
              <tr key={`${l.mancheId}-${c.clubId}`} className={`align-top ${i === l.clubs.length - 1 ? "border-b-2 border-slate-300" : "border-b border-slate-100"}`}>
                {i === 0 && (
                  <td rowSpan={l.clubs.length} className="p-2">
                    <b>{l.debut}</b>{pistes > 1 ? ` · piste ${l.piste}` : ""}<br />
                    <span className="text-slate-600">{l.epreuveIds.map(nomEpreuve).join(" + ")}{l.tour > 1 ? ` · tour ${l.tour}` : ""}</span>
                  </td>
                )}
                <td className="p-2 font-semibold">{nomClub(c.clubId)}</td>
                <td className={`p-2 ${c.juge ? "" : "text-red-700"}`}>{c.juge || "à nommer"}</td>
                <td className={`p-2 ${c.placeur ? "" : "text-red-700"}`}>{c.placeur || "à nommer"}</td>
                <td className="p-2">☐ juge &nbsp; ☐ placeur</td>
              </tr>
            )))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

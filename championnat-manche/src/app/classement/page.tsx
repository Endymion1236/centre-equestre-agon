"use client";
/** Classement du championnat : points de chaque équipe, épreuve par épreuve (public, sans connexion). */
import { useEffect, useState } from "react";
import { lireResultatsPublies } from "@/lib/donnees";
import { classementSaison, type ResultatsConcours } from "@/moteur/classement";
import { EPREUVES_2026_2027 } from "@/moteur/reglement";
import { Bandeau } from "@/components/ui";

export default function Classement() {
  const [res, setRes] = useState<ResultatsConcours[] | null>(null);
  const [erreur, setErreur] = useState("");
  useEffect(() => { lireResultatsPublies().then(setRes).catch((e) => setErreur(String(e?.message || e))); }, []);
  if (!res) return <p className="text-slate-500">{erreur || "Chargement…"}</p>;
  const classement = classementSaison(res);
  const noms: Record<string, string> = Object.assign({}, ...res.map((r) => r.nomsClubs || {}));
  const epreuves = EPREUVES_2026_2027.filter((e) => classement[e.id]?.length);
  const court = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

  return (
    <div className="flex flex-col gap-6">
      <Bandeau titre="🏆 Classement du championnat" sousTitre={`${res.length} concours aux résultats publiés · points du règlement : 10, 8, 7, 6…`} />
      {!epreuves.length && <p className="carte p-6 text-slate-600">Aucun résultat publié pour l&apos;instant.</p>}
      {epreuves.map((e) => (
        <section key={e.id} className="carte overflow-x-auto p-4">
          <h2 className="mb-2 text-2xl font-bold text-marine">{e.nom}</h2>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="p-1.5 sm:p-2">Rang</th><th className="p-1.5 sm:p-2">Équipe</th>
                {res.map((r) => <th key={r.concoursId} className="whitespace-nowrap p-1.5 text-right text-xs sm:p-2" title={r.nom}>{court(r.date)}</th>)}
                <th className="p-1.5 text-right sm:p-2">Total</th>
              </tr>
            </thead>
            <tbody>
              {classement[e.id].map((l) => (
                <tr key={l.cle} className={`border-t border-sable-fonce ${l.rang <= 3 ? "bg-ocre/5" : ""}`}>
                  <td className="p-1.5 font-bold sm:p-2">{l.rang === 1 ? "🥇" : l.rang === 2 ? "🥈" : l.rang === 3 ? "🥉" : l.rang}</td>
                  <td className="p-1.5 sm:p-2"><b>{l.equipe}</b> <span className="block text-xs text-slate-500 sm:inline sm:text-sm">{noms[l.clubId] || l.clubId}</span></td>
                  {res.map((r) => <td key={r.concoursId} className="p-1.5 text-right tabular-nums text-slate-600 sm:p-2">{l.parConcours[r.concoursId] ?? "—"}</td>)}
                  <td className="p-1.5 text-right text-lg font-bold tabular-nums text-marine sm:p-2">{l.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}

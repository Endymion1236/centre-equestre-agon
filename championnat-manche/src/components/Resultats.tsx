"use client";
/**
 * Résultats d'un concours : saisie des places par le club qui accueille (points
 * du règlement calculés à mesure), publication ; lecture pour tous une fois
 * publiés.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { enregistrerResultats, type HorairesRanges } from "@/lib/donnees";
import { lignesTriees, pointsDeLigne, verifierPlaces, type LigneResultat, type ResultatsConcours } from "@/moteur/classement";
import type { Club, Concours } from "@/moteur/preparation";
import { EPREUVES_2026_2027 } from "@/moteur/reglement";
import { bouton, boutonClair, ChampNombre } from "@/components/ui";

const nomEpreuve = (id: string) => EPREUVES_2026_2027.find((e) => e.id === id)?.nom || id;

/** Lignes de résultats : celles déjà saisies, complétées des équipes des horaires publiés. */
function lignesDepart(h: HorairesRanges | null, r: ResultatsConcours | null): LigneResultat[] {
  const deja = new Map((r?.lignes || []).map((l) => [l.equipeId, l]));
  const depuisHoraires = (h?.equipes || []).map((e) => deja.get(e.id) || { equipeId: e.id, epreuveId: e.epreuveId, clubId: e.clubId, equipe: e.nom, place: null });
  const ids = new Set(depuisHoraires.map((l) => l.equipeId));
  return [...depuisHoraires, ...(r?.lignes || []).filter((l) => !ids.has(l.equipeId))];
}

function TableauEpreuve({ lignes, epreuveId, nomClub, saisie, onPlace }: {
  lignes: LigneResultat[]; epreuveId: string; nomClub: (id: string) => string; saisie?: boolean; onPlace?: (equipeId: string, p: number | null) => void;
}) {
  const ls = saisie ? lignes.filter((l) => l.epreuveId === epreuveId) : lignesTriees(lignes, epreuveId);
  return (
    <section className="carte overflow-x-auto p-4">
      <h3 className="mb-2 text-xl font-bold text-marine">{nomEpreuve(epreuveId)}</h3>
      <table className="w-full border-collapse text-sm">
        <thead><tr className="text-left text-slate-500"><th className="p-2">Place</th><th className="p-2">Équipe</th><th className="p-2 text-right">Points</th></tr></thead>
        <tbody>
          {ls.map((l) => (
            <tr key={l.equipeId} className="border-t border-sable-fonce">
              <td className="p-2">{saisie
                ? <ChampNombre valeur={l.place} vide min={1} max={99} className="w-16 px-2 py-1 text-center" onChange={(p) => onPlace?.(l.equipeId, p)} />
                : <b>{l.place ?? "—"}</b>}</td>
              <td className="p-2"><b>{l.equipe}</b> <span className="text-slate-500">({nomClub(l.clubId)})</span></td>
              <td className="p-2 text-right font-semibold tabular-nums">{pointsDeLigne(l)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export default function Resultats({ concours, clubs, h, r, hote }: { concours: Concours; clubs: Club[]; h: HorairesRanges | null; r: ResultatsConcours | null; hote: boolean }) {
  const [lignes, setLignes] = useState<LigneResultat[]>(() => lignesDepart(h, r));
  const [modifie, setModifie] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => { if (!modifie) setLignes(lignesDepart(h, r)); }, [h, r, modifie]);
  const nomClub = (id: string) => clubs.find((c) => c.id === id)?.nom || r?.nomsClubs?.[id] || h?.nomsClubs?.[id] || id;
  const epreuves = concours.epreuves.map((e) => e.id).filter((id) => lignes.some((l) => l.epreuveId === id));

  if (!hote) {
    if (!r?.publie) return <p className="text-slate-500">Les résultats ne sont pas encore publiés.</p>;
    return <div className="flex flex-col gap-4">{epreuves.map((ep) => <TableauEpreuve key={ep} lignes={lignes} epreuveId={ep} nomClub={nomClub} />)}<Link href="/classement" className="self-start">🏆 Classement du championnat</Link></div>;
  }
  if (!lignes.length) return <p className="text-slate-500">Publiez d&apos;abord les horaires : les équipes à classer en viennent.</p>;

  const ranger = async (publie: boolean) => {
    const doc: ResultatsConcours = {
      concoursId: concours.id, nom: concours.nom, date: concours.date, publie, lignes,
      nomsClubs: Object.fromEntries(clubs.map((c) => [c.id, c.nom])),
    };
    try { await enregistrerResultats(doc); setModifie(false); setMessage(publie ? "Résultats publiés : ils comptent au classement du championnat." : "Résultats enregistrés (pas encore publiés)."); }
    catch (e: any) { setMessage(`Refusé : ${e?.message || e}`); }
  };
  const alertes = verifierPlaces(lignes).map((m) => m.replace(/^([a-z0-9-]+) :/, (_, id) => `${nomEpreuve(id)} :`));

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-slate-600">Place de chaque équipe dans son épreuve (deux ex aequo : même place). Points du règlement : 10, 8, 7, 6… ; une case vide = non classée.</p>
      {epreuves.map((ep) => (
        <TableauEpreuve key={ep} lignes={lignes} epreuveId={ep} nomClub={nomClub} saisie
          onPlace={(id, p) => { setLignes((ls) => ls.map((l) => (l.equipeId === id ? { ...l, place: p } : l))); setModifie(true); setMessage(""); }} />
      ))}
      {alertes.length > 0 && <ul className="flex flex-col gap-1">{alertes.map((a) => <li key={a} className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-sm text-amber-900">⚠️ {a}</li>)}</ul>}
      <div className={`flex flex-wrap items-center gap-2 ${modifie ? "sticky bottom-3" : ""}`}>
        <button type="button" onClick={() => void ranger(false)} className={boutonClair}>Enregistrer</button>
        <button type="button" onClick={() => void ranger(true)} className={`${bouton} shadow-lg`}>{r?.publie ? "Republier" : "📣 Publier les résultats"}</button>
        {r?.publie && <span className="text-sm text-green-800">✓ Publiés</span>}
      </div>
      {message && <p className="rounded-xl bg-blue-50 p-3 text-sm text-blue-900">{message}</p>}
    </div>
  );
}

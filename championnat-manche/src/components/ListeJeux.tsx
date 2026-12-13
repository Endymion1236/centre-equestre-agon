"use client";
/** Jeux du concours par épreuve (règlement : communiqués par le club qui accueille le mercredi qui précède). */
import type { Concours } from "@/moteur/preparation";
import { EPREUVES_2026_2027 } from "@/moteur/reglement";
import { listeJeux } from "@/moteur/suivi";

export function ListeJeux({ concours, replie = false }: { concours: Pick<Concours, "epreuves" | "jeux">; replie?: boolean }) {
  const lignes = concours.epreuves.map((e) => ({ id: e.id, nom: EPREUVES_2026_2027.find((x) => x.id === e.id)?.nom || e.id, jeux: listeJeux(concours.jeux?.[e.id]) })).filter((l) => l.jeux.length);
  if (!lignes.length) return null;
  const contenu = (
    <div className="grid gap-3 sm:grid-cols-2">
      {lignes.map((l) => (
        <div key={l.id} className="rounded-xl bg-sable/60 p-3">
          <div className="font-semibold text-marine">{l.nom}</div>
          <ol className="mt-1 list-decimal pl-5 text-sm">{l.jeux.map((j, i) => <li key={i}>{j}</li>)}</ol>
        </div>
      ))}
    </div>
  );
  return replie
    ? <details className="carte p-4"><summary className="cursor-pointer text-lg font-bold text-marine">🎯 Jeux du concours</summary><div className="mt-3">{contenu}</div></details>
    : <section className="carte p-4"><h3 className="mb-3 text-xl font-bold text-marine">🎯 Jeux du concours</h3>{contenu}</section>;
}

"use client";
/**
 * Zones en vacances scolaires sur la semaine affichée (30/11/2026), pour
 * organiser les stages. Règles et calendrier : lib/vacances-scolaires.
 */
import { prochainesVacances, vacancesDeLaSemaine, CALENDRIER_CONNU_JUSQUA, NOM_ZONE, type Zone } from "@/lib/vacances-scolaires";

export const COULEUR_ZONE: Record<Zone, string> = {
  A: "bg-amber-100 text-amber-900 border-amber-300",
  B: "bg-emerald-100 text-emerald-900 border-emerald-300",
  C: "bg-violet-100 text-violet-900 border-violet-300",
};

export function PastillesZones({ zones }: { zones: Zone[] }) {
  if (!zones.length) return null;
  return (
    <div className="mt-1 flex justify-center gap-0.5">
      {zones.map((z) => (
        <span key={z} title={`${NOM_ZONE[z]} en vacances`}
          className={`rounded border px-1 text-[9px] font-bold leading-tight ${COULEUR_ZONE[z]}`}>{z}</span>
      ))}
    </div>
  );
}

/** `jours` : les sept jours de la semaine affichée, ou un seul jour (vue jour). */
export default function BandeauVacances({ jours }: { jours: string[] }) {
  const periodes = vacancesDeLaSemaine(jours);
  const unJour = jours.length === 1;
  if (jours[0] > CALENDRIER_CONNU_JUSQUA) {
    return <p className="mb-3 rounded-xl bg-slate-50 px-3 py-2 font-body text-xs text-slate-500">Vacances scolaires : calendrier pas encore saisi pour cette période.</p>;
  }
  if (!periodes.length) {
    const p = prochainesVacances(jours[jours.length - 1], undefined, jours[0]);
    return (
      <p className="mb-3 rounded-xl bg-slate-50 px-3 py-2 font-body text-xs text-slate-600">
        🏫 Ni la zone B ni Paris en vacances {unJour ? "ce jour" : "cette semaine"}{p ? <> · prochaines : <b>{p.libelle}</b></> : null}
      </p>
    );
  }
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2 font-body text-xs">
      <span className="font-semibold text-slate-700">🏖️ Vacances scolaires :</span>
      {periodes.map((p) => (
        <span key={`${p.nom}-${p.zones.join()}-${p.debut}`} className={`rounded-lg border px-2 py-1 ${p.zones.length > 1 ? "border-blue-200 bg-blue-50 text-blue-900" : COULEUR_ZONE[p.zones[0]]}`}>
          <b>{p.libelle}</b>{!unJour && p.joursDansLaSemaine < 7 ? ` — ${p.joursDansLaSemaine} j cette semaine` : ""}
        </span>
      ))}
    </div>
  );
}

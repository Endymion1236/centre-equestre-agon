"use client";
/**
 * « Aller à une date » du planning, avec les vacances scolaires des zones
 * suivies colorées dans le mois (demande du 15/12/2026 : le calendrier du
 * navigateur ne pouvait pas les montrer). Grille : grilleMois de
 * lib/vacances-scolaires (testée).
 */
import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { CALENDRIER_SCOLAIRE, grilleMois, NOM_ZONE, ZONES_SUIVIES, type JourCalendrier } from "@/lib/vacances-scolaires";
import { toParisDateString } from "@/lib/date-local";

const JOURS = ["lu", "ma", "me", "je", "ve", "sa", "di"];
const FOND: Record<string, string> = { B: "#a7f3d0", C: "#ddd6fe", A: "#fde68a" };

function fondJour(j: JourCalendrier): React.CSSProperties | undefined {
  if (!j.zones.length) return undefined;
  if (j.zones.length === 1) return { background: FOND[j.zones[0]] };
  return { background: `linear-gradient(135deg, ${FOND[j.zones[0]]} 50%, ${FOND[j.zones[1]]} 50%)` };
}

export default function CalendrierVacances({ depart, jours = [], onChoisir }: {
  /** Jour qui fixe le mois ouvert (AAAA-MM-JJ). */
  depart: string;
  /** Jours affichés au planning, encadrés dans la grille. */
  jours?: string[];
  onChoisir: (date: Date) => void;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [mois, setMois] = useState({ annee: Number(depart.slice(0, 4)), mois: Number(depart.slice(5, 7)) });
  const boite = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ouvert) return;
    setMois({ annee: Number(depart.slice(0, 4)), mois: Number(depart.slice(5, 7)) });
    const fermer = (e: MouseEvent) => { if (boite.current && !boite.current.contains(e.target as Node)) setOuvert(false); };
    const echap = (e: KeyboardEvent) => { if (e.key === "Escape") setOuvert(false); };
    document.addEventListener("mousedown", fermer);
    document.addEventListener("keydown", echap);
    return () => { document.removeEventListener("mousedown", fermer); document.removeEventListener("keydown", echap); };
  }, [ouvert, depart]);

  const changerMois = (delta: number) => setMois(({ annee, mois: m }) => {
    const n = m + delta;
    return n < 1 ? { annee: annee - 1, mois: 12 } : n > 12 ? { annee: annee + 1, mois: 1 } : { annee, mois: n };
  });
  const aujourdHui = toParisDateString();
  const grille = grilleMois(mois.annee, mois.mois);
  const debutGrille = grille[0][0].jour;
  const finGrille = grille[grille.length - 1][6].jour;
  const fr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const veille = (d: string) => { const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); };
  const vacancesDuMois = CALENDRIER_SCOLAIRE
    .filter((p) => p.debut <= finGrille && p.reprise > debutGrille && p.zones.some((z) => ZONES_SUIVIES.includes(z)))
    .map((p) => ({ cle: `${p.nom}-${p.debut}-${p.zones.join("")}`, texte: `${p.nom} : ${fr(p.debut)} → ${fr(veille(p.reprise))}`, zones: p.zones.filter((z) => ZONES_SUIVIES.includes(z)), aConfirmer: p.aConfirmer }));
  const titre = new Date(Date.UTC(mois.annee, mois.mois - 1, 1, 12)).toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });

  return (
    <div ref={boite} className="relative">
      <button type="button" onClick={() => setOuvert((o) => !o)} title="Aller à une date"
        className="mt-0.5 flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-body text-[11px] text-slate-600 hover:border-blue-200 hover:bg-blue-50 cursor-pointer">
        <CalendarDays size={13} /> Aller à une date
      </button>
      {ouvert && (
        <div className="absolute left-1/2 z-40 mt-1 w-[272px] -translate-x-1/2 rounded-xl border border-slate-200 bg-white p-3 shadow-xl">
          <div className="mb-2 flex items-center justify-between">
            <button type="button" onClick={() => changerMois(-1)} aria-label="Mois précédent" className="rounded-lg border-none bg-transparent p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"><ChevronLeft size={16} /></button>
            <div className="font-body text-sm font-semibold capitalize text-blue-900">{titre}</div>
            <button type="button" onClick={() => changerMois(1)} aria-label="Mois suivant" className="rounded-lg border-none bg-transparent p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"><ChevronRight size={16} /></button>
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center">
            {JOURS.map((j) => <div key={j} className="py-1 font-body text-[10px] font-semibold text-slate-400">{j}</div>)}
            {grille.flat().map((j) => {
              const infobulle = j.zones.length ? `${j.vacances ?? "Vacances"} · ${j.zones.map((z) => NOM_ZONE[z]).join(" et ")}` : undefined;
              return (
                <button key={j.jour} type="button" title={infobulle} style={fondJour(j)}
                  onClick={() => { onChoisir(new Date(`${j.jour}T12:00:00`)); setOuvert(false); }}
                  className={`h-8 rounded-md border-0 font-body text-xs cursor-pointer hover:ring-2 hover:ring-blue-300
                    ${j.duMois ? "text-slate-800" : "text-slate-300"}
                    ${jours.includes(j.jour) ? "ring-1 ring-blue-400 font-semibold" : ""}
                    ${j.jour === aujourdHui ? "!bg-blue-600 !text-white font-bold" : j.zones.length ? "" : "bg-transparent"}`}>
                  {Number(j.jour.slice(8, 10))}
                </button>
              );
            })}
          </div>
          {vacancesDuMois.length > 0 && (
            <div className="mt-2 space-y-0.5 font-body text-[11px] text-slate-700">
              {vacancesDuMois.map((v) => (
                <div key={v.cle} className="flex items-center gap-1.5">
                  {v.zones.map((z) => <span key={z} className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: FOND[z] }} />)}
                  <span>{v.texte}{v.zones.length === 1 ? ` (${NOM_ZONE[v.zones[0]]})` : ""}{v.aConfirmer ? " · à confirmer" : ""}</span>
                </div>
              ))}
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-2 font-body text-[10px] text-slate-600">
            {ZONES_SUIVIES.map((z) => (
              <span key={z} className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded" style={{ background: FOND[z] }} />{NOM_ZONE[z]}</span>
            ))}
            <button type="button" onClick={() => { onChoisir(new Date(`${aujourdHui}T12:00:00`)); setOuvert(false); }}
              className="ml-auto border-none bg-transparent p-0 font-body text-[11px] font-semibold text-blue-600 cursor-pointer">Aujourd’hui</button>
          </div>
        </div>
      )}
    </div>
  );
}

"use client";
/** Petits éléments communs. */
import type { ReactNode } from "react";
import { Apparition, LigneAnimee, ListeAnimee, Rosette } from "./Animations";
import type { Concours } from "@/moteur/preparation";

export const STATUTS: Record<Concours["statut"], { libelle: string; classe: string }> = {
  inscriptions: { libelle: "Engagements ouverts", classe: "bg-green-100 text-green-800" },
  clos: { libelle: "Engagements clos", classe: "bg-slate-200 text-slate-700" },
  publie: { libelle: "Horaires publiés", classe: "bg-blue-100 text-blue-800" },
};

export function dateLongue(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

export const champ = "rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm outline-none transition focus:border-ocre focus:ring-4 focus:ring-ocre/20 disabled:bg-slate-50 disabled:text-slate-500";
export const bouton = "rounded-xl bg-marine px-5 py-2.5 font-semibold text-white shadow-md shadow-marine/20 transition hover:bg-marine-clair active:scale-[.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ocre/40 disabled:opacity-50 disabled:shadow-none";
export const boutonClair = "rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm transition hover:border-marine/30 hover:text-marine active:scale-[.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ocre/30 disabled:opacity-50";

export function Alertes({ alertes }: { alertes: { niveau: "bloquant" | "attention"; message: string }[] }) {
  if (!alertes.length) return <p className="rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-800">✓ Rien à signaler.</p>;
  return (
    <ListeAnimee className="flex flex-col">
      {alertes.map((a) => (
        <LigneAnimee key={`${a.niveau}|${a.message}`} className="overflow-hidden">
          <div className={`mb-1.5 rounded-xl border p-2.5 text-sm ${a.niveau === "bloquant" ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
            {a.niveau === "bloquant" ? "⛔ " : "⚠️ "}{a.message}
          </div>
        </LigneAnimee>
      ))}
    </ListeAnimee>
  );
}

/** Bandeau marine en tête de page, avec une rosette de concours en filigrane. */
export function Bandeau({ titre, sousTitre, droite, children }: { titre: ReactNode; sousTitre?: ReactNode; droite?: ReactNode; children?: ReactNode }) {
  return (
    <section className="relative overflow-hidden rounded-3xl bg-marine px-6 py-7 text-white sm:px-8">
      <div aria-hidden="true" className="absolute -right-16 -top-20 h-72 w-72 text-ocre opacity-25 sm:opacity-40"><Rosette className="h-full w-full" /></div>
      <div className="relative flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <Apparition><h1 className="text-4xl font-bold sm:text-5xl">{titre}</h1></Apparition>
          {sousTitre && <Apparition delai={0.08}><p className="mt-2 max-w-xl text-white/75">{sousTitre}</p></Apparition>}
          {children && <Apparition delai={0.16}>{children}</Apparition>}
        </div>
        {droite && <Apparition delai={0.2}>{droite}</Apparition>}
      </div>
    </section>
  );
}

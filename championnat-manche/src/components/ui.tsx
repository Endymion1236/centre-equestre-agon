/** Petits éléments communs. */
import type { ReactNode } from "react";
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
    <ul className="flex flex-col gap-1.5">
      {alertes.map((a, i) => (
        <li key={i} className={`rounded-xl border p-2.5 text-sm ${a.niveau === "bloquant" ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
          {a.niveau === "bloquant" ? "⛔ " : "⚠️ "}{a.message}
        </li>
      ))}
    </ul>
  );
}

/** Bandeau marine en tête de page, avec une rosette de concours en filigrane. */
export function Bandeau({ titre, sousTitre, droite, children }: { titre: ReactNode; sousTitre?: ReactNode; droite?: ReactNode; children?: ReactNode }) {
  return (
    <section className="relative overflow-hidden rounded-3xl bg-marine px-6 py-7 text-white sm:px-8">
      <svg aria-hidden="true" viewBox="0 0 200 200" className="absolute -right-16 -top-20 h-72 w-72 text-ocre opacity-25 sm:opacity-40">
        {[90, 74, 58, 42].map((r, i) => <circle key={r} cx="100" cy="100" r={r} fill="none" stroke="currentColor" strokeWidth={i % 2 ? 1.5 : 6} strokeDasharray={i % 2 ? "3 5" : undefined} />)}
      </svg>
      <div className="relative flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-4xl font-bold sm:text-5xl">{titre}</h1>
          {sousTitre && <p className="mt-2 max-w-xl text-white/75">{sousTitre}</p>}
          {children}
        </div>
        {droite}
      </div>
    </section>
  );
}

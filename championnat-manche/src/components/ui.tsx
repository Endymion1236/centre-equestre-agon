/** Petits éléments communs. */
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

export const champ = "rounded-lg border border-slate-300 bg-white px-3 py-2";
export const bouton = "rounded-lg bg-marine px-4 py-2 font-semibold text-white disabled:opacity-50";
export const boutonClair = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50";

export function Alertes({ alertes }: { alertes: { niveau: "bloquant" | "attention"; message: string }[] }) {
  if (!alertes.length) return <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800">✓ Rien à signaler.</p>;
  return (
    <ul className="flex flex-col gap-1.5">
      {alertes.map((a, i) => (
        <li key={i} className={`rounded-lg p-2.5 text-sm ${a.niveau === "bloquant" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}>
          {a.niveau === "bloquant" ? "⛔ " : "⚠️ "}{a.message}
        </li>
      ))}
    </ul>
  );
}

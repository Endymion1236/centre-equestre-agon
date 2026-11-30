"use client";
/**
 * Cockpit de l'année en cours (30/11/2026) : budget du projet face au réel,
 * poste par poste, mis à jour à chaque ouverture. Calcul : lib/cockpit-exercice.
 */
import type { Cockpit } from "@/lib/cockpit-exercice";

const euros = (n: number) => Math.round(n).toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const nomMois = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });

export interface ChiffresCockpit {
  exercice: string;
  dernierMoisClos: string;
  caRealise: number;
  caAnnuel: number;
  caPrevu: number;
  tendance: number | null;
  masseADate: number;
  masseReelle: number;
  moisMasse: number;
}

export function CockpitAnnee({ cockpit, chiffres, alimente, onAlimente }: {
  cockpit: Cockpit; chiffres: ChiffresCockpit; alimente: boolean; onAlimente: (v: boolean) => void;
}) {
  const t = cockpit.totaux;
  const couleur = (ecart: number, base: number) => (base > 0 && ecart > base * 0.1 ? "text-red-700 font-semibold" : ecart < -base * 0.1 ? "text-green-800" : "");
  return (
    <section className="rounded-xl border-2 border-blue-500/30 bg-white p-4 space-y-3">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-semibold text-blue-900">Cockpit {chiffres.exercice} — réel à fin {nomMois(chiffres.dernierMoisClos)} ({cockpit.moisEcoules}/12 mois)</h2>
          <p className="text-xs text-slate-500">
            Se met à jour tout seul : encaissements de la caisse, dépenses du tableau des opérations (HT), masse salariale saisie.
            Pour l&apos;année entière : le réel des mois écoulés + le budget des mois à venir (au calendrier des dépenses de 2025-2026).
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={alimente} onChange={(e) => onAlimente(e.target.checked)} />
          Le projet part de ces chiffres
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg bg-slate-50 p-3">
          <p className="text-xs text-slate-500">Chiffre d&apos;affaires HT</p>
          <p className="text-lg font-bold text-blue-900">{euros(chiffres.caRealise)} <span className="text-xs font-normal text-slate-500">encaissés</span></p>
          <p className="text-sm">Année estimée : <b>{euros(chiffres.caAnnuel)}</b> <span className={chiffres.caAnnuel < chiffres.caPrevu ? "text-red-700" : "text-green-800"}>({chiffres.caAnnuel >= chiffres.caPrevu ? "+" : ""}{euros(chiffres.caAnnuel - chiffres.caPrevu)} / prévu {euros(chiffres.caPrevu)})</span></p>
          {chiffres.tendance !== null && <p className="text-xs text-slate-500">Mois écoulés : {chiffres.tendance >= 1 ? "+" : ""}{Math.round((chiffres.tendance - 1) * 100)} % sur l&apos;an dernier.</p>}
        </div>
        <div className="rounded-lg bg-slate-50 p-3">
          <p className="text-xs text-slate-500">Dépenses de fonctionnement</p>
          <p className="text-lg font-bold text-blue-900">{euros(t.realise)} <span className="text-xs font-normal text-slate-500">payés (HT)</span></p>
          <p className="text-sm">À date : <span className={couleur(t.ecartADate, t.budgetADate)}>{t.ecartADate >= 0 ? "+" : ""}{euros(t.ecartADate)}</span> sur le budget · année : <b>{euros(t.annee)}</b> / {euros(t.budget)}</p>
        </div>
        <div className="rounded-lg bg-slate-50 p-3">
          <p className="text-xs text-slate-500">Salariés (masse salariale saisie)</p>
          <p className="text-lg font-bold text-blue-900">{euros(chiffres.masseReelle)} <span className="text-xs font-normal text-slate-500">sur {chiffres.moisMasse} mois</span></p>
          <p className="text-sm">Prévu à date : {euros(chiffres.masseADate)} <span className={couleur(chiffres.masseReelle - chiffres.masseADate, chiffres.masseADate)}>({chiffres.masseReelle >= chiffres.masseADate ? "+" : ""}{euros(chiffres.masseReelle - chiffres.masseADate)})</span></p>
          {chiffres.moisMasse < cockpit.moisEcoules && <p className="text-xs text-amber-800">Masse salariale non saisie pour {cockpit.moisEcoules - chiffres.moisMasse} mois.</p>}
        </div>
      </div>

      <details>
        <summary className="cursor-pointer text-sm text-blue-700">Dépenses poste par poste : budget, réel, année</summary>
        <div className="overflow-x-auto mt-2">
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-slate-500">
              <th className="text-left py-1">Poste</th><th className="text-right px-2">Budget de l&apos;année</th><th className="text-right px-2">Budget à date</th>
              <th className="text-right px-2">Réel à date</th><th className="text-right px-2">Écart</th><th className="text-right px-2">Année estimée</th>
            </tr></thead>
            <tbody>
              {cockpit.lignes.map((l) => (
                <tr key={l.id} className="border-t">
                  <td className="py-1 pr-2">{l.libelle}</td>
                  <td className="px-2 text-right tabular-nums">{euros(l.budget)}</td>
                  <td className="px-2 text-right tabular-nums text-slate-500">{euros(l.budgetADate)}</td>
                  <td className="px-2 text-right tabular-nums" title={l.estimeMoisNonTenus ? `Dont ${euros(l.estimeMoisNonTenus)} estimés pour les mois tenus par le cabinet` : undefined}>{euros(l.realise + l.estimeMoisNonTenus)}{l.estimeMoisNonTenus ? " ≈" : ""}</td>
                  <td className={`px-2 text-right tabular-nums ${couleur(l.ecartADate, l.budgetADate)}`}>{l.ecartADate >= 0 ? "+" : ""}{euros(l.ecartADate)}</td>
                  <td className="px-2 text-right tabular-nums font-semibold">{euros(l.annee)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-slate-500 mt-1">
          « ≈ » : juillet 2026 est tenu par le cabinet (dépenses dans l&apos;application depuis août) ; ce mois-là est estimé sur le budget.
          Une dépense qui part dans « Autres » n&apos;a pas de catégorie assez précise dans Dépenses. Rouge : plus de 10 % au-dessus du budget à date.
        </p>
      </details>
    </section>
  );
}

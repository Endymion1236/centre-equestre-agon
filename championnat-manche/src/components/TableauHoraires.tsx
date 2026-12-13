"use client";
/** Horaires d'un concours : manches par heure et par piste, bilan par club, fiche de mon club. */
import { ficheClub, type Club } from "@/moteur/preparation";
import { EPREUVES_2026_2027 } from "@/moteur/reglement";
import type { HorairesRanges } from "@/lib/donnees";
import { phraseRetard } from "@/moteur/direct";

const nomEpreuve = (id: string) => EPREUVES_2026_2027.find((e) => e.id === id)?.nom || id;

export function TableauHoraires({ h, clubs, monClubId }: { h: HorairesRanges; clubs: Club[]; monClubId?: string }) {
  const r = h.resultat;
  const equipe = new Map(h.equipes.map((e) => [e.id, e]));
  const nomClub = (id: string) => clubs.find((c) => c.id === id)?.nom || id;
  const pistes = Math.max(1, ...r.manches.map((m) => m.piste));
  const manches = [...r.manches].sort((a, b) => a.debut.localeCompare(b.debut) || a.piste - b.piste);
  const fiche = monClubId ? ficheClub(r, monClubId, h.equipes) : null;

  const retard = phraseRetard(h.retards);
  return (
    <div className="flex flex-col gap-6">
      {retard && <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 font-semibold text-amber-900">⏱️ {retard}</p>}
      {fiche && fiche.manches.length > 0 && (
        <section className="rounded-xl border-2 border-ocre/40 bg-white p-4">
          <h3 className="text-xl font-bold text-marine">Votre club — {nomClub(monClubId!)}</h3>
          {fiche.bilan && (
            <p className="mt-1 text-sm text-slate-700">
              Arrivée conseillée <b>{fiche.bilan.arrivee}</b> · première manche {fiche.bilan.premiere} · dernière {fiche.bilan.derniere}
              {fiche.bilan.retour && fiche.bilan.retour !== fiche.bilan.derniere ? ` · retour vers ${fiche.bilan.retour}` : ""} · {fiche.bilan.manches} session(s) : un juge et un placeur à fournir (à nommer dans « Ma journée »).
            </p>
          )}
          <ul className="mt-2 grid gap-1 text-sm">
            {fiche.manches.map((m) => (
              <li key={m.id}><b>{m.debut}</b>{pistes > 1 ? ` · piste ${m.piste}` : ""} · {m.categorieIds.map(nomEpreuve).join(" + ")}{m.tour > 1 ? ` (tour ${m.tour})` : ""} — {m.miennes.join(", ")}</li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h3 className="mb-2 text-xl font-bold text-marine">Ordre de passage {r.fin ? `· fin vers ${r.fin}` : ""}</h3>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-marine text-left text-white">
                <th className="p-2">Heure</th>{pistes > 1 && <th className="p-2">Piste</th>}<th className="p-2">Épreuve</th><th className="p-2">Équipes (ligne par ligne)</th>
              </tr>
            </thead>
            <tbody>
              {manches.map((m) => (
                <tr key={m.id} className="border-b border-slate-200 align-top odd:bg-white even:bg-sable/40">
                  <td className="whitespace-nowrap p-2 font-semibold">{m.debut}–{m.fin}</td>
                  {pistes > 1 && <td className="p-2">{m.piste}</td>}
                  <td className="p-2">{m.categorieIds.map(nomEpreuve).join(" + ")}{m.tour > 1 ? ` · tour ${m.tour}` : ""}<span className="text-slate-500"> · manche {m.numero}</span></td>
                  <td className="p-2">
                    <ol className="list-decimal pl-5">
                      {m.equipeIds.map((id) => {
                        const e = equipe.get(id);
                        const mienne = e && e.clubId === monClubId;
                        return <li key={id} className={mienne ? "font-semibold text-ocre" : ""}>{e?.nom || id} <span className="text-slate-500">({nomClub(e?.clubId || "")})</span></li>;
                      })}
                    </ol>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h3 className="mb-2 text-xl font-bold text-marine">Par club</h3>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead><tr className="bg-slate-100 text-left"><th className="p-2">Club</th><th className="p-2">Trajet</th><th className="p-2">Arrivée</th><th className="p-2">1re manche</th><th className="p-2">Dernière</th><th className="p-2">Juge + placeur</th></tr></thead>
            <tbody>
              {[...r.clubs].sort((a, b) => (a.premiere || "").localeCompare(b.premiere || "")).map((b) => (
                <tr key={b.clubId} className="border-b border-slate-200">
                  <td className="p-2 font-semibold">{nomClub(b.clubId)}</td>
                  <td className="p-2">{h.trajets[b.clubId] != null ? `${h.trajets[b.clubId]} min` : "—"}</td>
                  <td className="p-2">{b.arrivee || "—"}</td><td className="p-2">{b.premiere || "—"}</td><td className="p-2">{b.derniere || "—"}</td>
                  <td className="p-2">{b.manches} session(s)</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

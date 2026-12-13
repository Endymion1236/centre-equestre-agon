"use client";
/**
 * « Ma journée » : pour chaque session du club, juge et placeur ; pour chaque
 * passage, préparation, échauffement, passage, et qui s'en occupe. Récapitulatif
 * par personne, alertes, impression.
 */
import { useEffect, useMemo, useState } from "react";
import { useSession } from "@/lib/session";
import { enregistrerJournee, lireEngagement, lireJournee, type HorairesRanges } from "@/lib/donnees";
import type { Club, Concours, Engagement } from "@/moteur/preparation";
import { EPREUVES_2026_2027 } from "@/moteur/reglement";
import { lignesJournee, occupations, parPersonne, verifierJournee, type Journee } from "@/moteur/journee";
import { Alertes, bouton, champ, ChampNombre } from "@/components/ui";
import { exporterHorairesClub } from "@/moteur/pont";
import { Cascade, CascadeElement } from "@/components/Animations";

const nomEpreuve = (id: string) => EPREUVES_2026_2027.find((e) => e.id === id)?.nom || id;

function Role({ label, valeur, onChange, liste }: { label: string; valeur?: string; onChange: (v: string) => void; liste: string }) {
  return (
    <label className="flex min-w-0 flex-col gap-0.5 text-xs text-slate-600">
      {label}
      <input list={liste} value={valeur || ""} onChange={(e) => onChange(e.target.value)} placeholder="—" className={`${champ} px-2 py-1.5 text-sm text-slate-900`} />
    </label>
  );
}

export default function MaJournee({ concours, club, h }: { concours: Concours; club: Club; h: HorairesRanges }) {
  const { email } = useSession();
  const [eng, setEng] = useState<Engagement | null>(null);
  const [j, setJ] = useState<Journee | null>(null);
  const [modifie, setModifie] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    setEng(null); setJ(null);
    Promise.all([lireEngagement(concours.id, club.id), lireJournee(concours.id, club.id)])
      .then(([e, jr]) => { setEng(e); setJ(jr); }).catch((e) => setMessage(String(e?.message || e)));
  }, [concours.id, club.id]);

  const sessions = useMemo(() => (eng && j ? lignesJournee(h.resultat.manches, eng, concours.echauffementMin, j.prepaMin) : []), [eng, j, h, concours.echauffementMin]);
  const alertes = useMemo(() => (j ? verifierJournee(sessions, j) : []), [sessions, j]);
  const personnes = useMemo(() => (j ? parPersonne(occupations(sessions, j)) : []), [sessions, j]);
  if (!eng || !j) return <p className="text-slate-500">{message || "Chargement…"}</p>;
  if (!sessions.length) return <p className="text-slate-500">Aucune équipe de {club.nom} dans les horaires publiés.</p>;

  const liste = `${club.id}-gens`;
  const noms = [...new Set([...eng.equipes.flatMap((q) => q.cavaliers.map((c) => c.nom.trim())), ...personnes.map((p) => p.personne)].filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  const maj = (n: Journee) => { setJ(n); setModifie(true); setMessage(""); };
  const enregistrer = async () => {
    try { await enregistrerJournee(concours.id, j, email); setModifie(false); setMessage("Journée enregistrée : le club qui accueille voit vos juges et placeurs."); }
    catch (e: any) { setMessage(`Enregistrement refusé : ${e?.message || e}`); }
  };

  return (
    <div className="flex flex-col gap-5">
      <datalist id={liste}>{noms.map((n) => <option key={n} value={n} />)}</datalist>
      <div className="pas-imprime flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm text-slate-600">
          Préparation avant l&apos;échauffement (min)
          <ChampNombre valeur={j.prepaMin} min={0} max={120} onChange={(v) => { if (v != null) maj({ ...j, prepaMin: v }); }} className="w-24" />
        </label>
        <span className="text-sm text-slate-500">Échauffement : {concours.echauffementMin} min avant chaque passage.</span>
        <button type="button" onClick={() => window.print()} className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium shadow-sm transition hover:border-marine/30">🖨️ Imprimer</button>
        <button type="button" title="À coller dans « Coller les horaires du championnat » du logiciel du club"
          onClick={() => { navigator.clipboard?.writeText(exporterHorairesClub(sessions, concours)).then(() => setMessage("Horaires copiés : collez-les dans le logiciel du club (organisation du concours).")).catch(() => setMessage("Copie impossible sur cet appareil.")); }}
          className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium shadow-sm transition hover:border-marine/30">📋 Copier pour le logiciel du club</button>
      </div>
      <h2 className="imprime-seul text-lg font-semibold">{club.nom} — ma journée</h2>

      <Cascade className="flex flex-col gap-5">
      {sessions.map((s) => {
        const r = j.sessions[s.cle] || {};
        return (
          <CascadeElement key={s.mancheId}><section className="break-inside-avoid carte p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-xl font-bold text-marine">{s.debut}–{s.fin} · {s.epreuveIds.map(nomEpreuve).join(" + ")}{s.tour > 1 ? ` · tour ${s.tour}` : ""}</h3>
              {concours.pistes > 1 && <span className="text-sm text-slate-500">piste {s.piste}</span>}
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg bg-sable/60 p-2">
              <Role label="Juge (à la table)" valeur={r.juge} liste={liste} onChange={(v) => maj({ ...j, sessions: { ...j.sessions, [s.cle]: { ...r, juge: v } } })} />
              <Role label="Placeur de matériel" valeur={r.placeur} liste={liste} onChange={(v) => maj({ ...j, sessions: { ...j.sessions, [s.cle]: { ...r, placeur: v } } })} />
            </div>
            {s.passages.map((p) => {
              const rp = j.passages[p.cle] || {};
              const set = (champ: "echauffement" | "coach" | "facteur", v: string) => maj({ ...j, passages: { ...j.passages, [p.cle]: { ...rp, [champ]: v } } });
              return (
                <div key={p.cle} className="mt-3 border-t border-slate-100 pt-3">
                  <div className="font-semibold">{p.equipe}</div>
                  <div className="mt-1 flex flex-wrap gap-x-4 text-sm">
                    <span>🧽 Préparation <b>{p.prepa}</b></span><span>🔥 Échauffement <b>{p.echauffement}</b></span><span>🏁 Passage <b>{p.debut}</b></span>
                  </div>
                  <div className="mt-1 text-sm text-slate-600">
                    {p.cavaliers.map((c, i) => <span key={i} className="mr-3 inline-block">{c}{p.poneys[i] ? <span className="text-slate-400"> · {p.poneys[i]}</span> : ""}</span>)}
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    <Role label="Échauffement" valeur={rp.echauffement} liste={liste} onChange={(v) => set("echauffement", v)} />
                    <Role label="Coach" valeur={rp.coach} liste={liste} onChange={(v) => set("coach", v)} />
                    <Role label="Facteur" valeur={rp.facteur} liste={liste} onChange={(v) => set("facteur", v)} />
                  </div>
                </div>
              );
            })}
          </section></CascadeElement>
        );
      })}
      </Cascade>

      <section>
        <h3 className="mb-2 text-xl font-bold text-marine">Vérification</h3>
        <Alertes alertes={alertes} />
      </section>

      <section className="break-inside-avoid">
        <h3 className="mb-2 text-xl font-bold text-marine">Qui fait quoi, à quelle heure</h3>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <tbody>
              {personnes.map((p) => (
                <tr key={p.personne} className="border-b border-slate-200 align-top">
                  <td className="whitespace-nowrap p-2 font-semibold">{p.personne}</td>
                  <td className="p-2">{p.taches.map((t, i) => <div key={i}>{t.quoi}</div>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className={`pas-imprime flex items-center gap-3 ${modifie ? "sticky bottom-3" : ""}`}>
        <button type="button" disabled={!modifie} onClick={() => void enregistrer()} className={`${bouton} shadow-lg`}>Enregistrer ma journée</button>
        {modifie && <span className="text-sm text-amber-800">Modifications non enregistrées</span>}
      </div>
      {message && <p className="pas-imprime rounded-lg bg-blue-50 p-3 text-sm text-blue-900">{message}</p>}
    </div>
  );
}

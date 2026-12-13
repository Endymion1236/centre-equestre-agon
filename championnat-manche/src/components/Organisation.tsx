"use client";
/**
 * Club qui accueille (et coordinateurs) : réglages du concours, épreuves
 * ouvertes, trajets, engagements reçus, calcul, retouches et publication.
 */
import { useEffect, useMemo, useState } from "react";
import { enregistrerHoraires, enregistrerPaiements, lireEngagements, lireHoraires, lirePaiements, majConcours, type HorairesRanges } from "@/lib/donnees";
import { calculerHoraires, entreeMoteur, lignesDesPistes, montantsClub, taillesDesPistes, nomsLisibles, trajetsDuConcours, verifierClub, type Club, type Concours, type Engagement, type EpreuveOuverte } from "@/moteur/preparation";
import { enHeure, enMinutes, verifierHoraires } from "@/moteur/horaires";
import { EPREUVES_2026_2027 } from "@/moteur/reglement";
import { suiviEngagements, type Paiements } from "@/moteur/suivi";
import { Alertes, bouton, boutonClair, champ, ChampNombre } from "@/components/ui";
import { TableauHoraires } from "@/components/TableauHoraires";
import { notifier } from "@/lib/notifier";

function Nombre({ label, valeur, onChange, min = 0, max = 999 }: { label: string; valeur: number; onChange: (n: number) => void; min?: number; max?: number }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-slate-600">{label}</span>
      <ChampNombre valeur={valeur} min={min} max={max} onChange={(n) => { if (n != null) onChange(n); }} />
    </label>
  );
}

/** Petit nombre réglé au doigt : − valeur +. */
function Compteur({ label, valeur, onChange, min = 1, max = 10, unite }: { label: string; valeur: number; onChange: (n: number) => void; min?: number; max?: number; unite?: (n: number) => string }) {
  const btn = "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-xl font-semibold text-marine shadow-sm transition hover:border-marine/30 active:scale-95 disabled:opacity-30";
  return (
    <div className="flex flex-col gap-1 text-sm">
      <span className="text-slate-600">{label}</span>
      <div className="flex items-center gap-2">
        <button type="button" aria-label={`${label} : moins`} disabled={valeur <= min} onClick={() => onChange(Math.max(min, valeur - 1))} className={btn}>−</button>
        <span className="min-w-[4.5rem] text-center text-lg font-semibold tabular-nums">{valeur}{unite ? <span className="ml-1 text-sm font-normal text-slate-500">{unite(valeur)}</span> : null}</span>
        <button type="button" aria-label={`${label} : plus`} disabled={valeur >= max} onClick={() => onChange(Math.min(max, valeur + 1))} className={btn}>+</button>
      </div>
    </div>
  );
}

/** Pistes du concours et lignes de chacune (elles peuvent différer selon la place). */
function PistesEtLignes({ c, onChange }: { c: Concours; onChange: (p: Partial<Concours>) => void }) {
  const lignes = lignesDesPistes(c);
  const dims = Array.from({ length: c.pistes }, (_, i) => c.dimensionsPistes?.[i] || {});
  const poser = (pistes: number, liste: number[]) => {
    const l = Array.from({ length: pistes }, (_, i) => liste[i] ?? liste[liste.length - 1] ?? c.lignes);
    const d = Array.from({ length: pistes }, (_, i) => c.dimensionsPistes?.[i] || { longueur: null, largeur: null });
    onChange({ pistes, lignesParPiste: l, lignes: Math.max(...l), dimensionsPistes: d });
  };
  const poserDim = (i: number, cote: "longueur" | "largeur", v: number | null) =>
    onChange({ dimensionsPistes: dims.map((d, k) => ({ longueur: d.longueur ?? null, largeur: d.largeur ?? null, ...(k === i ? { [cote]: v } : {}) })) });
  const tailles = taillesDesPistes(c);
  const distinctes = [...new Set(tailles)].sort((a, b) => a - b);
  const rangs = c.pistes > 1 && distinctes.length > 1 ? tailles.map((t) => distinctes.indexOf(t)) : null;
  return (
    <div className="carte col-span-2 flex flex-col gap-3 p-4 sm:col-span-4">
      <Compteur label="Nombre de pistes" valeur={c.pistes} min={1} max={6} onChange={(n) => poser(n, lignes)} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {lignes.map((n, i) => (
          <div key={i} className="flex flex-col gap-2 rounded-xl bg-sable/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="titre text-xl font-bold text-marine">Piste {i + 1}</span>
              {rangs && <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-slate-600">{rangs[i] === distinctes.length - 1 ? "la plus grande · les grands" : rangs[i] === 0 ? "la plus petite · les jeunes" : "moyenne"}</span>}
            </div>
            <Compteur label="Lignes" valeur={n} min={1} max={10} unite={(v) => (v > 1 ? "lignes" : "ligne")}
              onChange={(v) => poser(c.pistes, lignes.map((x, k) => (k === i ? v : x)))} />
            <div className="flex flex-col gap-1 text-sm">
              <span className="text-slate-600">Dimensions (mètres)</span>
              <div className="flex items-center gap-2">
                <ChampNombre valeur={dims[i].longueur ?? null} vide min={5} max={300} placeholder="long." className="w-20 text-center" onChange={(v) => poserDim(i, "longueur", v)} />
                <span className="text-slate-400">×</span>
                <ChampNombre valeur={dims[i].largeur ?? null} vide min={5} max={300} placeholder="larg." className="w-20 text-center" onChange={(v) => poserDim(i, "largeur", v)} />
                {dims[i].longueur && dims[i].largeur ? <span className="text-xs text-slate-500">{dims[i].longueur! * dims[i].largeur!} m²</span> : null}
              </div>
            </div>
          </div>
        ))}
      </div>
      {c.pistes > 1 && (
        <p className="text-xs text-slate-500">
          Une manche ne va que sur une piste qui a assez de lignes pour toutes ses équipes. Les plus jeunes (Série 5, poussins…) vont de préférence sur la plus petite piste et
          les grands (juniors, club, indice 1, élite) sur la plus grande, sans trop allonger la journée. La taille se lit sur les dimensions quand elles sont remplies pour
          toutes les pistes, sinon sur le nombre de lignes.
        </p>
      )}
    </div>
  );
}

function Heure({ label, valeur, onChange }: { label: string; valeur: string; onChange: (h: string) => void }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-slate-600">{label}</span>
      <input type="time" step={300} value={valeur} onChange={(e) => onChange(e.target.value)} className={champ} />
    </label>
  );
}

function Reglages({ c, onChange }: { c: Concours; onChange: (p: Partial<Concours>) => void }) {
  const ouverte = (id: string) => c.epreuves.find((e) => e.id === id);
  const majEpreuve = (id: string, p: Partial<EpreuveOuverte>) => onChange({ epreuves: c.epreuves.map((e) => (e.id === id ? { ...e, ...p } : e)) });
  const basculer = (id: string) => {
    if (ouverte(id)) { onChange({ epreuves: c.epreuves.filter((e) => e.id !== id) }); return; }
    const r = EPREUVES_2026_2027.find((e) => e.id === id)!;
    const ordre = EPREUVES_2026_2027.map((e) => e.id);
    onChange({ epreuves: [...c.epreuves, { id, dureeMin: r.dureeMin, passagesParEquipe: 1 }].sort((a, b) => ordre.indexOf(a.id) - ordre.indexOf(b.id)) });
  };
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="col-span-2 flex flex-col gap-1 text-sm"><span className="text-slate-600">Nom</span><input value={c.nom} onChange={(e) => onChange({ nom: e.target.value })} className={champ} /></label>
        <label className="flex flex-col gap-1 text-sm"><span className="text-slate-600">Date</span><input type="date" value={c.date} onChange={(e) => onChange({ date: e.target.value })} className={champ} /></label>
        <label className="flex flex-col gap-1 text-sm"><span className="text-slate-600">Limite d&apos;engagement</span><input type="date" value={c.dateLimite || ""} onChange={(e) => onChange({ dateLimite: e.target.value })} className={champ} /></label>
        <PistesEtLignes c={c} onChange={onChange} />
        <Compteur label="Participations max. par cavalier" valeur={c.maxParticipations ?? 3} min={1} max={6} onChange={(n) => onChange({ maxParticipations: n })} />
        <Compteur label="Manches max. par poney" valeur={c.maxPassagesPoney} min={1} max={6} onChange={(n) => onChange({ maxPassagesPoney: n })} />
        <Heure label="Première manche" valeur={c.debut} onChange={(h) => onChange({ debut: h })} />
        <Heure label="Pause : début" valeur={c.pause?.debut || ""} onChange={(h) => onChange({ pause: h ? { debut: h, fin: c.pause?.fin || h } : null })} />
        <Heure label="Pause : fin" valeur={c.pause?.fin || ""} onChange={(h) => onChange({ pause: c.pause ? { ...c.pause, fin: h } : null })} />
        <Heure label="Départ des clubs au plus tôt" valeur={c.departAuPlusTot} onChange={(h) => onChange({ departAuPlusTot: h })} />
        <Nombre label="Échauffement (min)" valeur={c.echauffementMin} max={120} onChange={(n) => onChange({ echauffementMin: n })} />
        <Nombre label="Repos d'un poney (min)" valeur={c.reposPoneyMin} max={240} onChange={(n) => onChange({ reposPoneyMin: n })} />
        <Nombre label="Installation à l'arrivée (min)" valeur={c.installationMin} max={180} onChange={(n) => onChange({ installationMin: n })} />
      </div>
      <div>
        <h4 className="mb-1 font-semibold text-marine">Épreuves ouvertes</h4>
        <p className="mb-2 text-xs text-slate-500">Un même « groupe » (ex. A) = épreuves courues dans les mêmes manches, chacune classée à part.</p>
        <div className="grid gap-1.5">
          {EPREUVES_2026_2027.map((r) => {
            const o = ouverte(r.id);
            return (
              <div key={r.id} className={`grid grid-cols-[1fr_auto] items-center gap-2 rounded-lg p-2 sm:grid-cols-[1fr_6.5rem_6rem_6.5rem] ${o ? "bg-white shadow-sm" : "bg-slate-100 text-slate-500"}`}>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!o} onChange={() => basculer(r.id)} className="h-5 w-5" />{r.nom}</label>
                {o ? <>
                  <label className="flex items-center gap-1 text-xs">durée<ChampNombre valeur={o.dureeMin} min={10} max={120} onChange={(v) => { if (v != null) majEpreuve(r.id, { dureeMin: v }); }} className="w-16 px-2 py-1" /></label>
                  <label className="flex items-center gap-1 text-xs">tours<ChampNombre valeur={o.passagesParEquipe} min={1} max={4} onChange={(v) => { if (v != null) majEpreuve(r.id, { passagesParEquipe: v }); }} className="w-14 px-2 py-1" /></label>
                  <label className="flex items-center gap-1 text-xs">groupe<input value={o.groupe || ""} maxLength={3} onChange={(e) => majEpreuve(r.id, { groupe: e.target.value.toUpperCase() })} className={`${champ} w-12 px-2 py-1`} /></label>
                </> : <span />}
              </div>
            );
          })}
        </div>
      </div>
      <details className="carte p-4">
        <summary className="cursor-pointer font-semibold text-marine">🎯 Jeux du concours (règlement : à communiquer le mercredi qui précède)</summary>
        <p className="mt-2 text-xs text-slate-500">Un jeu par ligne. Dès l&apos;enregistrement des réglages, chaque club et la page des familles les voient.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {c.epreuves.map((e) => (
            <label key={e.id} className="flex flex-col gap-1 text-sm">
              <span className="font-semibold">{EPREUVES_2026_2027.find((x) => x.id === e.id)?.nom || e.id}</span>
              <textarea rows={4} value={c.jeux?.[e.id] || ""} placeholder={"Slalom\nDrapeaux\nBouteilles…"}
                onChange={(ev) => onChange({ jeux: { ...(c.jeux || {}), [e.id]: ev.target.value } })} className={champ} />
            </label>
          ))}
        </div>
      </details>
    </div>
  );
}

/** Suivi des engagements : montants, règlements, clubs qui n'ont rien engagé. */
function SuiviEngagements({ concoursId, clubs, engagements }: { concoursId: string; clubs: Club[]; engagements: Engagement[] }) {
  const [paiements, setPaiements] = useState<Paiements | null>(null);
  const [relance, setRelance] = useState("");
  useEffect(() => { lirePaiements(concoursId).then(setPaiements).catch(() => setPaiements({ clubs: {} })); }, [concoursId]);
  const s = suiviEngagements(clubs, engagements, paiements);
  const cocher = async (clubId: string, paye: boolean) => {
    const p: Paiements = { clubs: { ...(paiements?.clubs || {}), [clubId]: { paye, le: paye ? new Date().toISOString() : null } } };
    setPaiements(p);
    await enregistrerPaiements(concoursId, p).catch(() => {});
  };
  return (
    <div className="carte overflow-x-auto p-4">
      <table className="w-full min-w-[30rem] border-collapse text-sm">
        <thead><tr className="text-left text-slate-500"><th className="p-2">Club</th><th className="p-2">Équipes</th><th className="p-2">Paires</th><th className="p-2">Montant</th><th className="p-2">Réglé</th></tr></thead>
        <tbody>
          {s.lignes.map((l) => (
            <tr key={l.clubId} className="border-t border-sable-fonce">
              <td className="p-2 font-semibold">{l.nom}</td><td className="p-2">{l.equipes}</td><td className="p-2">{l.paires}</td><td className="p-2 tabular-nums">{l.total} €</td>
              <td className="p-2"><label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={l.paye} onChange={(e) => void cocher(l.clubId, e.target.checked)} />{l.paye ? "oui" : "non"}</label></td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr className="border-t-2 border-marine/30 font-semibold"><td className="p-2">Total</td><td className="p-2">{s.totaux.equipes}</td><td className="p-2">{s.totaux.paires}</td><td className="p-2 tabular-nums">{s.totaux.du} €</td><td className="p-2 tabular-nums">{s.totaux.regle} € réglés</td></tr></tfoot>
      </table>
      <p className="mt-2 text-sm text-slate-600">Reste à encaisser : <b>{s.totaux.du - s.totaux.regle} €</b> · à reverser pour la finale : <b>{s.totaux.reversement} €</b>.</p>
      {s.sansEngagement.length > 0 && (
        <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-amber-800">
          <span>Pas encore engagés : {s.sansEngagement.join(", ")}.</span>
          <button type="button" onClick={() => void notifier("relance", concoursId).then((n) => setRelance(n.message))} className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-sm font-medium text-amber-900">📧 Les relancer par email</button>
          {relance && <span className="text-slate-700">{relance}</span>}
        </div>
      )}
    </div>
  );
}

function Trajets({ c, clubs, onChange }: { c: Concours; clubs: Club[]; onChange: (p: Partial<Concours>) => void }) {
  const calcules = trajetsDuConcours({ ...c, trajetsManuels: {} }, clubs);
  return (
    <div className="grid gap-1.5">
      {clubs.map((k) => {
        const manuel = c.trajetsManuels?.[k.id];
        return (
          <div key={k.id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="w-48 font-semibold">{k.nom}</span>
            <ChampNombre valeur={manuel ?? calcules[k.id]} min={0} max={300} className="w-20 px-2 py-1"
              onChange={(n) => { const t = { ...(c.trajetsManuels || {}) }; if (n != null) t[k.id] = n; else delete t[k.id]; onChange({ trajetsManuels: t }); }} /> min
            <span className="text-xs text-slate-500">{manuel != null ? "corrigé à la main" : k.lat == null && k.id !== c.clubHoteId ? "commune inconnue : 60 min par défaut" : "estimé"}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function Organisation({ concours, clubs }: { concours: Concours; clubs: Club[] }) {
  const [c, setC] = useState(concours);
  const [sale, setSale] = useState(false);
  const [engagements, setEngagements] = useState<Engagement[] | null>(null);
  const [h, setH] = useState<HorairesRanges | null>(null);
  const [calcul, setCalcul] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => { if (!sale) setC(concours); }, [concours, sale]);
  const recharger = () => { lireEngagements(concours.id).then(setEngagements).catch((e) => setMessage(String(e?.message || e))); };
  useEffect(() => { recharger(); lireHoraires(concours.id).then(setH); }, [concours.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const changer = (p: Partial<Concours>) => { setC({ ...c, ...p }); setSale(true); };
  const enregistrerReglages = async () => {
    const { id, ...reste } = c;
    try { await majConcours(id, reste); setSale(false); setMessage("Réglages enregistrés."); } catch (e: any) { setMessage(`Refusé : ${e?.message || e}`); }
  };
  const statut = async (s: Concours["statut"]) => { await majConcours(c.id, { statut: s }); setC({ ...c, statut: s }); };

  const nomClub = (id: string) => clubs.find((k) => k.id === id)?.nom || id;
  const engages = (engagements || []).filter((e) => e.equipes.length);

  const generer = () => {
    if (!engagements) return;
    setCalcul(true); setMessage("");
    setTimeout(() => {
      try {
        const resultat = calculerHoraires(c, clubs, engagements);
        const ouvertes = new Set(c.epreuves.map((e) => e.id));
        setH({
          resultat, publie: false, calculeLe: new Date().toISOString(), publieLe: null,
          trajets: trajetsDuConcours(c, clubs),
          equipes: engagements.flatMap((g) => g.equipes.filter((q) => ouvertes.has(q.epreuveId)).map((q) => ({ id: `${g.clubId}/${q.id}`, nom: q.nom, clubId: g.clubId, epreuveId: q.epreuveId }))),
        });
      } catch (e: any) { setMessage(`Calcul impossible : ${e?.message || e}`); }
      setCalcul(false);
    }, 30);
  };

  // Retouche : déplacer une manche (heure, piste), puis contrôle complet.
  const retoucher = (id: string, p: { debut?: string; piste?: number }) => {
    if (!h) return;
    const manches = h.resultat.manches.map((m) => {
      if (m.id !== id) return m;
      const duree = (enMinutes(m.fin) ?? 0) - (enMinutes(m.debut) ?? 0);
      const debut = p.debut ?? m.debut;
      const d = enMinutes(debut);
      return { ...m, ...p, debut, fin: d == null ? m.fin : enHeure(d + duree) };
    });
    setH({ ...h, publie: false, resultat: { ...h.resultat, manches } });
  };
  const controle = useMemo(() => {
    if (!h || !engagements) return [];
    const e = entreeMoteur(c, clubs, engagements);
    return verifierHoraires(h.resultat, e.equipes, e.clubs, e.regles).map((a) => ({ ...a, message: nomsLisibles(a.message, engagements, clubs) }));
  }, [h, engagements, c, clubs]);

  const ranger = async (publier: boolean) => {
    if (!h) return;
    if (publier && controle.some((a) => a.niveau === "bloquant") && !confirm("Le contrôle signale des problèmes bloquants. Publier quand même ?")) return;
    const r: HorairesRanges = {
      ...h, publie: publier, publieLe: publier ? new Date().toISOString() : null,
      nomsClubs: Object.fromEntries(clubs.map((k) => [k.id, k.nom])),
      concours: { nom: c.nom, date: c.date, lieu: clubs.find((k) => k.id === c.clubHoteId)?.nom || "", pistes: c.pistes },
    };
    try {
      await enregistrerHoraires(c.id, r); setH(r);
      if (publier) await statut("publie");
      setMessage(publier ? "Horaires publiés : chaque club les voit sur son écran." : "Horaires enregistrés (non publiés).");
      if (publier) { const n = await notifier("publication", c.id); setMessage(`Horaires publiés : chaque club les voit sur son écran. ${n.ok ? `${n.envoyes} club(s) prévenu(s) par email.` : n.message}`); }
    } catch (e: any) { setMessage(`Refusé : ${e?.message || e}`); }
  };

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-slate-600">Engagements :</span>
        <button type="button" disabled={c.statut === "inscriptions"} onClick={() => void statut("inscriptions")} className={boutonClair}>Rouvrir</button>
        <button type="button" disabled={c.statut !== "inscriptions"} onClick={() => void statut("clos")} className={boutonClair}>Clore</button>
      </section>

      <section>
        <h3 className="mb-3 text-2xl font-bold text-marine">Réglages du concours</h3>
        <Reglages c={c} onChange={changer} />
        <h4 className="mb-2 mt-5 font-semibold text-marine">Temps de trajet jusqu&apos;au concours</h4>
        <Trajets c={c} clubs={clubs} onChange={changer} />
        <button type="button" disabled={!sale} onClick={() => void enregistrerReglages()} className={`${bouton} mt-4`}>Enregistrer les réglages</button>
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-2xl font-bold text-marine">Engagements reçus</h3>
          <button type="button" onClick={recharger} className={boutonClair}>Actualiser</button>
        </div>
        {engagements !== null && <div className="mb-3"><SuiviEngagements concoursId={concours.id} clubs={clubs} engagements={engagements} /></div>}
        {engagements === null ? <p className="text-slate-500">Chargement…</p> : !engages.length ? <p className="text-slate-500">Aucun engagement pour l&apos;instant.</p> : (
          <div className="grid gap-2">
            {engages.map((e) => {
              const m = montantsClub(e);
              const al = verifierClub(c, e);
              return (
                <details key={e.clubId} className="carte p-3">
                  <summary className="cursor-pointer text-sm">
                    <b>{nomClub(e.clubId)}</b> · {m.equipes} équipe(s), {m.paires} paire(s) · {m.total} €
                    {al.some((a) => a.niveau === "bloquant") ? <span className="ml-2 text-red-700">⛔ à corriger</span> : al.length ? <span className="ml-2 text-amber-700">⚠️</span> : null}
                  </summary>
                  <ul className="mt-2 text-sm">
                    {e.equipes.map((q) => <li key={q.id}>{EPREUVES_2026_2027.find((x) => x.id === q.epreuveId)?.nom} — <b>{q.nom}</b> : {q.cavaliers.filter((x) => x.nom).map((x) => x.nom).join(", ")} / {q.poneys.filter(Boolean).join(", ")}</li>)}
                  </ul>
                  <div className="mt-2"><Alertes alertes={al} /></div>
                </details>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <h3 className="mb-2 text-2xl font-bold text-marine">Horaires</h3>
        {sale && <p className="mb-2 text-sm text-amber-800">Enregistrez d&apos;abord les réglages modifiés.</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={calcul || !engages.length} onClick={generer} className={bouton}>{calcul ? "Calcul en cours…" : h ? "Recalculer les horaires" : "Générer les horaires"}</button>
          {h && <button type="button" onClick={() => void ranger(false)} className={boutonClair}>Enregistrer sans publier</button>}
          {h && <button type="button" onClick={() => void ranger(true)} className={boutonClair}>📣 Publier</button>}
          {h && <button type="button" onClick={() => window.print()} className={boutonClair}>🖨️ Imprimer</button>}
        </div>
        {h && (
          <div className="mt-4 flex flex-col gap-4">
            <p className="text-sm text-slate-600">{h.publie ? `Publiés le ${new Date(h.publieLe || "").toLocaleString("fr-FR")}.` : "Pas encore publiés : seuls le club qui accueille et les coordinateurs les voient."}</p>
            <div><h4 className="mb-1 font-semibold text-marine">Contrôle</h4><Alertes alertes={[...h.resultat.alertes.filter((a) => !controle.some((b) => b.message === a.message)), ...controle]} /></div>
            <details className="pas-imprime carte p-3">
              <summary className="cursor-pointer text-sm font-semibold">Retoucher une manche (heure, piste)</summary>
              <div className="mt-2 grid gap-1">
                {[...h.resultat.manches].sort((a, b) => a.debut.localeCompare(b.debut)).map((m) => (
                  <div key={m.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <input type="time" step={300} value={m.debut} onChange={(e) => retoucher(m.id, { debut: e.target.value })} className={`${champ} px-2 py-1`} />
                    {c.pistes > 1 && <select value={m.piste} onChange={(e) => retoucher(m.id, { piste: Number(e.target.value) })} className={`${champ} px-2 py-1`}>{Array.from({ length: c.pistes }, (_, i) => <option key={i} value={i + 1}>piste {i + 1} ({lignesDesPistes(c)[i]} lignes)</option>)}</select>}
                    <span>{m.categorieIds.map((id) => EPREUVES_2026_2027.find((x) => x.id === id)?.nom || id).join(" + ")} · manche {m.numero}{m.tour > 1 ? ` · tour ${m.tour}` : ""}</span>
                  </div>
                ))}
              </div>
            </details>
            <TableauHoraires h={h} clubs={clubs} />
          </div>
        )}
      </section>
      {message && <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900">{message}</p>}
    </div>
  );
}

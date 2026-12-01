"use client";
/**
 * Projet à trois ans (30/11/2026) : embauches, investissements, impôt et MSA,
 * EARL à l'impôt sur le revenu comparée à l'impôt sur les sociétés.
 * Calcul : lib/projet-trois-ans (pur, testé). Données : /api/admin/projet-trois-ans.
 */
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { authFetch } from "@/lib/auth-fetch";
import {
  coutSalarie, detailEmprunts, HYPOTHESES_DEFAUT, mensualite, projeter,
  POSTES_DEPENSES_2026,
  type Embauche, type HypothesesProjet, type Investissement, type PosteDepense,
} from "@/lib/projet-trois-ans";

import { cockpitExercice } from "@/lib/cockpit-exercice";
import { BILAN_2025_2026, PREVISIONS_2026_2027, REFERENCE_MENSUELLE_2024_2025, REFERENCE_MENSUELLE_2025_2026, estimerExercice } from "@/lib/estimation-exercice";
import { DEBUT_DEPENSES_APPLICATION } from "@/lib/estimation-exercice-dates";
import { chargerDonneesExercice, exerciceEnCours, type DonneesExercice } from "../prevision-msa/donnees-exercice";
import { CockpitAnnee } from "./Cockpit";

const endpoint = "/api/admin/projet-trois-ans";
const euros = (n: number) => Math.round(n).toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const carte = "rounded-xl border border-blue-500/10 bg-white p-4 space-y-3";
const champ = "w-full rounded-lg border border-gray-200 px-2 py-1.5 text-sm";
const libelleChamp = "block text-xs font-semibold text-slate-600";

function Nombre({ label, valeur, onChange, aide, pas = 100 }: { label: string; valeur: number; onChange: (n: number) => void; aide?: string; pas?: number }) {
  return (
    <label className="block">
      <span className={libelleChamp}>{label}</span>
      <input type="number" step={pas} className={champ} value={Number.isFinite(valeur) ? valeur : 0} onChange={(e) => onChange(Number(e.target.value))} />
      {aide && <span className="block text-[11px] text-slate-400 mt-0.5">{aide}</span>}
    </label>
  );
}

function LigneTableau({ libelle, valeurs, gras, rouge, aide }: { libelle: string; valeurs: number[]; gras?: boolean; rouge?: (n: number) => boolean; aide?: string }) {
  return (
    <tr className={gras ? "font-semibold border-t" : ""}>
      <td className="py-1 pr-3 text-slate-700" title={aide}>{libelle}{aide && <span className="text-slate-400"> ⓘ</span>}</td>
      {valeurs.map((v, i) => <td key={i} className={`py-1 px-2 text-right tabular-nums ${rouge?.(v) ? "text-red-700" : ""}`}>{euros(v)}</td>)}
    </tr>
  );
}

/** Dépenses de fonctionnement poste par poste (bilan 2026), chacune avec sa hausse. */
function PostesDepenses({ postes, hausseGenerale, onChange }: { postes: PosteDepense[]; hausseGenerale: number; onChange: (p: PosteDepense[]) => void }) {
  const maj = (id: string, champ: keyof PosteDepense, v: unknown) => onChange(postes.map((p) => (p.id === id ? { ...p, [champ]: v } : p)));
  const total = postes.reduce((s, p) => s + (Number(p.montant) || 0), 0);
  return (
    <section className={carte}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h2 className="font-semibold text-blue-900">Dépenses de fonctionnement (2026-2027)</h2>
          <p className="text-xs text-slate-500">Départ : le compte de résultat du bilan 2026, poste par poste. Hausse vide = hausse générale ({hausseGenerale} %/an). Personnel, ta MSA, amortissements et intérêts sont calculés à part.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="text-xs text-slate-600 underline" onClick={() => onChange(POSTES_DEPENSES_2026.map((p) => ({ ...p })))}>Reprendre le bilan 2026</button>
          <button type="button" className="text-xs font-semibold text-white bg-blue-500 px-3 py-1.5 rounded-lg"
            onClick={() => onChange([...postes, { id: `p${Date.now()}`, libelle: "Nouvelle dépense", montant: 0, hausse: null }])}>+ Ajouter un poste</button>
        </div>
      </div>
      <div className="divide-y">
        {postes.map((p) => (
          <div key={p.id} className="grid grid-cols-12 gap-2 items-center py-1.5">
            <input className={`${champ} col-span-12 sm:col-span-6`} value={p.libelle} onChange={(e) => maj(p.id, "libelle", e.target.value)} title={p.comptes ? `Comptes ${p.comptes}` : undefined} />
            <input type="number" step={100} className={`${champ} col-span-5 sm:col-span-3 text-right`} value={p.montant} onChange={(e) => maj(p.id, "montant", Number(e.target.value))} aria-label={`Montant ${p.libelle}`} />
            <input type="number" step={0.5} placeholder={`${hausseGenerale} %`} className={`${champ} col-span-4 sm:col-span-2 text-right`} value={p.hausse ?? ""}
              onChange={(e) => maj(p.id, "hausse", e.target.value === "" ? null : Number(e.target.value))} aria-label={`Hausse ${p.libelle}`} title="Hausse par an (%)" />
            <button type="button" className="col-span-3 sm:col-span-1 text-xs text-red-600 underline" onClick={() => onChange(postes.filter((x) => x.id !== p.id))}>Retirer</button>
          </div>
        ))}
      </div>
      <p className="text-sm font-semibold text-right">Total : {euros(total)}</p>
    </section>
  );
}

/** Emprunts prêt par prêt : capital remboursé par exercice, capital restant (tableau du cabinet au 30/06/2026). */
function BlocEmprunts({ h, interets }: { h: HypothesesProjet; interets: number[] }) {
  const d = detailEmprunts(h);
  const fin = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;
  return (
    <section className={carte}>
      <div>
        <h2 className="font-semibold text-blue-900">Emprunts</h2>
        <p className="text-xs text-slate-500">
          Capital remboursé chaque exercice, prêt par prêt (tableau des emprunts du bilan 2026 ; ≈ : remboursement réparti mois par mois jusqu&apos;à la dernière échéance).
          Les nouveaux emprunts viennent des investissements « payés par emprunt ».
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-xs text-slate-500">
            <th className="text-left py-1 pr-2">Prêt</th><th className="text-right px-2">Fin</th><th className="text-right px-2">Restant au 30/06/2026</th>
            {h.annees.map((a) => <th key={a} className="text-right px-2">Remboursé {a - 1}-{a}</th>)}
            <th className="text-right px-2">Restant au 30/06/{h.annees[h.annees.length - 1]}</th>
          </tr></thead>
          <tbody>
            {d.lignes.map((l) => (
              <tr key={l.nom} className={`border-t ${l.capitalFin === 0 && !l.nouveau ? "text-slate-400" : ""}`}>
                <td className="py-1 pr-2">{l.nom}</td>
                <td className="px-2 text-right">{fin(l.fin)}</td>
                <td className="px-2 text-right tabular-nums">{l.nouveau ? "—" : euros(l.capitalDebut)}</td>
                {l.parExercice.map((v, i) => <td key={i} className="px-2 text-right tabular-nums">{v ? euros(v) : "—"}</td>)}
                <td className="px-2 text-right tabular-nums font-semibold">{l.capitalFin ? euros(l.capitalFin) : "soldé"}</td>
              </tr>
            ))}
            <tr className="border-t font-semibold">
              <td className="py-1 pr-2" colSpan={2}>Total</td>
              <td className="px-2 text-right tabular-nums">{euros(d.capitalDebut)}</td>
              {d.totalParExercice.map((v, i) => <td key={i} className="px-2 text-right tabular-nums">{euros(v)}</td>)}
              <td className="px-2 text-right tabular-nums">{euros(d.capitalFin)}</td>
            </tr>
            <tr className="text-slate-600">
              <td className="py-1 pr-2" colSpan={3}>Intérêts (dans le résultat)</td>
              {interets.map((v, i) => <td key={i} className="px-2 text-right tabular-nums">{euros(v)}</td>)}
              <td />
            </tr>
            <tr className="text-slate-600">
              <td className="py-1 pr-2" colSpan={3}>Total à payer à la banque (capital + intérêts)</td>
              {d.totalParExercice.map((v, i) => <td key={i} className="px-2 text-right tabular-nums">{euros(v + (interets[i] ?? 0))}</td>)}
              <td />
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default function ProjetTroisAnsPage() {
  const { user, isAdmin } = useAuth();
  const [h, setH] = useState<HypothesesProjet>(HYPOTHESES_DEFAUT);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [detailDepenses, setDetailDepenses] = useState(false);
  /** Immobilisations déjà payées, lues dans Dépenses (jamais enregistrées avec le projet). */
  const [achats, setAchats] = useState<Investissement[]>([]);
  /** Chiffres réels de l'exercice en cours (mêmes sources que le point trimestriel). */
  const enCours = useMemo(() => exerciceEnCours(), []);
  const [reel, setReel] = useState<DonneesExercice | null>(null);
  const [erreurReel, setErreurReel] = useState("");

  useEffect(() => {
    if (!user || !isAdmin) return;
    authFetch(endpoint).then(async (r) => {
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setH(d.hypotheses);
      setAchats(Array.isArray(d.achats) ? d.achats : []);
      if (d.achats === null) setMessage("Les achats déjà faits n'ont pas pu être lus dans Dépenses.");
    }).catch((e) => setMessage(`Lecture impossible : ${e.message}`));
  }, [user, isAdmin]);

  useEffect(() => {
    if (!user || !isAdmin) return;
    chargerDonneesExercice(enCours.anneeFin, enCours.dernierMoisClos).then(setReel).catch((e) => setErreurReel(e.message || String(e)));
  }, [user, isAdmin, enCours]);

  const enregistrer = async () => {
    setBusy(true); setMessage("");
    try {
      const r = await authFetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(h) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setH(d.hypotheses); setMessage("Hypothèses enregistrées.");
    } catch (e: any) { setMessage(`Enregistrement impossible : ${e.message}`); }
    setBusy(false);
  };

  const maj = <K extends keyof HypothesesProjet>(cle: K, v: HypothesesProjet[K]) => setH((x) => ({ ...x, [cle]: v }));
  const majTrois = (cle: "amortissementsExistants" | "epargnePrecaution", i: number, v: number) =>
    setH((x) => ({ ...x, [cle]: x[cle].map((y, j) => (j === i ? v : y)) }));
  const majEmbauche = (id: string, champ: keyof Embauche, v: unknown) =>
    setH((x) => ({ ...x, embauches: x.embauches.map((e) => (e.id === id ? { ...e, [champ]: v } : e)) }));
  const majInvest = (id: string, champ: keyof Investissement, v: unknown) =>
    setH((x) => ({ ...x, investissements: x.investissements.map((e) => (e.id === id ? { ...e, [champ]: v } : e)) }));

  // Cockpit : seulement quand l'exercice en cours est le premier du projet.
  const cockpitActif = !!reel && enCours.anneeFin === h.annees[0];
  const estimation = useMemo(() => cockpitActif ? estimerExercice({
    exercice: enCours.exercice, dernierMoisClos: enCours.dernierMoisClos, donnees: reel!.donnees, encaisseN1: reel!.encaisseN1,
    reference: BILAN_2025_2026, depensesDepuis: DEBUT_DEPENSES_APPLICATION, aidesEmploi: 0,
    referenceMensuelle: REFERENCE_MENSUELLE_2025_2026, referenceMensuelleN2: REFERENCE_MENSUELLE_2024_2025,
    previsions: enCours.exercice === "2026-2027" ? PREVISIONS_2026_2027 : undefined,
  }) : null, [cockpitActif, reel, enCours]);
  const cockpit = useMemo(() => cockpitActif ? cockpitExercice({
    anneeFin: enCours.anneeFin, dernierMoisClos: enCours.dernierMoisClos, depensesDepuis: DEBUT_DEPENSES_APPLICATION,
    postes: h.postesDepenses, reels: reel!.parPoste,
  }) : null, [cockpitActif, reel, enCours, h.postesDepenses]);
  const chiffresCockpit = useMemo(() => {
    if (!cockpit || !estimation || !reel) return null;
    const ecoules = cockpit.moisEcoules;
    const moisMasse = reel.parPoste.filter((x) => x.mois <= enCours.dernierMoisClos && x.mois >= `${enCours.anneeFin - 1}-07` && x.masse > 0);
    // Prévu à date sur les seuls mois où la masse salariale est saisie : salariés listés + occasionnels.
    const masseADate = moisMasse.reduce((s, m) => s + h.embauches.filter((e) => e.debut <= m.mois).reduce((t, e) => t + coutSalarie(e.netMensuel, e.quotite).coutMensuel, 0) + h.personnelActuel / 12, 0);
    return {
      exercice: enCours.exercice, dernierMoisClos: enCours.dernierMoisClos, caRealise: estimation.caRealise, caAnnuel: estimation.caAnnuel, caPrevu: h.caBase,
      tendance: estimation.tendance, masseADate, masseReelle: moisMasse.reduce((s, m) => s + m.masse, 0), moisMasse: moisMasse.length, ecoules,
    };
  }, [cockpit, estimation, reel, enCours, h.embauches, h.personnelActuel, h.caBase]);
  const alimente = h.alimenterAnneeEnCours && !!cockpit && !!estimation;
  const p = useMemo(() => projeter({
    ...h,
    ...(alimente ? { caBase: estimation!.caAnnuel, postesDepenses: cockpit!.postesAlimentes } : {}),
    investissements: [...h.investissements, ...achats],
  }), [h, achats, alimente, estimation, cockpit]);
  const achatsExercice = achats.filter((a) => a.date >= "2026-07" && a.date <= "2027-06").reduce((s, a) => s + a.montant, 0);
  const ex = p.exercices;
  const col = (f: (e: (typeof ex)[number]) => number) => ex.map(f);

  if (!isAdmin) return null;
  return (
    <div className="max-w-6xl mx-auto p-4 space-y-4">
      <div>
        <h1 className="font-display text-2xl font-bold text-blue-900">Projet à trois ans</h1>
        <p className="text-sm text-slate-600">
          Embaucher, investir, payer le juste impôt : ce que le club peut se permettre sur les trois prochains exercices (clos au 30 juin),
          à partir du bilan 2025-2026 et du tableau des emprunts du cabinet. Tous les montants sont des estimations (≈) à valider avec le cabinet.
        </p>
      </div>

      {erreurReel && <p className="text-sm text-red-700">Chiffres réels de l&apos;année illisibles : {erreurReel}</p>}
      {!reel && !erreurReel && <p className="text-sm text-slate-500">Lecture des chiffres réels de l&apos;année…</p>}
      {cockpit && chiffresCockpit && (
        <CockpitAnnee cockpit={cockpit} chiffres={chiffresCockpit} alimente={h.alimenterAnneeEnCours} onAlimente={(v) => maj("alimenterAnneeEnCours", v)} />
      )}
      {alimente && (
        <p className="text-xs text-blue-800 bg-blue-50 rounded-lg p-2">
          {enCours.exercice} part du réel : chiffre d&apos;affaires estimé {euros(estimation!.caAnnuel)} (au lieu de {euros(h.caBase)} saisis) et dépenses estimées poste par poste.
          Les montants saisis plus bas servent de budget ; les exercices suivants partent de l&apos;estimation de cette année.
        </p>
      )}

      {/* Hypothèses générales */}
      <section className={carte}>
        <h2 className="font-semibold text-blue-900">Activité et charges</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Nombre label="Chiffre d'affaires HT 2026-2027" valeur={h.caBase} onChange={(n) => maj("caBase", n)} pas={1000}
            aide="Bilan 2026 : 298 084 €. Reprends le résultat estimé du point trimestriel (Prévision MSA)." />
          <Nombre label="Évolution du CA par an (%)" valeur={h.croissanceCa} onChange={(n) => maj("croissanceCa", n)} pas={0.5} />
          <Nombre label="Hausse des charges par an (%)" valeur={h.hausseCharges} onChange={(n) => maj("hausseCharges", n)} pas={0.5} />
          <Nombre label="Occasionnels et extras (coût par an)" valeur={h.personnelActuel} onChange={(n) => maj("personnelActuel", n)} pas={1000} aide="Les salariés en poste sont listés plus bas. 2026 : 20 192 € bruts d'occasionnels." />
          <Nombre label="Aide à l'apprentissage par an" valeur={h.aideMontant} onChange={(n) => maj("aideMontant", n)} pas={100} />
          <Nombre label="Aide perçue jusqu'à l'exercice clos en" valeur={h.aideJusquA} onChange={(n) => maj("aideJusquA", n)} pas={1} />
          <Nombre label="Pour vivre, par an, après impôt" valeur={h.revenuPourVivre} onChange={(n) => maj("revenuPourVivre", n)} pas={1000} aide="3 000 €/mois = 36 000 €. Tes retraits sont calculés pour te laisser ce montant une fois l'impôt payé. 0 = retraits saisis à la main." />
          <Nombre label="Ta rémunération comptée en charges" valeur={h.remunerationExploitant} onChange={(n) => maj("remunerationExploitant", n)} pas={1000} aide="24 000 € en 2026 (le reste passe par le compte courant)." />
          {h.revenuPourVivre === 0 && <Nombre label="Retraits du compte courant, en plus" valeur={h.retraitsPersonnels} onChange={(n) => maj("retraitsPersonnels", n)} pas={1000} aide="2026 : 17 033 € retirés." />}
          <Nombre label="Investissement courant par an (poneys, matériel)" valeur={h.renouvellementCourant} onChange={(n) => maj("renouvellementCourant", n)} pas={500} aide="Payé comptant chaque année. 2026 : 19 802 €." />
          <Nombre label="Amorti sur (ans)" valeur={h.dureeRenouvellement} onChange={(n) => maj("dureeRenouvellement", n)} pas={1} />
          <Nombre label="Trésorerie au 30/06/2026" valeur={h.tresorerieDebut} onChange={(n) => maj("tresorerieDebut", n)} pas={1000} />
          <Nombre label="Trésorerie minimum à garder" valeur={h.tresorerieMinimum} onChange={(n) => maj("tresorerieMinimum", n)} pas={1000} aide="Coussin de sécurité (creux de l'hiver)." />
          <Nombre label="Parts fiscales du foyer" valeur={h.partsFiscales} onChange={(n) => maj("partsFiscales", n)} pas={0.25} aide="1,5 aujourd'hui ; 2 avec le 3e enfant." />
          <Nombre label="Autres revenus imposables du foyer" valeur={h.autresRevenusFoyer} onChange={(n) => maj("autresRevenusFoyer", n)} pas={1000} />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {ex.map((e, i) => (
            <div key={e.annee} className="rounded-lg bg-slate-50 p-2 space-y-2">
              <p className="text-xs font-bold text-slate-600">Exercice {e.libelle}</p>
              <Nombre label="Amortissements existants" valeur={h.amortissementsExistants[i]} onChange={(n) => majTrois("amortissementsExistants", i, n)} pas={500}
                aide={i === 0 ? "Tableau du cabinet : 23 375 €." : "Recalculé sur la liste des immobilisations du bilan (biens déjà achetés)."} />
              <Nombre label="Épargne de précaution déduite" valeur={h.epargnePrecaution[i]} onChange={(n) => majTrois("epargnePrecaution", i, n)} pas={1000} aide="2026 : 30 000 € (46 387 € au projet de bilan)." />
            </div>
          ))}
        </div>
      </section>

      <PostesDepenses postes={h.postesDepenses} hausseGenerale={h.hausseCharges} onChange={(postes) => maj("postesDepenses", postes)} />

      {/* Embauches */}
      <section className={carte}>
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-blue-900">Salariés (en poste et à venir)</h2>
            <p className="text-xs text-slate-500">Arrivée avant juillet 2026 = déjà en poste, compté toute l&apos;année. Pour passer un temps partiel à temps plein, change son « Temps » et son net.</p>
          </div>
          <button type="button" className="text-xs font-semibold text-white bg-blue-500 px-3 py-1.5 rounded-lg"
            onClick={() => maj("embauches", [...h.embauches, { id: `e${Date.now()}`, poste: "Salarié temps plein", netMensuel: 1_450, quotite: 1, debut: "2027-07", economieOccasionnels: 0 }])}>
            + Ajouter un salarié
          </button>
        </div>
        {!h.embauches.length && <p className="text-sm text-slate-500">Aucun salarié listé.</p>}
        {h.embauches.map((e) => {
          const c = coutSalarie(e.netMensuel, e.quotite);
          return (
            <div key={e.id} className="grid gap-2 sm:grid-cols-6 items-end border-t pt-2">
              <label className="sm:col-span-2"><span className={libelleChamp}>Poste</span><input className={champ} value={e.poste} onChange={(x) => majEmbauche(e.id, "poste", x.target.value)} /></label>
              <Nombre label="Net mensuel" valeur={e.netMensuel} onChange={(n) => majEmbauche(e.id, "netMensuel", n)} pas={50} />
              <Nombre label="Temps (1 = plein)" valeur={e.quotite} onChange={(n) => majEmbauche(e.id, "quotite", n)} pas={0.1} />
              <label><span className={libelleChamp}>Arrivée</span><input type="month" className={champ} value={e.debut} onChange={(x) => majEmbauche(e.id, "debut", x.target.value)} /></label>
              <Nombre label="Occasionnels en moins / an" valeur={e.economieOccasionnels} onChange={(n) => majEmbauche(e.id, "economieOccasionnels", n)} pas={500} />
              <p className="sm:col-span-5 text-xs text-slate-500">
                ≈ {euros(c.brutMensuel)} brut · charges patronales ≈ {Math.round(c.tauxCharges * 100)} % {c.auSmic ? "(réduction maximale au SMIC)" : ""} · coût ≈ <b>{euros(c.coutMensuel)}/mois</b>, {euros(c.coutAnnuel)}/an
              </p>
              <button type="button" className="text-xs text-red-600 underline justify-self-end" onClick={() => maj("embauches", h.embauches.filter((x) => x.id !== e.id))}>Retirer</button>
            </div>
          );
        })}
      </section>

      {/* Investissements */}
      <section className={carte}>
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-blue-900">Investissements</h2>
          <button type="button" className="text-xs font-semibold text-white bg-blue-500 px-3 py-1.5 rounded-lg"
            onClick={() => maj("investissements", [...h.investissements, { id: `i${Date.now()}`, libelle: "Investissement", montant: 10_000, date: "2027-03", dureeAmortissement: 5, financement: "comptant", tauxEmprunt: 4, dureeEmprunt: 7 }])}>
            + Ajouter un investissement
          </button>
        </div>
        <div className="rounded-lg bg-slate-50 p-3 space-y-1">
          <p className="text-xs font-bold text-slate-600">Déjà achetés depuis juillet 2026 (lus dans Dépenses, catégorie « Immobilisation — à amortir »)</p>
          {!achats.length && <p className="text-xs text-slate-500">Aucun pour l&apos;instant. Un achat durable (poney, machine, matériel) classé « Immobilisation — à amortir » dans Dépenses apparaît ici tout seul.</p>}
          {achats.map((a) => (
            <p key={a.id} className="text-sm text-slate-700">
              <b>{a.libelle}</b> · {a.date.split("-").reverse().join("/")} · {euros(a.montant)} HT · amorti sur {a.dureeAmortissement} ans ({euros(a.montant / a.dureeAmortissement)}/an) · <span className="text-xs text-slate-500">{a.compte}</span>
            </p>
          ))}
          {achatsExercice > 0 && (
            <p className="text-xs text-slate-500">
              Ils comptent dans l&apos;investissement courant de 2026-2027 : {euros(achatsExercice)} déjà dépensés sur {euros(h.renouvellementCourant)}, il en reste {euros(Math.max(0, h.renouvellementCourant - achatsExercice))} de prévu.
              {achatsExercice > h.renouvellementCourant && " Budget de l'année dépassé."}
            </p>
          )}
        </div>
        {!h.investissements.length && <p className="text-sm text-slate-500">Aucun autre investissement prévu.</p>}
        {h.investissements.map((x) => (
          <div key={x.id} className="grid gap-2 sm:grid-cols-8 items-end border-t pt-2">
            <label className="sm:col-span-2"><span className={libelleChamp}>Quoi</span><input className={champ} value={x.libelle} onChange={(e) => majInvest(x.id, "libelle", e.target.value)} /></label>
            <Nombre label="Montant HT" valeur={x.montant} onChange={(n) => majInvest(x.id, "montant", n)} pas={500} />
            <label><span className={libelleChamp}>Achat</span><input type="month" className={champ} value={x.date} onChange={(e) => majInvest(x.id, "date", e.target.value)} /></label>
            <Nombre label="Amorti sur (ans)" valeur={x.dureeAmortissement} onChange={(n) => majInvest(x.id, "dureeAmortissement", n)} pas={1} />
            <label><span className={libelleChamp}>Payé</span>
              <select className={champ} value={x.financement} onChange={(e) => majInvest(x.id, "financement", e.target.value)}>
                <option value="comptant">Comptant</option><option value="emprunt">Par emprunt</option>
              </select>
            </label>
            {x.financement === "emprunt" ? (
              <>
                <Nombre label="Taux (%)" valeur={x.tauxEmprunt} onChange={(n) => majInvest(x.id, "tauxEmprunt", n)} pas={0.1} />
                <Nombre label="Durée (ans)" valeur={x.dureeEmprunt} onChange={(n) => majInvest(x.id, "dureeEmprunt", n)} pas={1} />
                <p className="sm:col-span-7 text-xs text-slate-500">Mensualité ≈ {euros(mensualite(x.montant, x.tauxEmprunt, x.dureeEmprunt))}</p>
              </>
            ) : <span className="sm:col-span-2" />}
            <button type="button" className="text-xs text-red-600 underline justify-self-end" onClick={() => maj("investissements", h.investissements.filter((y) => y.id !== x.id))}>Retirer</button>
          </div>
        ))}
      </section>

      <BlocEmprunts h={{ ...h, investissements: [...h.investissements, ...achats] }} interets={ex.map((e) => e.interets)} />

      {/* Résultats */}
      <section className={carte}>
        <h2 className="font-semibold text-blue-900">Ce que ça donne (EARL à l&apos;impôt sur le revenu, comme aujourd&apos;hui)</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-slate-500"><th className="text-left py-1">Exercice</th>{ex.map((e) => <th key={e.annee} className="text-right px-2">{e.libelle}</th>)}</tr></thead>
            <tbody>
              <LigneTableau libelle="Chiffre d'affaires HT" valeurs={col((e) => e.ca)} />
              <LigneTableau libelle="Dépenses de fonctionnement" valeurs={col((e) => -e.depenses)} />
              {detailDepenses && h.postesDepenses.map((p, k) => (
                <tr key={p.id} className="text-xs text-slate-500">
                  <td className="py-0.5 pl-4 pr-3">{p.libelle}</td>
                  {ex.map((e) => <td key={e.annee} className="py-0.5 px-2 text-right tabular-nums">{euros(-(e.depensesDetail[k]?.montant ?? 0))}</td>)}
                </tr>
              ))}
              <tr><td colSpan={4}><button type="button" className="text-xs text-blue-700 underline" onClick={() => setDetailDepenses((x) => !x)}>{detailDepenses ? "Masquer le détail des dépenses" : "Voir le détail des dépenses"}</button></td></tr>
              <LigneTableau libelle="Salariés (listés plus haut)" valeurs={col((e) => -e.nouveauxSalaries)} />
              <LigneTableau libelle="Occasionnels et extras" valeurs={col((e) => -e.personnelActuel)} />
              <LigneTableau libelle="Occasionnels en moins" valeurs={col((e) => e.economieOccasionnels)} />
              <LigneTableau libelle="Aide à l'apprentissage" valeurs={col((e) => e.aides)} />
              <LigneTableau libelle="Amortissements" valeurs={col((e) => -e.amortissements)} />
              <LigneTableau libelle="Intérêts d'emprunts" valeurs={col((e) => -e.interets)} />
              <LigneTableau libelle="Ta rémunération" valeurs={col(() => -h.remunerationExploitant)} />
              <LigneTableau libelle="Tes cotisations MSA ≈" valeurs={col((e) => -e.ir.msa)} aide="Barème 2026, calculées sur le revenu de l'exercice (appelées en réalité l'année suivante)." />
              <LigneTableau libelle="Résultat comptable" valeurs={col((e) => e.ir.resultatComptable)} gras rouge={(n) => n < 0} />
              <LigneTableau libelle="Revenu retenu (impôt et MSA)" valeurs={col((e) => e.ir.revenuMsa)} aide="Résultat + ta rémunération + réintégrations − épargne de précaution." />
              <LigneTableau libelle="Impôt sur le revenu du foyer ≈" valeurs={col((e) => e.ir.impotFoyer)} />
              <LigneTableau libelle="Argent dégagé (résultat + amortissements)" valeurs={col((e) => e.ir.caf)} gras />
              <LigneTableau libelle="Capital d'emprunts remboursé" valeurs={col((e) => -e.capitalRembourse)} />
              <LigneTableau libelle="Investissement courant" valeurs={col((e) => -e.renouvellementCourant)} />
              <LigneTableau libelle="Investissements payés comptant" valeurs={col((e) => -e.investissementsComptant)} />
              <LigneTableau libelle="Tes retraits en plus (pour vivre + ton impôt)" valeurs={col((e) => -e.retraitsPersonnels)} />
              <LigneTableau libelle="Reste de l'exercice" valeurs={col((e) => e.ir.disponible)} gras rouge={(n) => n < 0} />
              <LigneTableau libelle="Trésorerie en fin d'exercice ≈" valeurs={col((e) => e.ir.tresorerieFin)} gras rouge={(n) => n < h.tresorerieMinimum} />
              <LigneTableau libelle="Ce qui te reste pour vivre (après impôt)" valeurs={col((e) => e.ir.resteExploitant)} />
            </tbody>
          </table>
        </div>
        <p className="text-sm">
          <b>Capacité à investir comptant sur la période</b> sans passer sous {euros(h.tresorerieMinimum)} de trésorerie : <b className="text-blue-900">{euros(p.capaciteInvestissement)}</b>.
          {" "}À emprunter plutôt : chaque tranche de 10 000 € sur 7 ans à 4 % coûte ≈ {euros(mensualite(10_000, 4, 7) * 12)} par an.
        </p>
        {p.alertes.length > 0 && (
          <ul className="text-sm text-amber-900 bg-amber-50 rounded-lg p-3 list-disc pl-5 space-y-1">{p.alertes.map((a) => <li key={a}>{a}</li>)}</ul>
        )}
      </section>

      {/* Comparaison IS */}
      <section className={carte}>
        <h2 className="font-semibold text-blue-900">Et si l&apos;EARL passait à l&apos;impôt sur les sociétés ?</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-slate-500"><th className="text-left py-1">Exercice</th>{ex.map((e) => <th key={e.annee} className="text-right px-2" colSpan={2}>{e.libelle}</th>)}</tr>
              <tr className="text-xs text-slate-400"><th />{ex.map((e) => [<th key={`${e.annee}a`} className="text-right px-2">IR</th>, <th key={`${e.annee}b`} className="text-right px-2">IS</th>])}</tr></thead>
            <tbody>
              {([
                ["Ta rémunération", (r: any) => r.remuneration],
                ["Ta MSA ≈", (r: any) => r.msa],
                ["Impôt sur les sociétés", (r: any) => r.impot],
                ["Impôt sur le revenu du foyer ≈", (r: any) => r.impotFoyer],
                ["Total impôts et cotisations", (r: any) => r.totalPrelevements],
                ["Trésorerie en fin d'exercice ≈", (r: any) => r.tresorerieFin],
              ] as [string, (r: any) => number][]).map(([lib, f], k) => (
                <tr key={lib} className={k === 4 ? "font-semibold border-t" : ""}>
                  <td className="py-1 pr-3 text-slate-700">{lib}</td>
                  {ex.map((e) => [<td key={`${e.annee}a`} className="py-1 px-2 text-right tabular-nums">{euros(f(e.ir))}</td>, <td key={`${e.annee}b`} className="py-1 px-2 text-right tabular-nums">{euros(f(e.is))}</td>])}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm">
          Sur trois ans : <b>{euros(p.comparaison.ir)}</b> d&apos;impôts et cotisations à l&apos;IR, <b>{euros(p.comparaison.is)}</b> à l&apos;IS —
          {p.comparaison.ecart > 0 ? <> l&apos;IS ferait payer <b className="text-green-800">{euros(p.comparaison.ecart)} de moins</b>.</> : <> l&apos;IR reste plus favorable de <b>{euros(-p.comparaison.ecart)}</b>.</>}
        </p>
        <p className="text-xs text-slate-500">
          À l&apos;IS : tu te verses une rémunération qui te laisse le même revenu pour vivre après impôt ; seule elle paie la MSA et l&apos;impôt sur le revenu ; le bénéfice laissé dans le club paie 15 % (25 % au-delà de 42 500 €).
          Sortir ce bénéfice plus tard en dividendes coûterait en plus (prélèvements et MSA sur la part au-delà de 10 % du capital et des comptes courants) — non compté ici.
          L&apos;épargne de précaution n&apos;est pas reprise dans la colonne IS. Le passage à l&apos;IS est un choix lourd, difficile à annuler : c&apos;est une base de discussion avec le cabinet, pas une décision.
        </p>
      </section>

      <div className="flex items-center gap-3">
        <button type="button" disabled={busy} onClick={enregistrer} className="text-sm font-semibold text-white bg-blue-600 px-4 py-2 rounded-lg disabled:opacity-50">Enregistrer les hypothèses</button>
        <button type="button" onClick={() => setH(HYPOTHESES_DEFAUT)} className="text-sm text-slate-600 underline">Revenir aux valeurs de départ</button>
        {message && <span className="text-sm text-slate-600">{message}</span>}
      </div>
    </div>
  );
}

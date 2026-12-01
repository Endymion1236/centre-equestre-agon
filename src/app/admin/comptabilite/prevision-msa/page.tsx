"use client";
/**
 * Prévision des cotisations MSA de l'exploitant (29/11/2026).
 * Calcul : lib/prevision-msa (pur, testé, retrouve le bordereau 2026 au centime).
 * Données : route /api/admin/msa-prevision.
 */
import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { authFetch } from "@/lib/auth-fetch";
import {
  assietteDeLAnnee, assietteMsa, complementAPrevoir, cotisationsMsa, revenuProfessionnel, BAREME_MSA_2026, type ExerciceMsa,
} from "@/lib/prevision-msa";
import { PARAMETRES_MSA_DEFAUT, type ParametresMsa } from "@/lib/prevision-msa-donnees";
import { EstimationExercice } from "./EstimationExercice";
import { ImpotRevenu } from "./ImpotRevenu";
import { impotDeLAnnee } from "@/lib/prevision-impot";
import { ControleDep } from "./ControleDep";

const endpoint = "/api/admin/msa-prevision";
const euros = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const carte = "rounded-xl border border-blue-500/10 bg-white p-4 space-y-3";
const champ = "w-full rounded-lg border border-gray-200 px-2 py-1.5 text-sm";

export default function PrevisionMsaPage() {
  const { user, isAdmin } = useAuth();
  const [p, setP] = useState<ParametresMsa>(PARAMETRES_MSA_DEFAUT);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [simulationDep, setSimulationDep] = useState<string>("");

  useEffect(() => {
    if (!user || !isAdmin) return;
    authFetch(endpoint).then(async (r) => {
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setP(d.parametres);
    }).catch((e) => setMessage(`Lecture impossible : ${e.message}`));
  }, [user, isAdmin]);

  const enregistrer = async () => {
    setBusy(true); setMessage("");
    try {
      const r = await authFetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setP(d.parametres); setMessage("Enregistré.");
    } catch (e: any) { setMessage(`Enregistrement impossible : ${e.message}`); }
    setBusy(false);
  };

  const majExercice = (annee: number, champ: keyof ExerciceMsa, valeur: unknown) =>
    setP((x) => ({ ...x, exercices: x.exercices.map((e) => (e.annee === annee ? { ...e, [champ]: valeur } : e)) }));
  const ajouterExercice = () => setP((x) => {
    const annees = x.exercices.map((e) => e.annee);
    const annee = annees.length ? Math.min(...annees) - 1 : new Date().getFullYear();
    return { ...x, exercices: [...x.exercices, { annee, resultatFiscal: 0, epargnePrecaution: 0, definitif: false, source: "" }].sort((a, b) => a.annee - b.annee) };
  });
  const retirerExercice = (annee: number) => setP((x) => ({ ...x, exercices: x.exercices.filter((e) => e.annee !== annee) }));

  const dernier = p.exercices[p.exercices.length - 1];
  const anneeCible = dernier ? dernier.annee + 1 : null;
  const prevision = useMemo(() => {
    if (!anneeCible) return null;
    const a = assietteDeLAnnee(p.exercices, anneeCible, p.option);
    return a ? { ...a, calcul: cotisationsMsa(a.assiette) } : null;
  }, [p, anneeCible]);
  const autreOption = useMemo(() => {
    if (!anneeCible) return null;
    const a = assietteDeLAnnee(p.exercices, anneeCible, p.option === "annuelle" ? "triennale" : "annuelle");
    return a ? cotisationsMsa(a.assiette).total : null;
  }, [p, anneeCible]);
  const controle = cotisationsMsa(26_192);
  // Cotisations de l'exploitant sur l'exercice en cours (juillet → juin) : la moitié de chaque année civile.
  const cotisationsExercice = useMemo(() => {
    const now = new Date();
    const anneeFin = now.getMonth() + 1 >= 7 ? now.getFullYear() + 1 : now.getFullYear();
    const calc = (annee: number) => { const a = assietteDeLAnnee(p.exercices, annee, p.option); return a ? cotisationsMsa(a.assiette).total : null; };
    const debut = calc(anneeFin - 1), fin = calc(anneeFin);
    return debut !== null && fin !== null ? Math.round((debut + fin) / 2) : undefined;
  }, [p]);

  // Ce que la MSA prélève dans l'année : par défaut, les cotisations de l'année d'avant.
  const anneePrecedente = anneeCible ? anneeCible - 1 : null;
  const cotisationsAnneePrecedente = useMemo(() => {
    if (!anneePrecedente) return null;
    const a = assietteDeLAnnee(p.exercices, anneePrecedente, p.option);
    return a ? cotisationsMsa(a.assiette).total : null;
  }, [p, anneePrecedente]);
  const prelevementsSaisis = anneeCible ? p.prelevements[String(anneeCible)] : undefined;
  const prelevements = prelevementsSaisis ?? cotisationsAnneePrecedente ?? 0;
  const complement = prevision ? complementAPrevoir(prevision.calcul.total, prelevements) : null;

  // Autre épargne de précaution sur le dernier exercice : MSA de l'année
  // suivante (selon l'option choisie) et impôt sur le revenu de cette année.
  const simulation = useMemo(() => {
    if (!dernier || !anneeCible || simulationDep.trim() === "") return null;
    const dep = Math.max(0, Number(simulationDep) || 0);
    const modifie = { ...dernier, epargnePrecaution: dep };
    const a = assietteDeLAnnee(p.exercices.map((e) => (e.annee === dernier.annee ? modifie : e)), anneeCible, p.option);
    return a ? { msa: cotisationsMsa(a.assiette).total, impot: impotDeLAnnee(modifie, p.foyer, p.exercices).impot } : null;
  }, [dernier, anneeCible, simulationDep, p]);
  const impotActuel = dernier ? impotDeLAnnee(dernier, p.foyer, p.exercices).impot : 0;

  if (!user || !isAdmin) return <p className="p-6 text-sm text-gray-500">Réservé aux administrateurs.</p>;

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <div>
        <h1 className="font-display text-2xl font-bold text-blue-900">Prévision MSA de l&apos;exploitant</h1>
        <p className="text-sm text-gray-600">
          Les cotisations d&apos;une année sont calculées sur les revenus de l&apos;exercice clos au 30 juin de l&apos;année d&apos;avant
          (option « annuelle ») ou sur la moyenne des trois derniers (« triennale »). Revenu retenu = résultat fiscal moins l&apos;épargne de précaution,
          puis abattement de 26 % (réforme 2026). Estimation : le montant officiel reste celui de l&apos;appel MSA.
        </p>
      </div>

      <section className={carte}>
        <h2 className="font-semibold text-blue-900">Exercices (chiffres des bilans du cabinet)</h2>
        <p className="text-xs text-gray-500">Résultat fiscal = ligne XB de l&apos;imprimé 2151 de la liasse ; épargne de précaution = ligne XP. Sous chaque exercice : le plafond que la loi autorise pour cette épargne.</p>
        <div className="space-y-2">
          {p.exercices.map((e) => {
            const revenu = revenuProfessionnel(e);
            return (
              <div key={e.annee} className="grid grid-cols-2 gap-2 rounded-lg border border-gray-100 p-2 sm:grid-cols-6 sm:items-end">
                <div className="text-sm font-semibold text-blue-900">Clos le 30/06/{e.annee}<div className="text-xs font-normal text-gray-500">revenus {e.annee}</div></div>
                <label className="text-xs text-gray-600">Résultat fiscal
                  <input type="number" className={champ} value={e.resultatFiscal} onChange={(ev) => majExercice(e.annee, "resultatFiscal", Number(ev.target.value) || 0)} /></label>
                <label className="text-xs text-gray-600">Épargne de précaution
                  <input type="number" className={champ} value={e.epargnePrecaution ?? 0} onChange={(ev) => majExercice(e.annee, "epargnePrecaution", Number(ev.target.value) || 0)} /></label>
                <div className="text-xs text-gray-600">Revenu {euros(revenu)}<br />Assiette MSA <b>{euros(assietteMsa(revenu))}</b></div>
                <label className="flex items-center gap-1 text-xs text-gray-600">
                  <input type="checkbox" checked={!!e.definitif} onChange={(ev) => majExercice(e.annee, "definitif", ev.target.checked)} /> Bilan définitif</label>
                <button type="button" onClick={() => retirerExercice(e.annee)} className="text-xs text-red-600 underline">Retirer</button>
                <ControleDep exercice={e} exercices={p.exercices} className="col-span-2 sm:col-span-6" />
                <input className={`${champ} col-span-2 sm:col-span-6`} placeholder="Source (bilan, date)" value={e.source ?? ""} onChange={(ev) => majExercice(e.annee, "source", ev.target.value)} />
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={ajouterExercice} className="rounded-lg bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-700">+ Exercice plus ancien</button>
          <label className="flex items-center gap-2 text-sm">Option d&apos;assiette
            <select className="rounded-lg border px-2 py-1.5 text-sm" value={p.option} onChange={(e) => setP({ ...p, option: e.target.value as ParametresMsa["option"] })}>
              <option value="annuelle">Annuelle (la vôtre en 2026)</option>
              <option value="triennale">Triennale (moyenne 3 ans)</option>
            </select></label>
          <button type="button" disabled={busy} onClick={enregistrer} className="ml-auto rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Enregistrer</button>
        </div>
        {message && <p className="text-sm text-blue-800">{message}</p>}
      </section>

      {anneeCible && (
        <section className={carte}>
          <h2 className="font-semibold text-blue-900">Cotisations {anneeCible} prévues</h2>
          {!prevision ? (
            <p className="text-sm text-amber-700">Il manque un exercice pour l&apos;option {p.option} (il faut les {p.option === "annuelle" ? "revenus" : "trois années de revenus"} précédant {anneeCible}).</p>
          ) : (
            <>
              <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
                <div className="text-3xl font-bold text-blue-900">{euros(prevision.calcul.total)}</div>
                <div className="text-sm text-gray-600">assiette {euros(prevision.assiette)} (revenus {prevision.annees.join(", ")})</div>
                {autreOption !== null && <div className="text-sm text-gray-600">avec l&apos;option {p.option === "annuelle" ? "triennale" : "annuelle"} : <b>{euros(autreOption)}</b></div>}
              </div>
              {dernier && !dernier.definitif && <p className="text-xs text-amber-700">Bilan {dernier.annee} non définitif : à mettre à jour dès réception de la version définitive.</p>}
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-gray-500"><th className="py-1">Cotisation</th><th className="py-1 text-right">Assiette</th><th className="py-1 text-right">Taux</th><th className="py-1 text-right">Montant</th></tr></thead>
                  <tbody>
                    {prevision.calcul.lignes.map((l) => (
                      <tr key={l.libelle} className="border-t border-gray-100">
                        <td className="py-1">{l.libelle}{l.estime && <span className="ml-1 text-amber-700" title="Taux interpolé : formule officielle non disponible, à confirmer sur le prochain bordereau">≈</span>}</td>
                        <td className="py-1 text-right">{l.assiette === null ? "forfait" : euros(l.assiette)}</td>
                        <td className="py-1 text-right">{l.taux === null ? "" : `${l.taux.toLocaleString("fr-FR", { maximumFractionDigits: 4 })} %`}</td>
                        <td className="py-1 text-right font-semibold">{euros(l.montant)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {prevision.calcul.estime && <p className="text-xs text-amber-700">≈ : taux progressif estimé (la formule officielle n&apos;a pas pu être lue). Il se recale sur chaque nouveau bordereau ; écart attendu de quelques dizaines d&apos;euros.</p>}
              {complement && (
                <div className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900">
                  Prélèvements de l&apos;année {anneeCible} :{" "}
                  <input type="number" className="w-28 rounded border px-2 py-1 text-sm" value={prelevements}
                    onChange={(e) => setP({ ...p, prelevements: { ...p.prelevements, [String(anneeCible)]: Number(e.target.value) || 0 } })} />
                  {prelevementsSaisis === undefined && <span className="text-xs text-gray-500"> (par défaut : les cotisations {anneePrecedente})</span>}
                  <div className="mt-1">
                    {complement.complement > 0
                      ? <>Complément à prévoir sur l&apos;appel de novembre {anneeCible} : <b>{euros(complement.complement)}</b>, soit <b>{euros(complement.parMois)} par mois</b> à mettre de côté.</>
                      : <>Trop-versé probable : <b>{euros(-complement.complement)}</b> remboursés après l&apos;appel de novembre {anneeCible}.</>}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}

      <EstimationExercice parametres={p} setParametres={setP} cotisationsExploitant={cotisationsExercice} />

      <ImpotRevenu p={p} setP={setP} />

      {dernier && (
        <section className={carte}>
          <h2 className="font-semibold text-blue-900">Et si l&apos;épargne de précaution {dernier.annee} était différente ?</h2>
          <label className="block text-sm">Épargne de précaution (€)
            <input type="number" className={champ} placeholder={String(dernier.epargnePrecaution ?? 0)} value={simulationDep} onChange={(e) => setSimulationDep(e.target.value)} /></label>
          {simulationDep.trim() !== "" && (
            <ControleDep exercice={{ ...dernier, epargnePrecaution: Math.max(0, Number(simulationDep) || 0) }} exercices={p.exercices} />
          )}
          {simulation !== null && prevision && (
            <p className="text-sm">MSA {anneeCible} : <b>{euros(simulation.msa)}</b> ({simulation.msa >= prevision.calcul.total ? "+" : ""}{euros(simulation.msa - prevision.calcul.total)} par rapport à la prévision)
              {" "}· impôt sur les revenus {dernier.annee} : <b>{euros(simulation.impot)}</b> ({simulation.impot >= impotActuel ? "+" : ""}{euros(simulation.impot - impotActuel)}).
              <span className="block text-xs text-gray-500">L&apos;épargne de précaution ne supprime pas la cotisation : elle la reporte à l&apos;année où l&apos;épargne est utilisée (elle redevient alors un revenu). À décider avec le cabinet.</span></p>
          )}
        </section>
      )}

      <section className={carte}>
        <h2 className="font-semibold text-blue-900">Contrôle du calcul</h2>
        <p className="text-sm">
          Bordereau MSA du 03/11/2026 : assiette 26 192 €, total appelé <b>10 734 €</b>. Calcul de l&apos;application sur la même assiette :{" "}
          <b className={controle.total === 10_734 ? "text-green-700" : "text-red-700"}>{euros(controle.total)}</b>
          {controle.total === 10_734 ? " ✓ identique." : " — écart : le barème est à revoir."}
        </p>
        <p className="text-xs text-gray-500">Barème {BAREME_MSA_2026.annee} : {BAREME_MSA_2026.source}. Plafond de la Sécurité sociale {euros(BAREME_MSA_2026.pass)}. Abattement de 26 % déduit des bilans (35 394 € → 26 192 €) ; ses bornes (1,76 % à 130 % du plafond) sont à confirmer.</p>
      </section>
    </div>
  );
}

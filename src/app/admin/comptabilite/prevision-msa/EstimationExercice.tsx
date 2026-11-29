"use client";
/**
 * Point trimestriel : résultat estimé de l'exercice en cours (juillet → juin)
 * et report dans la prévision MSA. Calcul : lib/estimation-exercice (pur, testé).
 */
import { useEffect, useMemo, useState } from "react";
import { authFetch } from "@/lib/auth-fetch";
import { BILAN_2025_2026, PREVISIONS_2026_2027, REFERENCE_MENSUELLE_2025_2026, estimerExercice, type MoisApplication } from "@/lib/estimation-exercice";
import { DEBUT_DEPENSES_APPLICATION } from "@/lib/estimation-exercice-dates";
import type { ParametresMsa } from "@/lib/prevision-msa-donnees";

const euros = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const nomMois = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString("fr-FR", { month: "short", year: "2-digit" });

/** Mois en cours en heure de Paris (AAAA-MM). */
function moisParis(d = new Date()): string {
  return d.toLocaleString("sv-SE", { timeZone: "Europe/Paris" }).slice(0, 7);
}
function moisPrecedent(m: string): string {
  const [y, mm] = m.split("-").map(Number);
  return mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, "0")}`;
}

type LigneComparee = { cle: string; titre: React.ReactNode; ca: number; depenses: number; personnel: number; solde: number; statut: "realise" | "partiel" | "estime"; n1?: { ca: number; depenses: number; personnel: number; solde: number } };

/** Écart en % avec l'an dernier ; rien si l'an dernier vaut 0. */
function ecart(n: number, n1: number): string {
  if (!n1) return "";
  const p = Math.round(((n - n1) / Math.abs(n1)) * 100);
  return `${p >= 0 ? "+" : ""}${p} %`;
}

/** Chaque case : le chiffre de l'exercice, et en dessous celui de l'an dernier avec l'écart. */
function Case({ valeur, n1, gras, inverse }: { valeur: number; n1?: number; gras?: boolean; inverse?: boolean }) {
  const e = n1 !== undefined ? ecart(valeur, n1) : "";
  const mieux = n1 !== undefined && (inverse ? valeur <= n1 : valeur >= n1);
  return (
    <td className="py-1.5 text-right align-top">
      <div className={gras ? "font-semibold" : ""}>{euros(valeur)}</div>
      {n1 !== undefined && (
        <div className="text-[11px] text-gray-400 whitespace-nowrap">
          {euros(n1)}{e && <span className={mieux ? "text-green-700" : "text-red-700"}> {e}</span>}
        </div>
      )}
    </td>
  );
}

function TableauComparatif({ lignes }: { lignes: LigneComparee[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-gray-500"><th className="py-1"></th><th className="py-1 text-right">CA HT</th><th className="py-1 text-right">Dépenses</th><th className="py-1 text-right">Salaires</th><th className="py-1 text-right">Solde</th><th className="py-1"></th></tr></thead>
        <tbody>
          {lignes.map((l) => (
            <tr key={l.cle} className={`border-t border-gray-100 ${l.statut === "realise" ? "" : "text-gray-500"}`}>
              <td className="py-1.5 align-top">{l.titre}{l.n1 && <div className="text-[11px] text-gray-400">2025-2026</div>}</td>
              <Case valeur={l.ca} n1={l.n1?.ca} />
              <Case valeur={l.depenses} n1={l.n1?.depenses} inverse />
              <Case valeur={l.personnel} n1={l.n1?.personnel} inverse />
              <Case valeur={l.solde} n1={l.n1?.solde} gras />
              <td className="py-1.5 pl-2 align-top text-xs">{l.statut === "realise" ? <span className="text-green-700">réalisé</span> : l.statut === "partiel" ? <span className="text-amber-700">en partie estimé</span> : "estimé"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface Props {
  parametres: ParametresMsa;
  setParametres: (f: (p: ParametresMsa) => ParametresMsa) => void;
  /** Cotisations MSA de l'exploitant sur l'exercice (moyenne des deux années civiles), si la prévision les connaît. */
  cotisationsExploitant?: number;
}

export function EstimationExercice({ parametres, setParametres, cotisationsExploitant }: Props) {
  const dernierMoisClos = moisPrecedent(moisParis());
  const anneeFin = Number(dernierMoisClos.slice(5, 7)) >= 7 ? Number(dernierMoisClos.slice(0, 4)) + 1 : Number(dernierMoisClos.slice(0, 4));
  const exercice = `${anneeFin - 1}-${anneeFin}`;
  const [donnees, setDonnees] = useState<MoisApplication[] | null>(null);
  const [encaisseN1, setEncaisseN1] = useState<{ mois: string; encaisseTTC: number }[]>([]);
  const [erreur, setErreur] = useState("");
  const [aides, setAides] = useState("0");

  useEffect(() => {
    const debut = `${anneeFin - 1}-07`;
    const debutDepenses = DEBUT_DEPENSES_APPLICATION > debut ? DEBUT_DEPENSES_APPLICATION : debut;
    Promise.all([
      authFetch("/api/admin/resultat").then((r) => r.json()),
      dernierMoisClos >= debutDepenses ? authFetch(`/api/admin/estimation-exercice?de=${debutDepenses}&a=${dernierMoisClos}`).then((r) => r.json()) : Promise.resolve({ mois: [] }),
      authFetch("/api/admin/comptabilite/celeris?resume=1").then((r) => r.json()).catch(() => ({ resumes: [] })),
    ]).then(([res, dep, cel]) => {
      if (res.error) throw new Error(res.error);
      if (dep.error) throw new Error(dep.error);
      const celeris = new Map<string, number>((cel.resumes || []).map((x: any) => [x.mois, Number(x.encaisse) || 0]));
      const depenses = new Map<string, { depensesTTC: number; tvaDeductible: number }>((dep.mois || []).map((x: any) => [x.mois, x]));
      setDonnees((res.mois || []).map((x: any) => ({
        mois: x.mois,
        // Mois tenus dans Céleris : le CA repris à la main, sinon l'historique importé.
        encaisseTTC: Number(x.ca || 0) + (Number(x.caExterne || 0) || celeris.get(x.mois) || 0),
        tvaCollectee: Number(x.tvaCollectee || 0),
        depensesTTC: depenses.get(x.mois)?.depensesTTC ?? 0,
        tvaDeductible: depenses.get(x.mois)?.tvaDeductible ?? 0,
        masse: Number(x.masse || 0),
      })));
      setEncaisseN1([...celeris.entries()].map(([mois, encaisseTTC]) => ({ mois, encaisseTTC })));
    }).catch((e) => setErreur(e.message || String(e)));
  }, [anneeFin, dernierMoisClos]);

  const estimation = useMemo(() => donnees && estimerExercice({
    exercice, dernierMoisClos, donnees, encaisseN1, reference: BILAN_2025_2026, depensesDepuis: DEBUT_DEPENSES_APPLICATION,
    cotisationsExploitant, aidesEmploi: Math.max(0, Number(aides) || 0), referenceMensuelle: REFERENCE_MENSUELLE_2025_2026,
    previsions: exercice === "2026-2027" ? PREVISIONS_2026_2027 : undefined,
  }), [donnees, encaisseN1, exercice, dernierMoisClos, cotisationsExploitant, aides]);

  const reporter = () => {
    if (!estimation) return;
    const source = `Estimation de l'application au ${new Date().toLocaleDateString("fr-FR")}`;
    setParametres((p) => {
      const autres = p.exercices.filter((e) => e.annee !== anneeFin);
      const existant = p.exercices.find((e) => e.annee === anneeFin);
      if (existant?.definitif) return p;
      return { ...p, exercices: [...autres, { annee: anneeFin, resultatFiscal: estimation.resultatFiscal, epargnePrecaution: existant?.epargnePrecaution ?? 0, definitif: false, source }].sort((a, b) => a.annee - b.annee) };
    });
  };

  return (
    <section className="rounded-xl border border-blue-500/10 bg-white p-4 space-y-3">
      <h2 className="font-semibold text-blue-900">Point trimestriel : exercice {exercice.replace("-", "-")} en cours</h2>
      <p className="text-xs text-gray-500">
        Réalisé jusqu&apos;à fin {nomMois(dernierMoisClos)} (chiffre d&apos;affaires encaissé hors TVA, dépenses du tableau des opérations, masse salariale),
        puis estimé jusqu&apos;au 30/06/{anneeFin}. Ce que l&apos;application ne voit pas (amortissements, intérêts, votre rémunération) vient du {BILAN_2025_2026.libelle.toLowerCase()}.
      </p>
      {erreur && <p className="text-sm text-red-700">Lecture impossible : {erreur}</p>}
      {!estimation && !erreur && <p className="text-sm text-gray-500">Calcul en cours…</p>}
      {estimation && (
        <>
          <TableauComparatif lignes={estimation.trimestres.map((t) => ({ cle: `T${t.numero}`, titre: <>T{t.numero} <span className="text-xs">({t.libelle})</span></>, ...t, statut: t.realise ? "realise" : t.partiel ? "partiel" : "estime" }))} />
          <details className="text-sm">
            <summary className="cursor-pointer text-blue-700">Détail mois par mois</summary>
            <TableauComparatif lignes={estimation.mois.map((m) => ({ cle: m.mois, titre: <>{nomMois(m.mois)}</>, ...m, solde: m.ca - m.depenses - m.personnel,
              statut: m.statutCa === "realise" && m.statutDepenses === "realise" ? "realise" : m.statutCa === "realise" ? "partiel" : "estime" }))} />
          </details>
          <p className="text-xs text-gray-500">
            {estimation.tendance !== null
              ? <>Ventes des mois écoulés : {estimation.tendance >= 1 ? "+" : ""}{Math.round((estimation.tendance - 1) * 100)} % par rapport aux mêmes mois de l&apos;an dernier ({estimation.source === "grand-livre" ? "Grand-Livre 2025-2026 du cabinet" : "historique Céleris"}), appliqués à chaque mois restant{estimation.source === "grand-livre" ? <> ; dépenses : {estimation.ratioDepenses >= 1 ? "+" : ""}{Math.round((estimation.ratioDepenses - 1) * 100)} % par rapport aux mêmes mois</> : null}.</>
              : <>Chiffre d&apos;affaires de l&apos;exercice supposé égal à celui du dernier bilan ({euros(BILAN_2025_2026.ca)}).</>}
          </p>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <tbody>
                {estimation.lignes.map((l) => (
                  <tr key={l.libelle} className="border-t border-gray-100">
                    <td className="py-1">{l.libelle}{"source" in l && l.source && <span className="text-xs text-gray-400"> ({l.source})</span>}</td>
                    <td className={`py-1 text-right ${l.montant < 0 ? "text-gray-700" : ""}`}>{euros(l.montant)}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-blue-500/20 font-semibold"><td className="py-1">Résultat comptable estimé</td><td className="py-1 text-right">{euros(estimation.resultatComptable)}</td></tr>
                <tr className="font-semibold text-blue-900"><td className="py-1">Résultat fiscal estimé <span className="text-xs font-normal text-gray-500">(+ votre rémunération et les réintégrations, comme au bilan)</span></td><td className="py-1 text-right">{euros(estimation.resultatFiscal)}</td></tr>
              </tbody>
            </table>
          </div>

          <label className="block text-sm">Aide à l&apos;apprentissage attendue sur l&apos;exercice (€)
            <input type="number" className="mt-1 w-40 rounded-lg border border-gray-200 px-2 py-1.5 text-sm" value={aides} onChange={(e) => setAides(e.target.value)} />
            <span className="block text-xs text-gray-500">0 par défaut (prudent) ; l&apos;an dernier : {euros(BILAN_2025_2026.aidesEmploi)}.</span>
          </label>

          {estimation.avertissements.length > 0 && (
            <ul className="list-disc pl-5 text-xs text-amber-700">{estimation.avertissements.map((a) => <li key={a}>{a}</li>)}</ul>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={reporter} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white">
              Reporter dans la prévision MSA (revenus {anneeFin} → cotisations {anneeFin + 1})
            </button>
            <span className="text-xs text-gray-500">Puis « Enregistrer ». Un bilan {anneeFin} marqué définitif n&apos;est jamais remplacé.</span>
          </div>
        </>
      )}
    </section>
  );
}

"use client";
/**
 * Point trimestriel : résultat estimé de l'exercice en cours (juillet → juin)
 * et report dans la prévision MSA. Calcul : lib/estimation-exercice (pur, testé).
 */
import { useEffect, useMemo, useState } from "react";
import { BILAN_2025_2026, ETES_PRECEDENTS, FORFAITS_ANNUELS, PREVISIONS_2026_2027, REFERENCE_MENSUELLE_2024_2025, REFERENCE_MENSUELLE_2025_2026, estimerExercice, type MoisApplication } from "@/lib/estimation-exercice";
import { DEBUT_DEPENSES_APPLICATION } from "@/lib/estimation-exercice-dates";
import { chargerDonneesExercice, moisParis, moisPrecedent } from "./donnees-exercice";
import type { ParametresMsa } from "@/lib/prevision-msa-donnees";

const euros = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const nomMois = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString("fr-FR", { month: "short", year: "2-digit" });


type Chiffres = { ca: number; depenses: number; personnel: number; solde: number };
type LigneComparee = { cle: string; titre: React.ReactNode; ca: number; depenses: number; personnel: number; solde: number; statut: "realise" | "partiel" | "estime"; n1?: Chiffres; n2?: Chiffres };

/** Écart en % avec l'an dernier ; rien si l'an dernier vaut 0. */
function ecart(n: number, n1: number): string {
  if (!n1) return "";
  const p = Math.round(((n - n1) / Math.abs(n1)) * 100);
  return `${p >= 0 ? "+" : ""}${p} %`;
}

/** Chaque case : le chiffre de l'exercice, et en dessous celui de l'an dernier avec l'écart. */
function Rappel({ valeur, ref, inverse }: { valeur: number; ref: number; inverse?: boolean }) {
  const e = ecart(valeur, ref);
  const mieux = inverse ? valeur <= ref : valeur >= ref;
  return (
    <div className="text-[11px] text-gray-400 whitespace-nowrap">
      {euros(ref)}{e && <span className={mieux ? "text-green-700" : "text-red-700"}> {e}</span>}
    </div>
  );
}

function Case({ valeur, n1, n2, gras, inverse }: { valeur: number; n1?: number; n2?: number; gras?: boolean; inverse?: boolean }) {
  return (
    <td className="py-1.5 text-right align-top">
      <div className={gras ? "font-semibold" : ""}>{euros(valeur)}</div>
      {n1 !== undefined && <Rappel valeur={valeur} ref={n1} inverse={inverse} />}
      {n2 !== undefined && <Rappel valeur={valeur} ref={n2} inverse={inverse} />}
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
              <td className="py-1.5 align-top">{l.titre}{l.n1 && <div className="text-[11px] text-gray-400">2025-2026</div>}{l.n2 && <div className="text-[11px] text-gray-400">2024-2025</div>}</td>
              <Case valeur={l.ca} n1={l.n1?.ca} n2={l.n2?.ca} />
              <Case valeur={l.depenses} n1={l.n1?.depenses} n2={l.n2?.depenses} inverse />
              <Case valeur={l.personnel} n1={l.n1?.personnel} n2={l.n2?.personnel} inverse />
              <Case valeur={l.solde} n1={l.n1?.solde} n2={l.n2?.solde} gras />
              <td className="py-1.5 pl-2 align-top text-xs">{l.statut === "realise" ? <span className="text-green-700">réalisé</span> : l.statut === "partiel" ? <span className="text-amber-700">en partie estimé</span> : "estimé"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * L'été sur trois exercices : ventes de juillet-août, stages payés d'avance
 * repris en juillet (produits constatés d'avance du 30 juin précédent) et
 * « CA manquant » passé par le cabinet en fin d'exercice.
 */
function EteCompare({ juilletAout, exercice }: { juilletAout: number; exercice: string }) {
  const lignes = [
    { ...ETES_PRECEDENTS[0], ventes: REFERENCE_MENSUELLE_2024_2025.slice(0, 2).reduce((s, m) => s + m.ca, 0) },
    { ...ETES_PRECEDENTS[1], ventes: REFERENCE_MENSUELLE_2025_2026.slice(0, 2).reduce((s, m) => s + m.ca, 0) },
    { exercice, ventes: juilletAout, pcaReprisEnJuillet: ETES_PRECEDENTS[1].pcaConstateAuJuin, pcaConstateAuJuin: null as number | null, caManquantFinExercice: null as number | null },
  ];
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-blue-700">L&apos;été sur trois ans (juillet-août, stages payés d&apos;avance)</summary>
      <div className="overflow-x-auto">
        <table className="mt-2 w-full text-sm">
          <thead><tr className="text-left text-xs text-gray-500"><th className="py-1">Exercice</th><th className="py-1 text-right">Ventes juil.-août</th><th className="py-1 text-right">Payé d&apos;avance, repris en juillet</th><th className="py-1 text-right">Été total</th><th className="py-1 text-right">Payé d&apos;avance au 30 juin</th><th className="py-1 text-right">« CA manquant » fin d&apos;exercice</th></tr></thead>
          <tbody>
            {lignes.map((l) => (
              <tr key={l.exercice} className="border-t border-gray-100">
                <td className="py-1">{l.exercice}</td>
                <td className="py-1 text-right">{euros(l.ventes)}</td>
                <td className="py-1 text-right">{euros(l.pcaReprisEnJuillet)}</td>
                <td className="py-1 text-right font-semibold">{euros(l.ventes + l.pcaReprisEnJuillet)}</td>
                <td className="py-1 text-right">{l.pcaConstateAuJuin === null ? "—" : euros(l.pcaConstateAuJuin)}</td>
                <td className={`py-1 text-right ${l.caManquantFinExercice ? "font-semibold text-red-700" : ""}`}>{l.caManquantFinExercice === null ? "—" : euros(l.caManquantFinExercice)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-xs text-gray-500">
        Grand-Livre du cabinet pour 2024-2025 et 2025-2026 (ventes au journal des ventes, à la date de facture) ; application pour {exercice} (encaissé hors TVA).
        Les stages d&apos;été payés avant le 30 juin sont comptés par le cabinet en « produits constatés d&apos;avance » puis repris en juillet : à comparer sur la colonne « Été total ».
      </p>
    </details>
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
  // Avances de l'été au 30/06 de cet exercice ; vide = calcul automatique.
  const [avancesFin, setAvancesFin] = useState("");
  // Avances reprises en juillet : celles constatées au 30 juin précédent (connues pour 2026-2027).
  const reprisesConnues = exercice === "2026-2027" ? ETES_PRECEDENTS[1].pcaConstateAuJuin : null;

  useEffect(() => {
    chargerDonneesExercice(anneeFin, dernierMoisClos).then((d) => {
      setDonnees(d.donnees);
      setEncaisseN1(d.encaisseN1);
    }).catch((e) => setErreur(e.message || String(e)));
  }, [anneeFin, dernierMoisClos]);

  const estimation = useMemo(() => donnees && estimerExercice({
    exercice, dernierMoisClos, donnees, encaisseN1, reference: BILAN_2025_2026, depensesDepuis: DEBUT_DEPENSES_APPLICATION,
    cotisationsExploitant, aidesEmploi: Math.max(0, Number(aides) || 0), referenceMensuelle: REFERENCE_MENSUELLE_2025_2026, referenceMensuelleN2: REFERENCE_MENSUELLE_2024_2025,
    previsions: exercice === "2026-2027" ? PREVISIONS_2026_2027 : undefined,
    ...(reprisesConnues !== null ? { avancesEte: { reprisesEnJuillet: reprisesConnues, ...(avancesFin.trim() !== "" && Number(avancesFin) >= 0 ? { estimeesFinExercice: Number(avancesFin) } : {}) } } : {}),
  }), [donnees, encaisseN1, exercice, dernierMoisClos, cotisationsExploitant, aides, avancesFin, reprisesConnues]);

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
          <p className="text-xs text-gray-500">
            Années précédentes : les forfaits annuels, que Céleris facturait en une fois en septembre-octobre, sont étalés de septembre à juin
            pour être comparables aux prélèvements mensuels d&apos;aujourd&apos;hui (2025-2026 : {euros((FORFAITS_ANNUELS["2025-2026"].septembre + FORFAITS_ANNUELS["2025-2026"].octobre - 2 * FORFAITS_ANNUELS["2025-2026"].niveauHabituel))} répartis).
          </p>
          <EteCompare juilletAout={estimation.mois.slice(0, 2).reduce((s, m) => s + m.ca, 0)} exercice={exercice} />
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

          {estimation.avancesEte && (
            <label className="block text-sm">Stages d&apos;été payés d&apos;avance au 30/06/{anneeFin} (€)
              <input type="number" min={0} className="mt-1 w-40 rounded-lg border border-gray-200 px-2 py-1.5 text-sm" value={avancesFin}
                placeholder={String(estimation.avancesEte.finExercice)} onChange={(e) => setAvancesFin(e.target.value)} />
              <span className="block text-xs text-gray-500">
                Comme le cabinet : les avances reçues avant le 30/06/{anneeFin - 1} ({euros(estimation.avancesEte.reprises)}) sont reprises en juillet dans cet exercice,
                et celles reçues avant le 30/06/{anneeFin} pour l&apos;été suivant en sont retirées.
                {estimation.avancesEte.saisie
                  ? <> Montant saisi : {euros(estimation.avancesEte.finExercice)}.</>
                  : <> Vide = estimation automatique : même montant que l&apos;an dernier, corrigé de la tendance des ventes ({euros(estimation.avancesEte.finExercice)}).</>}
                {" "}Correction dans le résultat : {estimation.avancesEte.net >= 0 ? "+" : ""}{euros(estimation.avancesEte.net)}. Plus l&apos;été suivant se remplit tôt, plus ce chiffre est élevé : à ajuster au printemps.
              </span>
            </label>
          )}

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

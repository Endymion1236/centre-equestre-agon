"use client";
import { Fragment } from "react";
/**
 * Impôt sur le revenu du foyer, année par année (30/11/2026). Calcul :
 * lib/prevision-impot. Les parts et autres revenus s'enregistrent avec la
 * prévision MSA (document msa-prevision/parametres).
 */
import type { ParametresMsa } from "@/lib/prevision-msa-donnees";
import { impotDesExercices, partsDeLAnnee } from "@/lib/prevision-impot";

const euros = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const champ = "w-24 rounded-lg border border-gray-200 px-2 py-1 text-sm text-right";

export function ImpotRevenu({ p, setP }: { p: ParametresMsa; setP: (f: (p: ParametresMsa) => ParametresMsa) => void }) {
  const lignes = impotDesExercices(p.exercices, p.foyer);
  const majFoyer = (cle: "parts" | "autresRevenus" | "per", annee: number, v: string) => setP((x) => {
    const valeurs = { ...x.foyer[cle] };
    if (v.trim() === "") delete valeurs[String(annee)]; else valeurs[String(annee)] = Number(v);
    return { ...x, foyer: { ...x.foyer, [cle]: valeurs } };
  });
  if (!lignes.length) return null;
  return (
    <section className="rounded-xl border border-blue-500/10 bg-white p-4 space-y-3">
      <div>
        <h2 className="font-semibold text-blue-900">Impôt sur le revenu du foyer ≈</h2>
        <p className="text-xs text-gray-500">
          Revenu du club d&apos;une année = l&apos;exercice clos le 30 juin de cette année (résultat fiscal moins l&apos;épargne de précaution, comme pour la MSA).
          Déclaré au printemps suivant, payé par les prélèvements mensuels et le solde de septembre. Parts : 1,5 avec Eliot et Ambre en garde alternée,
          2 à partir des revenus 2027 avec le troisième enfant. Barème des revenus 2025, sans réductions ni crédits d&apos;impôt.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs rounded-lg bg-slate-50 px-3 py-2">
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={p.foyer.moyenneTriennale}
            onChange={(e) => setP((x) => ({ ...x, foyer: { ...x.foyer, moyenneTriennale: e.target.checked } }))} />
          <span><b>Moyenne triennale</b> : bénéfice imposé = moyenne de l&apos;année et des deux précédentes</span>
        </label>
        <label className="flex items-center gap-2">
          Bénéfice 2023
          <input type="number" step={100} className={champ} value={p.foyer.beneficesAnterieurs["2023"] ?? ""} placeholder="?"
            onChange={(e) => setP((x) => {
              const b = { ...x.foyer.beneficesAnterieurs };
              if (e.target.value.trim() === "") delete b["2023"]; else b["2023"] = Number(e.target.value);
              return { ...x, foyer: { ...x.foyer, beneficesAnterieurs: b } };
            })} aria-label="Bénéfice 2023" />
        </label>
        <span className="text-gray-500 basis-full">
          Ta déclaration corrective des revenus 2025 porte 24 643 € en case 5HC (« régime général ou moyenne triennale ») pour un bénéfice de 35 394 € :
          c&apos;est la moyenne 2023-2025 avec un bénéfice 2023 de 3 546 €. À faire confirmer par le cabinet (Pignolet), avec le vrai bénéfice 2023.
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-xs text-gray-500">
            <th className="text-left py-1">Revenus</th><th className="text-right px-2">Revenu du club</th><th className="text-right px-2">Imposé</th><th className="text-right px-2">Autres revenus</th><th className="text-right px-2">PER versé</th>
            <th className="text-right px-2">Parts</th><th className="text-right px-2">Impôt</th><th className="text-right px-2">Taux moyen</th><th className="text-right px-2">Payé en</th>
          </tr></thead>
          <tbody>
            {lignes.map((l) => (
              <Fragment key={l.annee}><tr className="border-t">
                <td className="py-1">{l.annee}{l.definitif ? "" : <span className="text-xs text-amber-700"> (provisoire)</span>}</td>
                <td className="px-2 text-right tabular-nums">{euros(l.revenuAgricole)}</td>
                <td className="px-2 text-right tabular-nums">{euros(l.revenuImpose)}</td>
                <td className="px-2 text-right"><input type="number" step={500} className={champ} value={p.foyer.autresRevenus[String(l.annee)] ?? ""} placeholder="0"
                  onChange={(e) => majFoyer("autresRevenus", l.annee, e.target.value)} aria-label={`Autres revenus ${l.annee}`} /></td>
                <td className="px-2 text-right">
                  <input type="number" step={100} className={champ} value={p.foyer.per[String(l.annee)] ?? ""} placeholder="0"
                    onChange={(e) => majFoyer("per", l.annee, e.target.value)} aria-label={`PER versé ${l.annee}`} />
                  {l.per > l.perDeduit && <div className="text-[10px] text-amber-700">plafond ≈ {euros(l.plafondPer)}</div>}
                </td>
                <td className="px-2 text-right"><input type="number" step={0.25} min={1} className={`${champ} w-16`} value={p.foyer.parts[String(l.annee)] ?? partsDeLAnnee(p.foyer, l.annee)}
                  onChange={(e) => majFoyer("parts", l.annee, e.target.value)} aria-label={`Parts ${l.annee}`} /></td>
                <td className="px-2 text-right tabular-nums font-semibold">{euros(l.impot)}</td>
                <td className="px-2 text-right tabular-nums">{l.tauxMoyen} %</td>
                <td className="px-2 text-right">{l.payeEn}</td>
              </tr>
              {l.avis && (
                <tr>
                  <td colSpan={9} className="pb-2 text-xs">
                    <div className={`rounded-lg px-2 py-1 ${Math.abs(l.avis.revenuAgricoleDeclare - l.revenuImpose) > 100 ? "bg-amber-50 text-amber-900" : "bg-green-50 text-green-800"}`}>
                      Avis reçu : revenu agricole déclaré <b>{euros(l.avis.revenuAgricoleDeclare)}</b>, PER {euros(l.avis.per)}, impôt <b>{euros(l.avis.impot)}</b>.
                      {Math.abs(l.avis.revenuAgricoleDeclare - l.revenuImpose) > 100 && <> Le calcul donne {euros(l.revenuImpose)} : écart de {euros(l.revenuImpose - l.avis.revenuAgricoleDeclare)} à faire expliquer par le cabinet.</>}
                    </div>
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {lignes.some((l) => l.avis && l.avis.tauxPrelevement === 0) && lignes.some((l) => !l.definitif && l.impot > 0) && (
        <p className="text-xs rounded-lg bg-amber-50 text-amber-900 px-3 py-2">
          Ton taux de prélèvement à la source est à 0 % (calé sur les revenus 2025) : rien n&apos;est prélevé chaque mois. L&apos;impôt sur les revenus 2026
          (≈ {euros(lignes.find((l) => l.annee === 2026)?.impot ?? 0)}) sera alors demandé en solde à partir de septembre 2027. Pour l&apos;étaler, tu peux augmenter ton taux
          sur impots.gouv.fr (« Gérer mon prélèvement à la source »).
        </p>
      )}
      <p className="text-xs text-gray-500">
        « Autres revenus » : ce que tu déclares en plus du club (Emmeline n&apos;est pas dans ton foyer fiscal tant que vous n&apos;êtes ni mariés ni pacsés).
        « PER versé » : versements de l&apos;année sur ton plan d&apos;épargne retraite (3 854 € déclarés pour 2025 selon l&apos;avis, puis 327,74 € par mois = 3 933 € par an),
        déduits du revenu comme sur ta déclaration (case 6NS), dans la limite du plafond de l&apos;avis (14 751 € pour les versements 2026, plafonds non utilisés des 3 années précédentes compris). Le cabinet ne les déduit pas du bilan
        (ligne GZ vide en 2024, 2025 et 2026) : ils ne baissent donc pas la MSA.
        Les montants saisis s&apos;enregistrent avec le bouton « Enregistrer » de la prévision MSA.
      </p>
    </section>
  );
}

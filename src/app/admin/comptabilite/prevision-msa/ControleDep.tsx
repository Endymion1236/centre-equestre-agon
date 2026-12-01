"use client";
/**
 * Plafond de l'épargne de précaution d'un exercice (01/12/2026) : une ligne
 * sous la saisie, verte, orange ou rouge. Calcul : lib/epargne-precaution.
 */
import { controleDep } from "@/lib/epargne-precaution";

const euros = (n: number) => n.toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

export function ControleDep({ exercice, exercices, className = "" }: {
  exercice: { annee: number; resultatFiscal: number; epargnePrecaution?: number };
  exercices: { annee: number; epargnePrecaution?: number }[];
  className?: string;
}) {
  const c = controleDep(exercice, exercices);
  const couleur = c.niveau === "depasse" || c.cumulDepasse ? "text-red-700" : c.niveau === "a-confirmer" ? "text-amber-700" : "text-gray-600";
  const reserve = c.estime
    ? c.anneeBareme !== exercice.annee
      ? ` (barème ${c.anneeBareme}, celui de ${exercice.annee} n'est pas enregistré : estimation)`
      : " (tranche estimée)"
    : "";
  return (
    <p className={`text-xs ${couleur} ${className}`}>
      Épargne de précaution : plafond de l&apos;exercice <b>{euros(c.plafond)}</b>{reserve}.
      {c.deduction > 0 && c.niveau === "ok" && <> ✓ {euros(c.deduction)} saisis, dans le plafond.</>}
      {c.niveau === "a-confirmer" && <> ⚠️ {euros(c.deduction)} saisis, soit {euros(c.depassement)} de plus : le cabinet calcule sur le bénéfice exact de la liasse, à lui faire confirmer.</>}
      {c.niveau === "depasse" && <> ⛔ {euros(c.deduction)} saisis : <b>{euros(c.depassement)} de trop</b>, la part au-dessus du plafond n&apos;est pas déductible.</>}
      {c.deduction > 0 && <> À déposer sur le compte dédié dans les 6 mois de la clôture : au moins <b>{euros(c.epargneMinimale)}</b>.</>}
      {c.cumulDepasse && <> ⛔ Cumul des épargnes saisies {euros(c.cumul)} : au-dessus des {euros(c.plafondPluriannuel)} autorisés tant qu&apos;elles ne sont pas réutilisées.</>}
    </p>
  );
}

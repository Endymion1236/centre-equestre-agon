"use client";
/**
 * Foin, paille, copeaux, aliments (29/11/2026) : choix sur une ligne de
 * Dépenses, et totaux du mois par nature. Règles : lib/aliments-natures.ts.
 */
import { bilanAliments, libelleNature, naturesDeLaLigne, NATURES_ALIMENTS, POSTE_ALIMENTS, type LigneAliment } from "@/lib/aliments-natures";

const euros = (n: number) => `${n.toFixed(2).replace(".", ",")} €`;

export function ChoixNatureAliment({ ligne, montant, desactive, onChoix }: {
  ligne: LigneAliment; montant: number; desactive?: boolean; onChoix: (nature: string | null) => void;
}) {
  if (ligne.poste !== POSTE_ALIMENTS) return null;
  const { parts, origine } = naturesDeLaLigne(ligne);
  const choix = origine === "choix" ? String(ligne.natureAliment) : "";
  return (
    <div className="space-y-1">
      <select aria-label="Nature de l'achat" className="min-w-0 w-full max-w-full border rounded p-2" disabled={desactive} value={choix}
        onChange={(e) => onChoix(e.target.value || null)}>
        <option value="">{origine === "facture" ? "Selon le détail de la facture" : "Automatique (libellé, fournisseur)"}</option>
        {NATURES_ALIMENTS.map((n) => <option key={n.nature} value={n.nature}>{n.libelle}</option>)}
      </select>
      {parts.length > 0 && origine !== "choix" && (
        <p className="text-xs text-slate-600">
          {origine === "facture" ? "Lu sur la facture : " : "D'après le libellé : "}
          {parts.map((p) => `${libelleNature(p.nature)}${parts.length > 1 ? ` ${euros(montant * p.part)}` : ""}`).join(" · ")}
        </p>
      )}
      {!parts.length && <p className="text-xs text-amber-800">Nature non reconnue : choisissez foin, paille, copeaux ou aliments pour le suivi.</p>}
    </div>
  );
}

export function BilanAlimentsMois({ lignes }: { lignes: (LigneAliment & { montant: number; rapprochementExclu?: boolean })[] }) {
  const b = bilanAliments(lignes);
  if (!b.nombre) return null;
  return (
    <p>
      Alimentation et litière du mois (TTC payé) : <b>{euros(b.total)}</b> — foin {euros(b.foin)} · paille {euros(b.paille)} · copeaux {euros(b.copeaux)} · aliments {euros(b.aliments)}
      {b.nonPrecise > 0 && <span className="text-amber-800"> · nature à préciser {euros(b.nonPrecise)}</span>}.
    </p>
  );
}

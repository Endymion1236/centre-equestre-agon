/**
 * Diagnostic structurel en lecture seule. N'émet ni références, ni montants,
 * et ne recalcule aucune empreinte existante. Ne valide pas un point de reprise.
 */
export interface LienCaisse {
  dateIso?: string;
  hash?: string;
  previousHash?: string | null;
}

export function analyserLiensCaisse(historique: readonly LienCaisse[]) {
  const signes = historique.filter(e => typeof e.hash === "string" && e.hash.length > 0);
  const tries = [...signes].sort((a, b) => (a.dateIso || "").localeCompare(b.dateIso || ""));
  const occurrence = new Map<string, number>();
  for (const e of signes) occurrence.set(e.hash!, (occurrence.get(e.hash!) || 0) + 1);
  const usages = new Map<string, number>();
  let ecartsAuTri = 0, autrePrecedentConnu = 0, absents = 0, racines = 0, autoLien = 0;
  let ecartsSansPrecedent = 0, ecartsReferenceAbsente = 0, referencesAmbigues = 0;
  let precede = "";
  for (const e of tries) {
    const parent = e.previousHash || "";
    const present = !!parent && occurrence.has(parent);
    if (!parent) racines++;
    else if (!present) absents++;
    else {
      usages.set(parent, (usages.get(parent) || 0) + 1);
      if (parent === e.hash) autoLien++;
      if ((occurrence.get(parent) ?? 0) > 1) referencesAmbigues++;
    }
    // Même règle que le rapport historique : le premier signé n'a pas
    // de précédent dans le tri date. Son lien non vide est compté à part.
    if (precede && parent !== precede) {
      ecartsAuTri++;
      if (present) autrePrecedentConnu++;
      else if (parent) ecartsReferenceAbsente++;
      else ecartsSansPrecedent++;
    }
    precede = e.hash!;
  }
  const parentsPartages = [...usages.values()].filter(n => n > 1);
  return {
    total: historique.length,
    signes: signes.length,
    sansEmpreinte: historique.length - signes.length,
    ecartsAuTri,
    autrePrecedentConnu,
    ecartsReferenceAbsente,
    ecartsSansPrecedent,
    referencesAmbigues,
    referencesAbsentes: absents,
    racinesSansPrecedent: racines,
    parentsPartages: parentsPartages.length,
    lignesAvecParentPartage: parentsPartages.reduce((s, n) => s + n, 0),
    empreintesRepetees: [...occurrence.values()].filter(n => n > 1).length,
    autoLiens: autoLien,
    lignesTerminalesDistinctes: [...occurrence.keys()].filter(h => !usages.has(h)).length,
  };
}

/**
 * Tâches d'un modèle de planning (Équipe & planning → Modèles).
 *
 * Demande de Nicolas (01/12/2026) : « quand je modifie un modèle, il faudrait
 * que je puisse modifier une tâche, pas juste la supprimer ». Une tâche se
 * reprend dans le même petit formulaire que l'ajout ; la modifier la remplace
 * à sa place, en gardant ce que le formulaire ne montre pas (notes).
 * Pur (tests/unit/modeles-planning.test.ts).
 */
import type { JourSemaine, TacheModele } from "./types";

export interface SaisieTache {
  tacheTypeId: string;
  salarieId: string;
  heureDebut: string;
  dureeMinutes: number;
  jour: JourSemaine;
}

/** Valeurs du formulaire pour reprendre une tâche existante. */
export const saisieDepuisTache = (t: TacheModele): SaisieTache => ({
  tacheTypeId: t.tacheTypeId, salarieId: t.salarieId, heureDebut: t.heureDebut, dureeMinutes: t.dureeMinutes, jour: t.jour,
});

/**
 * Tâche construite depuis le formulaire. `ancienne` : la tâche modifiée — ses
 * libellés servent si le type de tâche ou le salarié n'existe plus (supprimé,
 * salarié parti) et qu'on ne les a pas changés.
 */
export function tacheDepuisSaisie(
  s: SaisieTache,
  type: { id: string; label: string; categorie: TacheModele["categorie"] } | undefined,
  salarie: { id: string; nom: string } | undefined,
  ancienne?: TacheModele,
): TacheModele | null {
  const t = type ?? (ancienne && ancienne.tacheTypeId === s.tacheTypeId ? { id: ancienne.tacheTypeId, label: ancienne.tacheLabel, categorie: ancienne.categorie } : undefined);
  const sal = salarie ?? (ancienne && ancienne.salarieId === s.salarieId ? { id: ancienne.salarieId, nom: ancienne.salarieName } : undefined);
  if (!t || !sal) return null;
  return {
    ...(ancienne ?? {}),
    tacheTypeId: t.id, tacheLabel: t.label, categorie: t.categorie,
    salarieId: sal.id, salarieName: sal.nom,
    jour: s.jour, heureDebut: s.heureDebut, dureeMinutes: s.dureeMinutes,
  };
}

/** Remplace la tâche n° `idx` (les autres restent à leur place). */
export function remplacerTache(taches: TacheModele[], idx: number, nouvelle: TacheModele): TacheModele[] {
  if (idx < 0 || idx >= taches.length) return taches;
  return taches.map((t, i) => (i === idx ? nouvelle : t));
}

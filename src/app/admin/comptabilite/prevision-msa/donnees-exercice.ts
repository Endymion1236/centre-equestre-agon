/**
 * Lecture des chiffres réels de l'exercice en cours (encaissé, TVA,
 * dépenses du tableau des opérations, masse salariale, historique Céleris),
 * partagée par le point trimestriel (Prévision MSA) et le cockpit du projet
 * à trois ans. Sortie à l'identique de EstimationExercice.tsx le 30/11/2026.
 */
import { authFetch } from "@/lib/auth-fetch";
import type { MoisApplication } from "@/lib/estimation-exercice";
import { DEBUT_DEPENSES_APPLICATION } from "@/lib/estimation-exercice-dates";

/** Mois en cours en heure de Paris (AAAA-MM). */
export function moisParis(d = new Date()): string {
  return d.toLocaleString("sv-SE", { timeZone: "Europe/Paris" }).slice(0, 7);
}
export function moisPrecedent(m: string): string {
  const [y, mm] = m.split("-").map(Number);
  return mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, "0")}`;
}

/** Dernier mois terminé et année de clôture de l'exercice en cours. */
export function exerciceEnCours() {
  const dernierMoisClos = moisPrecedent(moisParis());
  const anneeFin = Number(dernierMoisClos.slice(5, 7)) >= 7 ? Number(dernierMoisClos.slice(0, 4)) + 1 : Number(dernierMoisClos.slice(0, 4));
  return { dernierMoisClos, anneeFin, exercice: `${anneeFin - 1}-${anneeFin}` };
}

export interface DonneesExercice {
  donnees: MoisApplication[];
  encaisseN1: { mois: string; encaisseTTC: number }[];
  /** Dépenses HT par poste du projet, mois par mois (route estimation-exercice). */
  parPoste: { mois: string; parPoste: Record<string, number>; masse: number }[];
}

export async function chargerDonneesExercice(anneeFin: number, dernierMoisClos: string): Promise<DonneesExercice> {
  const debut = `${anneeFin - 1}-07`;
  const debutDepenses = DEBUT_DEPENSES_APPLICATION > debut ? DEBUT_DEPENSES_APPLICATION : debut;
  const [res, dep, cel] = await Promise.all([
    authFetch("/api/admin/resultat").then((r) => r.json()),
    dernierMoisClos >= debutDepenses ? authFetch(`/api/admin/estimation-exercice?de=${debutDepenses}&a=${dernierMoisClos}`).then((r) => r.json()) : Promise.resolve({ mois: [] }),
    authFetch("/api/admin/comptabilite/celeris?resume=1").then((r) => r.json()).catch(() => ({ resumes: [] })),
  ]);
  if (res.error) throw new Error(res.error);
  if (dep.error) throw new Error(dep.error);
  const celeris = new Map<string, number>((cel.resumes || []).map((x: any) => [x.mois, Number(x.encaisse) || 0]));
  const depenses = new Map<string, { depensesTTC: number; tvaDeductible: number; parPoste?: Record<string, number> }>((dep.mois || []).map((x: any) => [x.mois, x]));
  const donnees: MoisApplication[] = (res.mois || []).map((x: any) => ({
    mois: x.mois,
    // Mois tenus dans Céleris : le CA repris à la main, sinon l'historique importé.
    encaisseTTC: Number(x.ca || 0) + (Number(x.caExterne || 0) || celeris.get(x.mois) || 0),
    tvaCollectee: Number(x.tvaCollectee || 0),
    depensesTTC: depenses.get(x.mois)?.depensesTTC ?? 0,
    tvaDeductible: depenses.get(x.mois)?.tvaDeductible ?? 0,
    masse: Number(x.masse || 0),
  }));
  return {
    donnees,
    encaisseN1: [...celeris.entries()].map(([mois, encaisseTTC]) => ({ mois, encaisseTTC })),
    parPoste: donnees.map((d) => ({ mois: d.mois, parPoste: depenses.get(d.mois)?.parPoste ?? {}, masse: d.masse })),
  };
}

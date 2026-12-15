export type RepereScolaire = {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  classe: string;
  suivi: "APE — provisoire" | "subvention en attente";
};

const intitulé = /^RPI Cambernon · (GS\/CP|TPS\/PS\/MS|CP\/CE1|CE2\/CM1|CM1\/CM2) · (APE — provisoire|subvention en attente)$/;
const heure = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

/** Affichage du planning admin ; ce résultat n'est pas un créneau réservable. */
export function reperesScolairesParDate(rdvs: ReadonlyArray<Record<string, unknown>>) {
  const parDate: Record<string, RepereScolaire[]> = {};
  const vus = new Set<string>();
  for (const rdv of rdvs) {
    const { id, date, startTime, endTime, title } = rdv;
    if (rdv.category !== "administratif" || typeof id !== "string" || !id || vus.has(id) ||
      typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      typeof startTime !== "string" || !heure.test(startTime) ||
      typeof endTime !== "string" || !heure.test(endTime) || endTime <= startTime ||
      typeof title !== "string") continue;
    const match = intitulé.exec(title);
    if (!match) continue;
    const suivi = match[2] === "APE — provisoire" ? "APE — provisoire" : "subvention en attente";
    (parDate[date] ??= []).push({ id, date, startTime, endTime, classe: match[1], suivi });
    vus.add(id);
  }
  for (const items of Object.values(parDate)) {
    items.sort((a, b) => a.startTime.localeCompare(b.startTime) || a.endTime.localeCompare(b.endTime) || a.classe.localeCompare(b.classe));
  }
  return parDate;
}

/** Famille visuelle du planning admin ; ne transforme pas le créneau ni son inscription. */
export function estCreneauScolaireAdmin(creneau: { activityTitle?: string; activityId?: string }): boolean {
  const titre = creneau.activityTitle?.trim().toLocaleLowerCase("fr-FR");
  return creneau.activityId === "It2MnLDLN8HTCgzYZ0eA" ||
    creneau.activityId === "oruWJpiC6UOsVDprmEa5" ||
    titre === "jean paul ii" || titre === "rencontre des sections sportives" ||
    (!!titre && /\bscolaires?\b/u.test(titre) && !/\bvacances\s+scolaires?\b/u.test(titre));
}

export const paletteScolaireAdmin = "border-amber-200 bg-amber-50 text-amber-950";

import type { PublicPlanningSlot } from "./public-planning";

// Périmètre de la publication demandée pour Culture Cheval 2027.
// Valider le jour, l'heure et la classe du repère privé. Aucune autre
// donnée d'un RDV pro (titre, notes, contact, financement) n'est publiée.
const SERIES = [
  ["GS/CP", "APE — provisoire", "03-09P 03-16P 03-23P 03-30P 05-14A 05-21A"],
  ["TPS/PS/MS", "APE — provisoire", "03-11P 03-18P 03-25P"],
  ["CP/CE1", "subvention en attente", "03-11A 04-01A 05-04P 05-13A 05-20P 05-28A"],
  ["CE2/CM1", "subvention en attente", "03-18A 04-01P 05-13P 05-18P 05-21P 05-27A"],
  ["CM1/CM2", "subvention en attente", "03-25A 05-11P 05-14P 05-20A 05-25P 05-28P"],
] as const;

export const RPI_DEBUT = "2027-03-09";
export const RPI_FIN = "2027-05-28";

const attendus = new Map(SERIES.flatMap(([classe, suivi, dates]) =>
  dates.split(" ").map((code): [string, string] => {
    const demiJournee = code.endsWith("A") ? ["10:00", "12:00"] : ["14:00", "16:00"];
    return [["2027-" + code.slice(0, 5), ...demiJournee].join("|"), "RPI Cambernon · " + classe + " · " + suivi];
  }),
));

export function reperesScolairesPublics(documents: Iterable<Record<string, unknown>>, debut: string, fin: string): PublicPlanningSlot[] {
  const publics = new Map<string, PublicPlanningSlot>();
  for (const rdv of documents) {
    const { date, startTime, endTime } = rdv;
    if (rdv.category !== "administratif" || typeof date !== "string" ||
      typeof startTime !== "string" || typeof endTime !== "string" || date < debut || date > fin) continue;
    const attendu = attendus.get([date, startTime, endTime].join("|"));
    if (!attendu || rdv.title !== attendu) continue;
    const id = "info-scolaire-" + date + "-" + startTime;
    publics.set(id, {
      id, date, startTime, endTime,
      activityTitle: "Accueil scolaire · date provisoire",
      activityType: "information_scolaire",
      indicationSansReservation: true,
      monitor: "", maxPlaces: 0, enrolledCount: 0,
    });
  }
  return [...publics.values()];
}

const ACTIVITE_SCOLAIRES = "It2MnLDLN8HTCgzYZ0eA";
const ACTIVITE_SECTION_SPORTIVE = "oruWJpiC6UOsVDprmEa5";

/** Vue d'information, sans écriture sur les séances ni effet sur les inscriptions du bureau. */
export function informationScolairePublique(slot: PublicPlanningSlot): PublicPlanningSlot {
  const titre = slot.activityTitle.trim().toLocaleLowerCase("fr-FR");
  const section = slot.activityId === ACTIVITE_SECTION_SPORTIVE ||
    titre === "jean paul ii" || titre === "rencontre des sections sportives";
  if (!section && slot.activityId !== ACTIVITE_SCOLAIRES && titre !== "scolaires") return slot;
  return {
    id: slot.id,
    date: slot.date,
    startTime: slot.startTime,
    endTime: slot.endTime,
    activityTitle: section ? "Section sportive scolaire" : "Accueil scolaire",
    activityType: "information_scolaire",
    indicationSansReservation: true,
    status: "groupe_scolaire",
    monitor: "",
    maxPlaces: 0,
    enrolledCount: 0,
  };
}

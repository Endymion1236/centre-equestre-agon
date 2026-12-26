/**
 * Un stage ouvert « à la journée » se vend en fait à la séance : 1 h ou 2 h
 * l'après-midi, pas une journée entière (remarque de Nicolas du 26/12/2026,
 * « 36 € la journée, c'est pas le bon terme »). Ce module dit la durée.
 *
 * Pur, sans import (tests/unit/libelle-seance.test.ts).
 */
const minutes = (h: string) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(h || ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** « 2 h », « 1 h 30 », « 45 min » ; null si les heures sont illisibles. */
export function dureeSeance(debut: string, fin: string): string | null {
  const a = minutes(debut), b = minutes(fin);
  if (a === null || b === null || b <= a) return null;
  const d = b - a, h = Math.floor(d / 60), mn = d % 60;
  if (h === 0) return `${mn} min`;
  return mn ? `${h} h ${String(mn).padStart(2, "0")}` : `${h} h`;
}

/** « la séance de 2 h », « la séance d'1 h », « la séance » sans heures lisibles. */
export function laSeance(debut: string, fin: string): string {
  const d = dureeSeance(debut, fin);
  if (!d) return "la séance";
  return /^1 h/.test(d) ? `la séance d'${d}` : `la séance de ${d}`;
}

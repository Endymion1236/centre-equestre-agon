const paris = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "shortOffset",
});

/** Heure locale du planning : refuse une heure inexistante ou ambiguë (changement d'heure). */
export function instantStageParis(date: unknown, heure: unknown): number | undefined {
  if (typeof date !== "string" || typeof heure !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(heure)) return undefined;
  const nominal = Date.parse(date + "T" + heure + ":00Z");
  if (!Number.isFinite(nominal)) return undefined;
  const correspondances = new Set<number>();
  for (const jour of [-1, 0, 1]) {
    const ancre = paris.formatToParts(nominal + jour * 86_400_000);
    const zone = ancre.find(p => p.type === "timeZoneName")?.value;
    const gmt = zone?.match(/^GMT([+-])(\d{1,2})(?::(\d{2}))?$/);
    if (!gmt) continue;
    const offset = (gmt[1] === "-" ? -1 : 1) * (Number(gmt[2]) * 60 + Number(gmt[3] ?? 0));
    const instant = nominal - offset * 60_000;
    const parts = paris.formatToParts(instant);
    const part = (nom: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === nom)?.value;
    if (`${part("year")}-${part("month")}-${part("day")}` === date && `${part("hour")}:${part("minute")}` === heure) {
      correspondances.add(instant);
    }
  }
  return correspondances.size === 1 ? correspondances.values().next().value : undefined;
}

export function debutPremiereSeanceStage(jours: Array<{ date?: unknown; startTime?: unknown }>): number | undefined {
  if (!jours.length) return undefined;
  const instants = jours.map(j => instantStageParis(j?.date, j?.startTime));
  if (instants.some(i => i === undefined)) return undefined;
  return Math.min(...instants as number[]);
}
